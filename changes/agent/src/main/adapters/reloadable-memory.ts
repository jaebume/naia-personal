// Naia Personal · Modified 2026-12-26 from Nextain naia-agent at 53f0d887132cb31df2ea079a236945e10912a7f1 · Apache-2.0
import type { CompactionPort, CompactionRequest, CompactionResult, HandoffBlob } from "../ports/compaction.js";
import type { ManagedMemoryPort } from "../ports/memory.js";
import type { RecalledMemory } from "../domain/memory.js";

type LocalForget = (path: string, id: string, active: () => boolean) => Promise<boolean>;
export type ReloadableMemoryDelegate = ManagedMemoryPort & CompactionPort & {
  flush?: () => Promise<void>;
  forgetFact?: LocalForget;
};

// One desktop agent per process. No model or skill can invoke this control.
let desktopMemory: ReloadableMemoryPort | undefined;
export function bindDesktopMemory(memory: ReloadableMemoryPort): void { desktopMemory = memory; }
export const forgetDesktopFact: LocalForget = async (path, id, active) =>
  desktopMemory?.forgetFact?.(path, id, active) ?? false;

interface Slot {
  readonly delegate: ReloadableMemoryDelegate;
  inFlight: number;
  readonly idleWaiters: Array<() => void>;
}

export interface MemoryReplaceResult {
  readonly replaced: boolean;
  readonly closeError?: string;
}

export interface ReloadableMemoryPort extends ReloadableMemoryDelegate {
  reconfigure(build: () => Promise<ReloadableMemoryDelegate>): Promise<MemoryReplaceResult>;
  /** Invalidate only the generation whose asynchronous startup failed. */
  preparationFailed(delegate: ReloadableMemoryDelegate): Promise<void>;
  hasActive(): boolean;
}

/** Stable port whose delegate can be replaced without rewiring chat handlers. */
export function makeReloadableMemory(initial?: ReloadableMemoryDelegate): ReloadableMemoryPort {
  let current = initial ? makeSlot(initial) : undefined;
  let closed = false;
  let mutation = Promise.resolve();
  let reloadGate: Promise<void> | undefined;
  const failedStartup = new WeakSet<ReloadableMemoryDelegate>();
  let unavailable = false;

  const serialize = <T>(work: () => Promise<T>): Promise<T> => {
    const result = mutation.then(work, work);
    mutation = result.then(() => undefined, () => undefined);
    return result;
  };

  const withCurrent = async <T>(fallback: T, work: (delegate: ReloadableMemoryDelegate) => Promise<T>): Promise<T> => {
    if (reloadGate) await reloadGate;
    const slot = current;
    if (!closed && (unavailable || (slot && failedStartup.has(slot.delegate)))) {
      throw new Error("memory preparation failed");
    }
    if (!slot || closed) return fallback;
    slot.inFlight += 1;
    try {
      return await work(slot.delegate);
    } finally {
      slot.inFlight -= 1;
      if (slot.inFlight === 0) slot.idleWaiters.splice(0).forEach((resolve) => resolve());
    }
  };

  const retire = async (slot: Slot | undefined): Promise<string | undefined> => {
    if (!slot) return undefined;
    if (slot.inFlight > 0) await new Promise<void>((resolve) => slot.idleWaiters.push(resolve));
    try {
      await slot.delegate.close();
      return undefined;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  return {
    forgetFact(path, id, active) {
      return serialize(async () => {
        const slot = current;
        if (!slot?.delegate.forgetFact || !active() || closed || failedStartup.has(slot.delegate)) return false;
        let release!: () => void;
        reloadGate = new Promise<void>(resolve => { release = resolve; });
        try {
          if (slot.inFlight) await new Promise<void>(resolve => slot.idleWaiters.push(resolve));
          if (!active() || closed || failedStartup.has(slot.delegate)) return false;
          return await slot.delegate.forgetFact(path, id, active);
        } finally { reloadGate = undefined; release(); }
      });
    },
    hasActive: () => !!current && !closed && !failedStartup.has(current.delegate),

    preparationFailed(delegate) {
      // The callback can fire before build() publishes its delegate. Serialize
      // cleanup behind publication, and ignore callbacks from retired slots.
      failedStartup.add(delegate);
      return serialize(async () => {
        if (current?.delegate !== delegate) return;
        const failed = current;
        current = undefined;
        unavailable = true;
        await retire(failed);
      });
    },

    async reconfigure(build): Promise<MemoryReplaceResult> {
      return serialize(async () => {
        if (closed) throw new Error("reloadable memory is closed");
        let releaseGate: () => void = () => {};
        reloadGate = new Promise<void>((resolve) => { releaseGate = resolve; });
        const previous = current;
        try {
          if (previous?.inFlight) await new Promise<void>((resolve) => previous.idleWaiters.push(resolve));
          if (previous?.delegate.flush && !failedStartup.has(previous.delegate)) {
            try { await previous.delegate.flush(); }
            catch (error) {
              // ready() may have failed while flush() was waiting for it.
              if (!failedStartup.has(previous.delegate)) throw error;
            }
          }
          const next = await build();
          if (closed) {
            await next.close().catch(() => undefined);
            throw new Error("reloadable memory is closed");
          }
          current = makeSlot(next);
          unavailable = false;
          const closeError = await retire(previous);
          return { replaced: true, ...(closeError ? { closeError } : {}) };
        } finally {
          reloadGate = undefined;
          releaseGate();
        }
      });
    },

    recall(query: string): Promise<RecalledMemory> {
      return withCurrent({ facts: [], episodes: [] }, (delegate) => delegate.recall(query));
    },

    save(userText, assistantText, opts): Promise<void> {
      return withCurrent(undefined, (delegate) => delegate.save(userText, assistantText, opts));
    },

    compact(req: CompactionRequest): Promise<CompactionResult> {
      return withCurrent({ recap: "", droppedCount: 0 }, (delegate) => delegate.compact(req));
    },

    attachHandoff(blob: HandoffBlob): Promise<void> {
      return withCurrent(undefined, (delegate) => delegate.attachHandoff(blob));
    },

    async close(): Promise<void> {
      if (closed) return mutation;
      closed = true;
      return serialize(async () => {
        const previous = current;
        current = undefined;
        const closeError = await retire(previous);
        if (closeError) throw new Error(closeError);
      });
    },
  };
}

function makeSlot(delegate: ReloadableMemoryDelegate): Slot {
  return { delegate, inFlight: 0, idleWaiters: [] };
}
