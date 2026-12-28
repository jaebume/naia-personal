// UC-AGENT-RECOVERY. In-memory data only, no external provider, memory backend or device.
import { describe, expect, it, vi } from "vitest";
import { ChatTurnHandler, type HandlerDeps } from "../main/app/chat-turn-handler.js";
import { canRead, houseReads, executeHouseRead } from "../main/adapters/house-reader.js";
import { makeInMemoryApproval } from "../main/adapters/approval.js";
import { TurnProgress, requestsBuild } from "../main/adapters/turn-progress.js";
import { makeClaudeCodeProvider, houseFileAllowed } from "../main/adapters/claude-code-provider.js";
import { makeBudgetedConversation } from "../main/adapters/budgeted-conversation.js";
import { makeFileConversationLog } from "../main/adapters/conversation-log-store.js";
import { makeReloadableMemory, type ReloadableMemoryDelegate } from "../main/adapters/reloadable-memory.js";
import { codexServerArgs, makeCodexAppServerProvider, runCodexAppServerTurn, type RpcPeer } from "../main/adapters/codex-app-server-provider.js";
import type { AgentEmit, ChatMessage, ChatRequest } from "../main/domain/chat.js";

const question = "합성 문서를 검사해 줘";
const req: ChatRequest = {
  kind: "chat", requestId: "test", provider: { provider: "fixture", model: "dummy" },
  messages: [{ role: "user", content: question }],
};
const tool = { name: "demo", parameters: {}, description: "demo" };

describe("UC-HOUSE-WORK", () => {
  it("holds the shared build slot only for an actual build instruction", () => {
    expect(requestsBuild("이동 효과를 구현해줘. 빌드 및 실행 검증은 통합 후 내가 할게")).toBe(false);
    expect(requestsBuild("빌드하지 마. 가구만 수정해 줘")).toBe(false);
    expect(requestsBuild("빌드하지 마.\n다른 폴더는 빌드해 줘")).toBe(true);
    expect(requestsBuild("소스를 빌드해줘")).toBe(true);
    expect(codexServerArgs(true).includes("features.prefer_mxc=true")).toBe(process.platform==="win32");
  });
  it("constrains worker file tools to their configured working tree", async () => {
    const root=process.cwd();
    expect(await houseFileAllowed(root,"Read",{file_path:"package.json"})).toBe(true);
    expect(await houseFileAllowed(root,"Write",{file_path:"new-source.ts"})).toBe(true);
    for(const file_path of ["../outside","naia-settings/config.json",".git/config",".env.local","node_modules/.bin/tool"]){
      expect(await houseFileAllowed(root,"Read",{file_path})).toBe(false);
      expect(await houseFileAllowed(root,"Write",{file_path})).toBe(false);
    }
    expect(await houseFileAllowed(root,"Glob",{pattern:"../*.json"})).toBe(false);
    expect(await houseFileAllowed(root,"Bash",{file_path:"package.json"})).toBe(false);
  });
});
const call = { name: tool.name, args: {}, id: "t" };
function fixture(rounds: number, overrides: Partial<HandlerDeps> = {}) {
  let n = 0;
  const events: AgentEmit[] = [];
  const prompts: (readonly ChatMessage[])[] = [];
  const handler = new ChatTurnHandler({
    provider: { async *chat(_cfg, messages) {
      prompts.push(messages);
      if (++n <= rounds) yield { kind: "toolUse", ...call, id: "t" + n };
      else yield { kind: "text", text: "완료." };
      yield { kind: "finish" };
    }},
    conversation: makeBudgetedConversation(),
    credentials: { get: () => undefined, update() {} }, approval: makeInMemoryApproval(),
    egress: { emit: (_, e) => events.push(e) }, diag: { log() {} },
    ...overrides,
  });
  return { handler, events, prompts };
}

