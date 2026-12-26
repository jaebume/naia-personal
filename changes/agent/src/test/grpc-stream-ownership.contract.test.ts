// No sockets. Capture handlers directly from a stand-in gRPC server.
import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ chat: (_stream: unknown): void => { throw Error("not wired"); } }));
vi.mock("@grpc/grpc-js", () => ({
  loadPackageDefinition: () => ({ naia: { agent: { v1: { NaiaAgent: { service: {} } } } } }),
  ServerCredentials: { createInsecure: () => ({}) },
  Server: class {
    addService(_: unknown, handlers: typeof state) { state.chat = handlers.chat; }
    bindAsync(_: string, _creds: unknown, cb: (error: null, port: number) => void) { cb(null, 1); }
    tryShutdown(cb: () => void) { cb(); }
  },
}));
vi.mock("@grpc/proto-loader", () => ({ loadSync: () => ({}) }));

const id = "legacy-test-request";
function stream(sessionId: string) {
  return Object.assign(new EventEmitter(), {
    request: { requestId: id,sessionId,messages:[{role:"user",content:"hello"}] },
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
