// No sockets. Capture handlers directly from a stand-in gRPC server.
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { wireAgentUC1 } from "../main/composition/index.js";
import { TurnProgress } from "../main/adapters/turn-progress.js";
const state = vi.hoisted(() => ({
  chat: (_stream: unknown): void => { throw Error("not wired"); },
  toolRequest: (_stream: unknown): void => { throw Error("not wired"); },
  cancel: (_call: unknown, _ack: () => void): void => { throw Error("not wired"); },
}));
vi.mock("node:os", async original => ({
  ...await original<typeof import("node:os")>(), availableParallelism: () => 16,
}));
vi.mock("@grpc/grpc-js", () => ({
  loadPackageDefinition: () => ({ naia: { agent: { v1: { NaiaAgent: { service: {} } } } } }),
  ServerCredentials: { createInsecure: () => ({}) },
  Server: class {
    addService(_: unknown, handlers: typeof state) { Object.assign(state, handlers); }
    bindAsync(_: string, _creds: unknown, cb: (error: null, port: number) => void) { cb(null, 1); }
    tryShutdown(cb: () => void) { cb(); }
  },
}));
vi.mock("@grpc/proto-loader", () => ({ loadSync: () => ({}) }));

const id = "legacy-test-request";
function stream(sessionId: string, requestId = id, content = "hello") {
  return Object.assign(new EventEmitter(), {
    request: { requestId,sessionId,messages:[{role:"user",content}] },
    write:vi.fn(), end:vi.fn(), cancelled:false, destroyed:false, writableEnded:false,
  });
}
async function fixture() {
  vi.stubEnv("NAIA_FACT_CONTROL", "");
  const {makeGrpcServer} = await import("../main/adapters/grpc/grpc-server.js");
  vi.unstubAllEnvs();
  const settings = () => ({ loaded:false, provider:"",model:"" });
  const server = makeGrpcServer({ diag:{log(){}},onSetWorkspace:settings,onReloadSettings:settings });
  const ingress = vi.fn();
  server.ingress.onRequest(ingress);
  await server.start();
  return {server,ingress};
}

const avatar = (content:string, sessionId = "avatar-" + randomUUID()) =>
  stream(sessionId, "req-123-" + randomUUID(), content);
function poll(toolName = "naia.avatar.capacity") {
  const s = stream("", "poll-" + randomUUID());
  Object.assign(s.request, {toolName});
  state.toolRequest(s);
  expect(s.end).toHaveBeenCalledOnce();
  return JSON.parse(s.write.mock.calls[0][0].logEntry.message);
}

