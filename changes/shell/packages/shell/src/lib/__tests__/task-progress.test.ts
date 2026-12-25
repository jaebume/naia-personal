// @vitest-environment jsdom
import {it,expect,vi,beforeEach,afterEach} from "vitest";
import {monitorTask,refreshTask,currentTask,duplicateTurn,toggleTask,dismissTask,restoreTask} from "../task-progress";
const bus=vi.hoisted(()=>({send:vi.fn(), event: (_e:{payload:string})=>{}}));
vi.mock("@tauri-apps/api/core",()=>({invoke:bus.send}));
vi.mock("@tauri-apps/api/event",()=>({listen:async (_:string,fn:typeof bus.event)=>{bus.event=fn;return ()=>{};}}));
const id="req-12345678-11111111-1234-4321-8888-123456789012";
let state="running";
beforeEach(()=>{
 vi.useFakeTimers();state="running";bus.send.mockReset();
 bus.send.mockImplementation(async (_cmd,{message})=>{
  const body=JSON.parse(message);
  expect(body.type).toBe("tool_request");
  expect(body.toolName).toBe("naia.progress."+id);
  const data={id,start:Date.now()-200000,at:Date.now(),state,steps:[],answer:state==="done"?"진행 완료":undefined};
  bus.event({payload:JSON.stringify({type:"log_entry",requestId:body.requestId,level:"task",message:JSON.stringify(data)})});
 });
});
afterEach(()=>{dismissTask();vi.useRealTimers();});
it("checks every 30 seconds, survives two minutes, recovers only the missing suffix once",async()=>{
 const sink=vi.fn();
 const track=monitorTask(id,sink)!;
 track({type:"text",requestId:id,text:"진행"});
 toggleTask();
 await vi.advanceTimersByTimeAsync(150000);
 expect(bus.send).toHaveBeenCalledTimes(5);
 expect(currentTask()?.state).toBe("running");
 expect(sink).not.toHaveBeenCalled();
 state="done";
 expect(track({type:"error",requestId:id,message:"grpc chat: disconnected"})).toBe(true);
 await vi.advanceTimersByTimeAsync(60000);
 expect(sink.mock.calls.map(c=>c[0])).toEqual([{type:"text",requestId:id,text:" 완료"},{type:"finish",requestId:id}]);
 expect(bus.send).toHaveBeenCalledTimes(6);
 expect(currentTask()?.state).toBe("done");
});
it("restores a pending task after reload without sending the prompt",async()=>{
 sessionStorage.setItem("naia-pending-turn-v1",JSON.stringify({id,start:Date.now()-5000}));
 state="done";restoreTask();await vi.advanceTimersByTimeAsync(1);
 expect(currentTask()?.answer).toBe("진행 완료");
 expect(sessionStorage.getItem("naia-pending-turn-v1")).toBeNull();
 expect(bus.send).toHaveBeenCalledTimes(1);
});
it("lost status is never counted as completion and can be rechecked",async()=>{
 const sink=vi.fn();monitorTask(id,sink);
 bus.send.mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error()).mockRejectedValueOnce(Error());
 await vi.advanceTimersByTimeAsync(120000);
 expect(currentTask()?.state).toBe("unknown");
 expect(sink).toHaveBeenCalledTimes(1);
 state="done";await refreshTask();
 expect(currentTask()?.answer).toBe("진행 완료");
});
it("blocks double enqueue while preserving status questions",()=>{
 expect(duplicateTurn("같은  요청","같은 요청",[])).toBe(true);
 expect(duplicateTurn("한 번 더 빌드","",["수정 후 빌드"])).toBe(true);
 expect(duplicateTurn("빌드 상태는?","빌드",[])).toBe(false);
});