describe("FR-AGENT-RECOVERY", () => {
  it("refuses unsolicited tools in an avatar without a retry or UI dispatch", async () => {
    const execute = vi.fn();
    const {handler,events,prompts} = fixture(1,{toolExecutor:{specs:()=>[tool],execute}});
    await handler.onChatRequest({...req,sessionId:"avatar-00000000-0000-4000-8000-000000000000"});
    expect(prompts).toHaveLength(1);
    expect(execute).not.toHaveBeenCalled();
    expect(events.at(-1)).toMatchObject({kind:"error"});
    expect(events.some(e=>e.kind==="toolUse")).toBe(false);
  });
  it("lets Claude finish native work once without advertising its arguments to shared tools", async () => {
    const options:unknown[]=[];
    const provider=makeClaudeCodeProvider({async *query(params) {
      options.push(params.options);
      yield {type:"assistant",message:{model:"sdk-selected"}};
      yield {type:"stream_event",event:{type:"content_block_start",index:0,content_block:{type:"tool_use",name:"demo"}}};
      yield {type:"stream_event",event:{type:"content_block_delta",index:0,delta:{type:"input_json_delta",partial_json:'{"text":"private-sdk"}'}}};
      yield {type:"stream_event",event:{type:"content_block_stop",index:0}};
      yield {type:"stream_event",event:{type:"content_block_delta",index:1,delta:{type:"text_delta",text:"완료."}}};
      yield {type:"result",is_error:false};
    }});
    const {handler,events}=fixture(0,{provider});
    await handler.onChatRequest({...req,sessionId:"avatar-00000000-0000-4000-8000-000000000000"});
    expect(options).toHaveLength(1);
    expect(options[0]).toMatchObject({strictMcpConfig:true,mcpServers:{},settingSources:[],persistSession:false});
    expect(events.at(-1)).toMatchObject({kind:"finish"});
    expect(JSON.stringify(events)).toContain("sdk-selected");
    expect(JSON.stringify(events)).not.toContain("private-sdk");
  });
  it("cancels before a long history can be sent to the compaction provider", async () => {
    const compact = vi.fn(async () => ({droppedCount:1,recap:"synthetic"}));
    const attachHandoff = vi.fn(async () => {});
    const {handler,events,prompts}=fixture(0,{
      compactThresholdTokens:1,compactKeepTail:1,
      compaction:{ compact,attachHandoff },
    });
    const task=handler.onChatRequest({...req,messages:[
      {role:"user",content:"Previous synthetic question"},
      {role:"assistant",content:"Previous synthetic answer"},
      ...req.messages,
    ]});
    handler.onCancel({kind:"cancel",requestId:req.requestId});
    await task;
    expect(compact).not.toHaveBeenCalled();
    expect(attachHandoff).not.toHaveBeenCalled();
    expect(prompts).toHaveLength(0);
    expect(events.at(-1)).toMatchObject({kind:"error",message:"cancelled"});
  });

  it("narrows Codex workspace writes only for a tools-off request without mutating later turns", async () => {
    const bind = { canonicalRoot:"synthetic-workspace",filesystemAccess:"workspace-write" as const };
    const seen: unknown[] = [];
    const provider = makeCodexAppServerProvider({
      workspace: () => bind,
      async *runTurn(input) {
        seen.push([input.workspace?.filesystemAccess,!!input.tools?.length,!!input.executeTool]);
        yield {kind:"text",text:"완료."};
        yield {kind:"completed"};
      },
    });
    const {handler}=fixture(0,{provider,toolExecutor:{specs:()=>[tool],async execute(){throw Error("unused");}}});
    for (const enableTools of [false,true]) {
      await handler.onChatRequest({...req,provider:{provider:"codex",model:"dummy"},enableTools});
    }
    expect(seen).toEqual([["read-only",false,false],["workspace-write",true,true]]);
    expect(bind.filesystemAccess).toBe("workspace-write");
  });

  it.each(["accepted", "stalled"])("does not start a model after cancellation while disclosure is %s", async mode => {
    let release!: (value:boolean)=>void;
    const ack = new Promise<boolean>(resolve=>{ release=resolve; });
    const rollback = vi.fn(()=>true);
    const start = vi.fn();
    const id = req.requestId;
    const output: AgentEmit[] = [];
    const {handler} = fixture(0,{
      provider:{async *chat() { start(); yield {kind:"finish"}; }},
      egress:{
        emit(_,e) { output.push(e); },
        emitCritical() {
          handler.onCancel({kind:"cancel",requestId:id});
          return mode === "accepted" ? true : ack;
        },
      },
      processingGuard:{
        authorize(){throw Error("unused");},authorizePlan(){return [];},
        preparePlan(inputs) {
          return {
            disclosures: inputs.map(i=>({
              workload:i.workload,destination:"external_cloud" as const,decision:"allowed" as const,
              processingProfileRef:i.processingProfileRef,provider:i.provider.provider,model:i.provider.model,
            })),
            commit:()=>true,rollback,
          };
        },
      },
    });
    const task=handler.onChatRequest({...req,processing:{processingProfileRef:"demo"}});
    await new Promise(r=>setTimeout(r,10));
    const pending = handler.turnState(id);
    release(true);
    await task;
    expect(pending).toBeUndefined();
    expect(start).not.toHaveBeenCalled();
    expect(rollback).toHaveBeenCalledOnce();
    expect(output.at(-1)).toMatchObject({kind:"error",message:"cancelled"});
  });

  it.each(["blank", "final-item", "streamed", "native-command", "promise"])("never replays a completed native action on %s", async mode => {
    let attempts = 0;
    const execute = vi.fn(async () => ({ output: "synthetic result" }));
    const provider = makeCodexAppServerProvider({ runTurn: input => runCodexAppServerTurn(input, async () => {
      attempts++;
      return {
        async request() { return {thread:{id:"t"},turn:{id:"r"}}; }, respond() {}, notify() {}, close() {},
        async *notifications() {
          const base = { threadId:"t",turnId:"r" };
          if (mode === "native-command" || mode === "promise") {
            yield { method:"item/completed",params:{...base,item:{type:"fileChange",id:"fixture",status:"completed"}} };
            if (mode === "promise") yield { method:"item/agentMessage/delta",params:{...base,delta:"확인해 볼게요."} };
          } else {
            yield { method:"item/tool/call",id:1,params:{...base,tool:"demo",arguments:{},callId:"a"} };
          }
          if (mode === "streamed") yield { method:"item/agentMessage/delta",params:{...base,itemId:"m",delta:"처리를 마쳤습니다."} };
          if (mode === "final-item" || mode === "streamed") yield { method:"item/completed",params:{...base,item:{type:"agentMessage",id:"m",phase:"final_answer",text:"처리를 마쳤습니다."}} };
          yield { method:"turn/completed",params:{threadId:"t",turn:{id:"r",status:"completed"}} };
        },
      };
    }) });
    const {handler,events} = fixture(0,{provider,toolExecutor:{specs:()=>[tool],execute}});
    await handler.onChatRequest({...req, provider:{provider:"codex",model:"dummy"}});
    expect(attempts).toBe(1);
    if (mode === "blank" || mode === "final-item") expect(execute).toHaveBeenCalledTimes(1);
    if (mode === "final-item" || mode === "streamed") {
      expect(events.filter(e=>e.kind==="text")).toEqual([{kind:"text",text:"처리를 마쳤습니다."}]);
    }
    if (mode === "blank" || mode === "native-command") expect(events.at(-1)?.kind).toBe("error");
  });

  it("never converts a private thinking stream to Discord text", async () => {
    const {handler,events} = fixture(0,{provider:{async *chat() {
      yield {kind:"thinking",text:"synthetic-private"};
      yield {kind:"finish"};
    }}});
    await handler.onChatRequest({...req,channel:{kind:"discord",bindingId:"b",guildId:"g",channelId:"c",userId:"u"}});
    expect(events.filter(e=>e.kind==="text")).toEqual([]);
    expect(JSON.stringify(events)).not.toContain("synthetic-private");
    expect(events.at(-1)?.kind).toBe("error");
  });

  it.each(["lost", "no response", "stalled delivery"])("fails closed on approval %s", async mode => {
    const execute = vi.fn(async () => ({ output: "not expected" }));
    const events: AgentEmit[] = [];
    const { handler } = fixture(1, {
      approvalTimeoutMs: mode === "lost" ? 60000 : 15,
      egress: {
        emit: (_, e) => events.push(e),
        emitCritical: (_, e) => {
          events.push(e);
          return mode === "stalled delivery" ? new Promise<boolean>(() => {}) : mode !== "lost";
        },
      },
      toolExecutor: { specs: () => [{ ...tool, tier: "ask" }], execute },
    });
    await handler.onChatRequest(req);
    expect(events.map(e=>e.kind)).toEqual(["toolUse","approvalRequest","toolResult","text","usage","finish"]);
    expect(events[2]).toMatchObject({ success: false });
    handler.onApprovalResponse({ kind: "approvalResponse", requestId: req.requestId, toolCallId: "t1", decision: "approve" });
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([false, true])("aborts deadline and prevents an uncertain repeat, native=%s", async native => {
    const signals: AbortSignal[] = [];
    const { handler, events } = fixture(2, {
      toolTimeoutMs: 15,
      toolExecutor: { specs: () => [tool], execute: async (_call, opts) => {
        signals.push(opts.signal!);
        return new Promise(resolve => opts.signal!.addEventListener("abort", () => resolve({ output: "late" })));
      } },
      ...(native ? { provider: { async *chat(_cfg, _messages, opts) {
        const first = await opts.executeTool!(call);
        const retry = await opts.executeTool!({ ...call, id: "again" });
        if (!first.outcomeUnknown || !retry.outcomeUnknown) throw Error("tool unexpectedly succeeded");
        yield { kind: "text", text: "확인이 필요합니다." };
        yield { kind: "finish" };
      } } } : {}),
    });
    await handler.onChatRequest(req);
    expect(signals).toHaveLength(1);
    expect(signals[0].aborted).toBe(true);
    if (!native) {
      const results = events.filter(e => e.kind === "toolResult");
      expect(results).toHaveLength(2);
      expect(results.every(r => !r.success && r.outcomeUnknown && r.output.includes("timeout"))).toBe(true);
      const tasks = new TurnProgress();
      const requestId = "req-1-00000000-0000-0000-0000-000000000000";
      tasks.begin({ ...req, requestId });
      for (const event of events) tasks.record(requestId, event);
      expect(tasks.get(requestId)?.steps.map(s => s.state)).toEqual(["unknown", "unknown"]);
    }
    expect(events.filter(e => e.kind === "logEntry" && e.level === "warn")).toHaveLength(1);
    expect(events.at(-1)?.kind).toBe("finish");
  });

  it("preserves the answer but signals a failed transcript without raw data", async () => {
    const appendFileSync = vi.fn(() => { throw Error("synthetic-private"); });
    const { handler, events } = fixture(0, { conversationLog: makeFileConversationLog({
      conversationsDir: "synthetic", fs: { mkdirSync() {}, appendFileSync }, join: () => "synthetic",
    }) });
    await handler.onChatRequest(req);
    expect(appendFileSync).toHaveBeenCalledTimes(1);
    expect(events.map(e => e.kind)).toEqual(["text","logEntry","usage","finish"]);
    expect(events[1]).toMatchObject({ level: "warn", message: expect.stringContaining("대화 기록") });
    expect(JSON.stringify(events)).not.toContain("synthetic-private");
  });

  it("limits a delayed explicit memory save even when the port cannot cancel", async () => {
    let writes = 0;
    const { handler, events } = fixture(0, {
      toolTimeoutMs: 15,
      toolExecutor: { specs: () => [tool], async execute() { return { output:"unused" }; } },
      memory: { async recall() { return { facts: [], episodes: [] }; },
        async save(evidence) { if (evidence === "synthetic evidence") { writes++; await new Promise<void>(()=>{}); } },
      },
      provider: { async *chat(_cfg, _messages, opts) {
        for (const id of ["first","second"]) {
          const result = await opts.executeTool!({ id, name:"skill_memory_save", args:{ fact:"fixture", evidence:"synthetic evidence" } });
          if (!result.outcomeUnknown) throw Error("unexpected confirmation");
        }
        yield { kind:"text", text:"확인이 필요합니다." };
        yield { kind:"finish" };
      } },
    });
    await handler.onChatRequest(req);
    expect(writes).toBe(1);
    expect(events.at(-1)?.kind).toBe("finish");
  });

  it("does not retire a newer engine when asynchronous preparation fails", async () => {
    const close = vi.fn(async () => {});
    const bad: ReloadableMemoryDelegate = {
      async save() {}, async recall() { return { facts: [], episodes: [] }; }, async attachHandoff() {},
      async compact() { return { droppedCount: 0, recap: "" }; }, close,
      async flush() { throw Error("failed ready"); },
    };
    const memory = makeReloadableMemory();
    let failure!: Promise<void>;
    await memory.reconfigure(async () => {
      failure = memory.preparationFailed(bad);
      return bad;
    });
    await failure;
    expect(memory.hasActive()).toBe(false);
    expect(close).toHaveBeenCalledTimes(1);
    await expect(memory.save("a","b")).rejects.toThrow("preparation");
    const next = { ...bad, async close() {}, async flush() { throw Error("disk full"); } };
    await memory.reconfigure(async () => next);
    await memory.preparationFailed(bad);
    expect(memory.hasActive()).toBe(true);
    // A live store's failed disk flush must not be treated as a failed startup.
    await expect(memory.reconfigure(async () => bad)).rejects.toThrow("disk full");
    expect(memory.hasActive()).toBe(true);
    await memory.close();
  });

  it("budgets each request with memory and preserves question, tool IDs and call ordering", async () => {
    const budget = makeBudgetedConversation();
    const assemble = vi.fn(budget.assemble);
    const { handler, prompts } = fixture(3, {
      conversation: { assemble },
      memory: { async recall() { return { facts: ["synthetic-fact"], episodes: [] }; }, async save() {} },
      toolExecutor: { specs: () => [tool], async execute() { return { output: "A".repeat(12000) }; } },
    });
    await handler.onChatRequest(req);
    expect(assemble).toHaveBeenCalledTimes(4);
    for (const [index, prompt] of prompts.entries()) {
      const input = assemble.mock.calls[index][0];
      expect(input.systemPrompt).toContain("synthetic-fact");
      const chars = prompt.reduce((n,m) => n+m.content.length,0);
      expect(chars + input.systemPrompt!.length + JSON.stringify(input.tools).length).toBeLessThanOrEqual(24000);
      expect(prompt[0].content).toBe(question);
      expect(prompt).toHaveLength(1+2*index);
      for (let i=1; i<prompt.length; i+=2) {
        expect(prompt[i].toolCalls![0].id).toBe(prompt[i+1].toolCallId);
      }
    }
    expect(prompts.at(-1)!.at(-1)!.content).toContain("일부 생략");
  });

  it("restricts avatar reads to new public pages and an authentication check", async () => {
    expect(houseReads.map(t=>t.name)).toEqual(["read_public_web","aichat_status"]);
    expect(canRead("read_public_web",{url:"https://example.org/news"})).toBe(true);
    expect(canRead("aichat_status",{})).toBe(true);
    for (const [name,args] of [
      ["read_public_web",{url:"file:///foo"}],["read_public_web",{url:"http://insecure.example/"}],
      ["read_public_web",{url:"https://example.org",body:"message"}],
      ["aichat_status",{room:"private"}],["aichat_post",{}],["chrome_read",{}],
    ] as const) {
      expect(canRead(name,args)).toBe(false);
      expect((await executeHouseRead({id:"test",name,args})).isError).toBe(true);
    }
  });

  it.each(["read-only","workspace-write"] as const)("keeps the %s sandbox, isolates integrations and reports the selected avatar model", async filesystemAccess => {
    let thread:unknown;
    const onModel=vi.fn();
    const executeTool=vi.fn();
    const peer:RpcPeer = {
      async request(method,params) {
        if (method==="thread/start") {thread=params;return {thread:{id:"t"},model:"actual-model"};}
        if (method==="turn/start") return {turn:{id:"r"}};
        return {};
      },
      respond(){}, notify(){},close(){},
      async *notifications(){
        yield {id:1,method:"item/tool/call",params:{threadId:"t",turnId:"r",callId:"t1",tool:"demo",arguments:{}}};
        yield {method:"turn/completed",params:{threadId:"t",turn:{id:"r",status:"completed"}}};
      },
    };
    for await (const _event of runCodexAppServerTurn({
      model:"configured-model",prompt:question,avatarWorker:true,onModel,
      workspace:{canonicalRoot:"synthetic-workspace",filesystemAccess},executeTool,tools:[tool],
    },async()=>peer)) { /* drain */ }
    expect(thread).toMatchObject({cwd:"synthetic-workspace",sandbox:filesystemAccess,ephemeral:true,config:{mcp_servers:{}}});
    expect(thread).not.toHaveProperty("dynamicTools");
    expect(executeTool).not.toHaveBeenCalled();
    expect(onModel).toHaveBeenCalledWith("actual-model");
    expect(codexServerArgs(true)).toEqual(["--config","mcp_servers={}","--config","features.memories=false",...codexServerArgs(false)]);
    expect(codexServerArgs(false)[0]).toBe("app-server");
  });

  it("does not advertise or run a screenshot and does not cache image output on replay", async () => {
    const responses: unknown[] = [];
    let advertised = "";
    const peer: RpcPeer = {
      async request(method, params) {
        if (method === "thread/start") { advertised = JSON.stringify(params); return { thread: { id: "t" } }; }
        if (method === "turn/start") return { turn: { id: "r" } };
        return {};
      },
      respond(_id, result) { responses.push(result); }, notify() {}, close() {},
      async *notifications() {
        for (const id of [1,2,3]) yield { id, method: "item/tool/call", params: {
          threadId: "t", turnId: "r", arguments: {}, callId: id === 1 ? "x" : "y",
          tool: id === 1 ? "skill_tab_screenshot" : "demo",
        }};
        yield { method:"turn/completed", params: { threadId:"t",turn:{id:"r",status:"completed"} } };
      },
    };
    const executeTool = vi.fn(async () => ({
      output: "synthetic-private", images: [{ mimeType: "image/png" as const, data: "synthetic-private" }],
    }));
    for await (const _event of runCodexAppServerTurn({
      model: "dummy", prompt: question, executeTool,
      tools: [tool, { ...tool, name: "skill_tab_screenshot" }],
    }, async () => peer)) { /* drain */ }
    expect(advertised).not.toContain("skill_tab_screenshot");
    expect(executeTool).toHaveBeenCalledTimes(1);
    expect(executeTool).toHaveBeenCalledWith(expect.objectContaining({ name: "demo" }));
    expect(responses).toHaveLength(3);
    for (const result of responses) expect(result).toMatchObject({ success: false });
    expect(responses[1]).toEqual(responses[2]);
    expect(JSON.stringify(responses)).not.toContain("synthetic-private");
  });

  it("pins an oversized explicit attachment and keeps a bounded result preview", () => {
    const currentRequest: ChatMessage = { role: "user", content: "a".repeat(64000) };
    const result: ChatMessage = { role: "tool", toolCallId: "t", content: "result" + "a".repeat(5000) };
    const { messages } = makeBudgetedConversation().assemble({ currentRequest, messages: [
      { role: "assistant", content: "previous" }, currentRequest,
      { role: "assistant", content: "", toolCalls: [call] }, result,
    ]});
    expect(messages[0]).toBe(currentRequest);
    expect(messages).toHaveLength(3);
    expect(messages[2].content).toMatch(/^result.*\n.*일부 생략/);
    expect(messages[2].content.length).toBeLessThanOrEqual(256);
    expect(result.content.length).toBe(5006);
  });
});