describe("desktop avatar sessions", () => {
  it("dispatches two different subscriptions while refusing arbitrary destinations and non-avatar overrides", async () => {
    const {server,ingress} = await fixture();
    const routed = (s: ReturnType<typeof stream>, ...routes: string[]) =>
      Object.assign(s, {metadata:{get:(key:string)=>key==="naia-avatar-route"?routes:[]}});
    const a = routed(avatar("work A"),"project:codex:gpt-6.3-astra");
    const b = routed(avatar("work B"),"workspace:claude-code-cli:claude-sonnet-5");
    state.chat(a);
    state.chat(b);
    expect(ingress.mock.calls.map(([req])=>req.provider)).toEqual([
      {provider:"codex", model:"gpt-6.3-astra", avatarProject:true},
      {provider:"claude-code-cli", model:"claude-sonnet-5"},
    ]);
    for (const s of [
      routed(stream("main"),"project:codex:gpt-6.3-astra"),
      routed(avatar("other"),"project:codex:../foo"),
      routed(avatar("bad"),"project:other:gpt-test"),
      routed(avatar("duplicate"),"workspace:codex:gpt-test","project:codex:gpt-test"),
    ]) {
      state.chat(s);
      expect(s.end).toHaveBeenCalledOnce();
    }
    expect(ingress).toHaveBeenCalledTimes(2);
    for (const s of [a,b]) server.egress.emit(s.request.requestId,{kind:"finish"});
    await server.shutdown();
  });
  it.each(["done","failed","stopped"])("recovers a detached %s job after 32 later requests finish first", async outcome => {
    const {server,ingress} = await fixture();
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now);
    const long = avatar("long"), other = avatar("still active");
    const id = long.request.requestId;
    const lookup = (key:string) => poll("naia.progress." + key);
    try {
      state.chat(long);
      state.chat(other);
      long.emit("close");
      const quick = Array.from({length:32}, (_,i)=>avatar("short "+i));
      for (const request of quick) {
        state.chat(request);
        server.egress.emit(request.request.requestId,{kind:"finish"});
      }
      expect(lookup(id).state).toBe("running");
      expect(lookup(quick[0].request.requestId).state).toBe("done");
      server.egress.emit(id,{kind:"text",text:"only the late result"});
      if (outcome === "done") server.egress.emit(id,{kind:"finish"});
      else server.egress.emit(id,{kind:"error",message:outcome==="stopped"?"cancelled":"failed"});
      const saved = lookup(id);
      expect(saved?.state).toBe(outcome);
      expect(saved.answer).toBe(outcome==="done"?"only the late result":undefined);
      expect(lookup(quick[0].request.requestId)).toBeNull();
      expect(lookup(quick[1].request.requestId).state).toBe("done");
      expect(poll().active).toBe(1);
      const duplicate = stream(long.request.sessionId,id);
      state.chat(duplicate);
      expect(duplicate.write.mock.calls[0][0].error.message).toContain("이미 접수");
      expect(ingress).toHaveBeenCalledTimes(34);
      clock.mockReturnValue(now + 3600001);
      expect(lookup(id)).toBeNull();
      expect(lookup(other.request.requestId).state).toBe("running");
    } finally {
      clock.mockRestore();
      server.egress.emit(other.request.requestId,{kind:"finish"});
      await server.shutdown();
    }
  });
  it.each([[0,1],[1,1],[2,2],[3,3],[8,4]])("limits %i CPUs to %i workers", (cpus,limit) => {
    expect(new TurnProgress(cpus).avatarCapacity()).toEqual({limit,active:0,available:limit});
  });
  it("rejects foreign sessions, invalid IDs, early cancellation and overlapping builds before ingress", async () => {
    const {server, ingress} = await fixture();
    const cancelled = avatar("do not run");
    state.cancel({request:cancelled.request}, vi.fn());
    const discord = avatar("private");
    Object.assign(discord.request,{channel:{discord:{}}});
    const build = avatar("코드 빌드");
    state.chat(build);
    for (const s of [avatar("wrong","avatar-invalid"), stream(build.request.sessionId), discord, cancelled, avatar("compile project")]) {
      state.chat(s);
      expect(s.write.mock.calls).toHaveLength(1);
      expect(s.write.mock.calls[0][0].error.message).toBeTruthy();
      expect(s.end).toHaveBeenCalledOnce();
    }
    expect(cancelled.write.mock.calls[0][0].error.message).toBe("cancelled");
    expect(ingress.mock.calls.map(([req])=>req.kind)).toEqual(["cancel","chat"]);
    server.egress.emit(build.request.requestId,{kind:"finish"});
    expect(poll().active).toBe(0);
    await server.shutdown();
  });
  it.each([
    ["HTTP 401", "로그인"],
    ["429 rate_limit", "한도"],
    ["Codex app-server timeout", "시간"],
    ["OpenAI-compat response truncated", "길이"],
    ["Claude Code SDK error", "완료하지"],
    ["resolver", "완료하지"],
  ])("keeps %s details out of avatar events, progress and audit input", async (reason, label) => {
    const {server} = await fixture();
    const secret = "synthetic-private-marker";
    const error = new Error(reason+" "+secret);
    const wired = wireAgentUC1({
      ingress:server.ingress,egress:server.egress,defaultConfig:{provider:"fixture",model:"dummy"},
      ...(reason==="resolver" ? {resolver:{resolve():never {throw error;}}} : {}),
      provider:{async *chat(){
        yield {kind:"toolUse", id:"x",name:"demo",args:{text:secret},handled:true};
        yield {kind:"toolResult", id:"x",name:"demo",output:secret,success:false,handled:true};
        throw error;
      }},
    });
    wired.start!();
    const task = avatar("question");
    state.chat(task);
    await wired.drain!();
    const events = task.write.mock.calls.map(([e])=>e);
    const snapshot = poll("naia.progress."+task.request.requestId);
    expect(snapshot.state).toBe("failed");
    expect(events.at(-1).error.message).toContain(label);
    expect(JSON.stringify({events,snapshot})).not.toContain(secret);
    expect(poll().active).toBe(0);
    expect(task.end).toHaveBeenCalledOnce();
    await server.shutdown();
  });
  it("overlaps four independent chats, cancels just one, admits a replacement then runs a single follow-up", async () => {
    const {server} = await fixture();
    const release = new Map<string,()=>void>();
    const shared = vi.fn(():never => { throw Error("shared state accessed"); });
    const inputs:unknown[] = [];
    const wired = wireAgentUC1({
      ingress:server.ingress,egress:server.egress,defaultConfig:{provider:"codex",model:"configured-model"},
      provider:{async *chat(_,messages,opts) {
        const key = messages.at(-1)!.content;
        inputs.push([messages.length, opts.avatarWorker, opts.tools?.length ?? 0, !!opts.executeTool]);
        opts.onModel?.("reported-"+key);
        opts.onModel?.("invalid model with private text");
        yield {kind:"thinking",text:"synthetic-private"};
        await new Promise<void>(resolve=>{
          release.set(key,resolve);
          opts.signal?.addEventListener("abort",()=>resolve(),{once:true});
        });
        yield {kind:"text",text:"only-"+key};
        yield {kind:"finish"};
      }},
      memory:{recall:shared,save:shared},conversationLog:{append:shared},
      personaSource:{load:shared}, workspaceContext:{snapshot:shared},
      toolExecutor:{specs:()=>[{name:"demo",parameters:{},description:"demo"}], execute:shared},
      compaction:{compact:shared, attachHandoff:shared}, compactThresholdTokens:1,
    });
    wired.start!();
    const tasks = ["alpha","beta","gamma","delta"].map(key=>avatar(key));
    const rejected = avatar("extra");
    for (const s of tasks) state.chat(s);
    await vi.waitFor(()=>expect(release.size).toBe(4));
    expect(poll()).toEqual({limit:4,active:4,available:0});
    state.chat(rejected);
    expect(rejected.write.mock.calls[0][0].error.message).toContain("4");
    state.cancel({request:tasks[1].request},vi.fn());
    await vi.waitFor(()=>expect(tasks[1].end).toHaveBeenCalledOnce());
    expect(tasks[1].write.mock.calls.at(-1)![0].error.message).toBe("cancelled");
    expect(poll("naia.progress."+tasks[1].request.requestId).state).toBe("stopped");
    expect(poll().available).toBe(1);
    const duplicate = avatar("other",tasks[0].request.sessionId);
    state.chat(duplicate);
    expect(duplicate.write.mock.calls[0][0].error.message).toContain("이미");
    tasks.push(avatar("epsilon"));
    state.chat(tasks[4]);
    await vi.waitFor(()=>expect(release.size).toBe(5));
    for (const done of [...release.values()].reverse()) done();
    await wired.drain!();
    expect(poll().active).toBe(0);
    tasks.push(avatar("solo",tasks[0].request.sessionId));
    state.chat(tasks[5]);
    await vi.waitFor(()=>expect(release.has("solo")).toBe(true));
    release.get("solo")!();
    await wired.drain!();
    expect(shared).not.toHaveBeenCalled();
    expect(inputs).toEqual(Array(6).fill([1,true,0,false]));
    for(const s of tasks) {
      const key=s.request.messages[0].content;
      const events=s.write.mock.calls.map(([event])=>event);
      expect(events.every(e=>e.requestId===s.request.requestId)).toBe(true);
      expect(events.filter(e=>e.error||e.finish)).toHaveLength(1);
      expect(s.end).toHaveBeenCalledOnce();
      expect(events.filter(e=>e.text).map(e=>e.text.text)).toEqual(key==="beta"?[]:["only-"+key]);
      expect(events.filter(e=>e.logEntry?.level==="avatar").map(e=>JSON.parse(e.logEntry.message))).toEqual([
        {provider:"codex",model:"configured-model",source:"configured"},
        {provider:"codex",model:"reported-"+key,source:"reported"},
      ]);
      expect(JSON.stringify(events)).not.toContain("synthetic-private");
      if (key!=="beta") {
        expect(events.at(-1).finish).toBeDefined();
        expect(poll("naia.progress."+s.request.requestId).answer).toBe("only-"+key);
      }
    }
    await server.shutdown();
  });
});

