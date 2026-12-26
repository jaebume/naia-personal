// Naia Personal · Modified 2026-12-26 from Nextain naia-agent at 53f0d887132cb31df2ea079a236945e10912a7f1 · Apache-2.0
// adapters/app-tool-executor — UC-APP(FR-APP): 환경 app skill(BGM·브라우저·workspace) 실행기.
// E1(brain-body-environment): agent 는 환경을 실행하지 않는다 — execute() 는 app_tool_call 을 egress 로 emit(셸에
// 위임)한 뒤 AppToolResult(셸 실행 결과)가 resolveResult() 로 도착할 때까지 기다려 반환. 셸이 실제 실행 주체.
//
// ToolExecutorPort 로 끼워지므로 chat-turn-handler 의 tool 루프(await execute + raceAbort)는 무수정 —
// app 도구의 "원격 실행"이 execute() 의 Promise 로 자연 표현된다(헥사고날). builtin 도구(즉시 실행)와 composite 합성.
import type { ToolExecutorPort, AgentEgressPort } from "../ports/uc1.js";
import { parseInlineImageDataUri, type ToolSpec, type ToolCall, type ToolExecutionResult } from "../domain/chat.js";

export interface AppToolExecutor extends ToolExecutorPort {
  /** FR-APP-1: app 활성화 — 도구 spec 등록(같은 appId 재등록=교체). */
  register(appId: string, tools: readonly ToolSpec[]): void;
  /** FR-APP-1: app 비활성화 — 도구 제거. */
  clear(appId: string): void;
  /** FR-APP-3: 셸 실행 결과 도착 → 대기 중 execute() 해소. 키=requestId+toolCallId(H2: 동시 turn 간 cid 충돌 방지 —
   *  cid 는 turn-unique 일 뿐 global-unique 아님). 미등록 키=no-op(timeout/취소 후 도착). */
  resolveResult(requestId: string, toolCallId: string, output: string, success: boolean): void;
}

// 셸 왕복 자체 가드. ⚠️(H2 fix) chat-turn-handler TOOL_EXEC_TIMEOUT_MS(60s, raceAbort)보다 **짧게** 둬야
// app 이 먼저 settle → pending 정리(누수 0, FR-APP-4) + 외부 race 가 60~120s 정상 응답을 폐기하는
// 윈도우 제거. 외부보다 길면 외부 race 가 먼저 null 처리하고 app pending 은 그 윈도우 동안 잔존한다.
const DEFAULT_APP_TIMEOUT_MS = 50_000;
// pending 키 = requestId+toolCallId 복합(H2). turn 마다 cid(toolCallId)가 재사용될 수 있어 toolCallId 단독은 교차 오염.
const pkey = (requestId: string, toolCallId: string): string => `${requestId}\0${toolCallId}`;

type Settle = (r: ToolExecutionResult) => void;

export function makeAppToolExecutor(deps: { egress: AgentEgressPort; timeoutMs?: number }): AppToolExecutor {
  const registry = new Map<string, readonly ToolSpec[]>();
  const pending = new Map<string, Settle>(); // requestId\0toolCallId → settle
  const timeoutMs = deps.timeoutMs ?? DEFAULT_APP_TIMEOUT_MS;

  return {
    register(appId, tools) { registry.set(appId, tools); },
    clear(appId) { registry.delete(appId); },
    resolveResult(requestId, toolCallId, output, success) {
      const settle = pending.get(pkey(requestId, toolCallId));
      if (!settle) return;
      if (success && output.startsWith("data:image/")) {
        const image = parseInlineImageDataUri(output);
        settle(image
          ? { output: "App screenshot captured and attached as an inline image.", images: [image] }
          : { output: "app screenshot image payload invalid or too large", isError: true });
        return;
      }
      settle({ output, isError: !success }); // settle 내부에서 pending.delete (단일 settle 가드)
    },
    specs(): readonly ToolSpec[] {
      const all: ToolSpec[] = [];
      for (const specs of registry.values()) all.push(...specs);
      return all;
    },
    execute(call: ToolCall, opts: { signal?: AbortSignal; requestId?: string }): Promise<ToolExecutionResult> {
      const requestId = opts.requestId;
      // app 도구는 chat 스트림(requestId)이 있어야 셸에 위임 가능. 없으면 no-throw 에러(voice directToolCall 등 비-chat 경로 방어).
      if (!requestId) return Promise.resolve({ output: "app tool requires an active chat stream", isError: true });
      const key = pkey(requestId, call.id);
      return new Promise<ToolExecutionResult>((resolve) => {
        let settled = false;
        const settle: Settle = (r) => {
          if (settled) return;                                       // FR-APP-4: 단일 settlement(timeout·abort·result 경쟁)
          settled = true;
          pending.delete(key);
          clearTimeout(timer);
          opts.signal?.removeEventListener("abort", onAbort);
          resolve(r);
        };
        const onAbort = () => settle({ output: "app tool cancelled", isError: true });
        const timer = setTimeout(() => settle({ output: `app tool timeout (>${timeoutMs}ms)`, isError: true, outcomeUnknown: true }), timeoutMs);
        pending.set(key, settle);                                   // 셸 결과 → resolveResult(requestId, toolCallId) → settle
        if (opts.signal?.aborted) { settle({ output: "app tool cancelled", isError: true }); return; }
        opts.signal?.addEventListener("abort", onAbort, { once: true });
        // E1: 실행 대신 셸에 위임. 셸이 AppToolResult(requestId+toolCallId)로 결과 반환 → resolveResult.
        deps.egress.emit(requestId, { kind: "appToolCall", toolCallId: call.id, toolName: call.name, args: call.args });
      });
    },
  };
}
