// Naia Personal · Modified 2026-12-28 from Nextain naia-agent at bfa2aa956fc356b50f853c03316faf1b773d0f9e · Apache-2.0
import type { ChatMessage } from "../domain/chat.js";
import type { ConversationPort } from "../ports/uc1.js";

/**
 * Budgeted conversation assembly — the real `ConversationPort` (replaces the
 * passthrough that the composition root used as a porting placeholder).
 *
 * Keeps the system prompt and the most-recent messages within a token budget and
 * drops the oldest, so long conversations don't overflow the provider's context
 * window. Live tool output may be shortened with an explicit marker, without
 * changing tool arguments or dropping the question. Summarizing compaction
 * lives in naia-memory's `compact()`. Token count is estimated
 * by character length (≈4 chars/token) to avoid a tokenizer dependency.
 *
 * Correctness guards:
 * - **Tool rounds are atomic.** An `assistant` message carrying `toolCalls` plus
 *   the `tool` result messages that follow it form one indivisible block, so the
 *   window can never keep a `tool` result without its originating assistant
 *   call (or an assistant call without its results) — both make providers reject.
 * - Required inputs (system, current question, attachments, tool schemas and
 *   structured call arguments) can exceed this soft budget on their own.
 * - The `toolCalls` payload (id/name/args, which can be large) is counted toward
 *   the budget, not just message text.
 * - A leading orphaned `tool` result (only possible from malformed input) is
 *   stripped so the window never *starts* with one.
 */
const CHARS_PER_TOKEN = 4;
const DEFAULT_MAX_TOKENS = 6000;
const PER_MESSAGE_OVERHEAD_CHARS = 16; // role markers / framing per message

function messageCost(m: ChatMessage): number {
  // Reserve an estimated 1k tokens per image. This is not metered usage.
  let cost = (m.content?.length ?? 0) + (m.reasoningContent?.length ?? 0) +
    (m.inlineImages?.length ?? 0) * 1024 * CHARS_PER_TOKEN + PER_MESSAGE_OVERHEAD_CHARS;
  if (m.toolCalls?.length) cost += JSON.stringify(m.toolCalls).length; // id/name/args payload
  if (m.toolCallId) cost += m.toolCallId.length;
  return cost;
}

/**
 * Group messages into atomic blocks. An `assistant` with `toolCalls` absorbs the
 * `tool` result messages immediately following it; every other message is its own
 * block. Keeping/dropping whole blocks is what preserves tool-round integrity.
 */
function toBlocks(messages: readonly ChatMessage[]): ChatMessage[][] {
  const blocks: ChatMessage[][] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    if (m.role === "assistant" && m.toolCalls?.length) {
      const block: ChatMessage[] = [m];
      while (i + 1 < messages.length && messages[i + 1]!.role === "tool") {
        block.push(messages[++i]!);
      }
      blocks.push(block);
    } else {
      blocks.push([m]); // user / system / assistant(no tools) / orphan tool
    }
  }
  return blocks;
}

/** Share space between tool results without cutting off short responses or
 * modifying original messages. Never send an unmarked partial result. */
function fitToolResults(turn: readonly ChatMessage[], available: number): readonly ChatMessage[] {
  const outputs = turn.filter(m => m.role === "tool").map(m => m.content.length).sort((a,b) => a-b);
  if (!outputs.length) return turn;
  for (const m of turn) available -= messageCost(m) - (m.role === "tool" ? m.content.length : 0);
  // A large, explicitly attached document or mandatory schemas may consume the
  // whole soft budget. Retain a small, bounded result preview even then.
  available = Math.max(available, Math.min(1024, 256 * outputs.length));
  const marker = "\n[… 도구 결과 일부 생략 …]";
  let limit = Infinity;
  for (let i = 0; i < outputs.length; i++) {
    const share = Math.max(marker.length, Math.floor(available / (outputs.length - i)));
    if (outputs[i] > share) { limit = share; break; }
    available -= outputs[i];
  }
  if (!Number.isFinite(limit)) return turn;
  return turn.map(m => {
    if (m.role !== "tool" || m.content.length <= limit) return m;
    const head = m.content.slice(0, limit - marker.length).replace(/[\uD800-\uDBFF]$/, "");
    return { ...m, content: head + marker };
  });
}

export function makeBudgetedConversation(opts?: { maxTokens?: number }): ConversationPort {
  const maxChars = Math.max(1, opts?.maxTokens ?? DEFAULT_MAX_TOKENS) * CHARS_PER_TOKEN;
  return {
    assemble: ({ messages, systemPrompt, currentRequest, tools }) => {
      let budget = maxChars - (systemPrompt?.length ?? 0) - (tools?.length ? JSON.stringify(tools).length : 0);
      const start = currentRequest ? messages.lastIndexOf(currentRequest) : -1;
      const live = start < 0 ? [] : fitToolResults(messages.slice(start), budget);
      for (const m of live) budget -= messageCost(m);
      const blocks = toBlocks(start < 0 ? messages : messages.slice(0, start));
      const kept: ChatMessage[][] = [];
      // Walk newest → oldest; keep whole blocks while the budget allows, always ≥1.
      for (let b = blocks.length - 1; b >= 0; b--) {
        const block = blocks[b]!;
        const cost = block.reduce((sum, m) => sum + messageCost(m), 0);
        if ((live.length > 0 || kept.length > 0) && budget - cost < 0) break;
        budget -= cost;
        kept.unshift(block);
      }
      const flat = kept.flat().concat(live);
      // Strip a leading orphaned tool result (only from malformed input — blocks
      // keep assistant+tool together, so a kept block never starts with a tool).
      while (flat.length > 0 && flat[0]!.role === "tool") flat.shift();
      return { messages: flat, ...(systemPrompt !== undefined ? { systemPrompt } : {}) };
    },
  };
}