describe("stream ownership across reconnects", () => {
  it("does not route a detached turn's late reply into another session", async () => {
    const {server,ingress} = await fixture();
    const a=stream("a"), b=stream("b");
    state.chat(a);
    a.emit("cancelled");
    state.chat(b);
    server.egress.emit(id,{kind:"text",text:"synthetic-private-a"});
    expect(JSON.stringify(b.write.mock.calls)).not.toContain("synthetic-private-a");
    expect(ingress).toHaveBeenCalledTimes(1);
    expect(b.end).toHaveBeenCalledOnce();
    server.egress.emit(id,{kind:"finish"});
    state.chat(stream("c"));
    expect(ingress).toHaveBeenCalledTimes(2);
    await server.shutdown();
  });
  it("ignores a stale cancellation after a newer call has taken ownership", async () => {
    const {server} = await fixture();
    const a=stream("a"), b=stream("b");
    state.chat(a);
    server.egress.emit(id,{kind:"finish"});
    state.chat(b);
    a.emit("cancelled");
    server.egress.emit(id,{kind:"text",text:"new-reply"});
    expect(JSON.stringify(b.write.mock.calls)).toContain("new-reply");
    await server.shutdown();
  });
  it.each(["cancelled","destroyed","writableEnded"] as const)("rejects critical delivery on %s before the close callback",async field=>{
    const {server}=await fixture();
    const a=stream("a");
    state.chat(a);
    a[field]=true;
    const accepted=await server.egress.emitCritical!(id,{kind:"approvalRequest",toolCallId:"test",toolName:"demo",tier:"ask",args:{},description:"test"});
    expect(accepted).toBe(false);
    expect(a.write).not.toHaveBeenCalled();
    await server.shutdown();
  });
});
