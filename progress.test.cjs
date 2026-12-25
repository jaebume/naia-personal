const {test}=require("node:test");
const assert=require("node:assert/strict");
const {randomUUID}=require("node:crypto");
const {TurnProgress,codexProgress}=require('./agent/src/main/adapters/turn-progress.ts');
const req=(text="수정 후 빌드")=>({kind:"chat",requestId:"req-"+Date.now()+"-"+randomUUID(),sessionId:"a",messages:[{role:"user",content:text}]});
test("dedupe during active build, terminal replay and cancellation",()=>{
 const p=new TurnProgress(),r=req();
 assert.equal(p.begin(r),undefined);
 assert.match(p.begin(req()),/동일/);
 assert.match(p.begin(req("다시 빌드")),/빌드/);
 assert.equal(p.begin(req("빌드 상태는?")),undefined);
 p.record(r.requestId,{kind:"error",message:"cancelled"});
 assert.equal(p.get(r.requestId).state,"stopped");
 assert.ok(p.begin(r));
 assert.equal(p.begin(req()),undefined);
});
test("progress tracks separate agents and plan without capturing command text or hidden output",()=>{
 const p=new TurnProgress(),r=req("secret-prompt");
 p.begin(r);
 const emit=e=>p.record(r.requestId,e);
 const cb=codexProgress("t","v",message=>emit({kind:"logEntry",level:"task",message}));
 const post=(type,item)=>cb("item/"+type,{item,threadId:"t",turnId:"v"});
 cb("turn/plan/updated",{threadId:"t",plan:[{step:"PC 빌드 secret-project",status:"pending"}]});
 post("started",{type:"commandExecution",command:"cargo build secret-path",id:"build"});
 post("completed",{type:"collabAgentToolCall",receiverThreadIds:["1","2"],agentsStates:{"1":{status:"completed",message:"secret-reply"},"2":{status:"running"}}});
 emit({kind:"thinking",text:"secret-thinking"});
 emit({kind:"text",text:"답변"});
 assert.deepEqual(p.get(r.requestId).steps.map(s=>s.state),["waiting","running","done","running"]);
 assert.equal(p.get(r.requestId).answer,undefined);
 cb("turn/completed",{threadId:"2",turn:{status:"completed"}});
 post("completed",{type:"commandExecution",command:"cargo build secret",exitCode:1,id:"build"});
 emit({kind:"finish"});
 const result=p.get(r.requestId);
 assert.doesNotMatch(JSON.stringify(result),/secret/);
 assert.equal(result.answer,"답변");
 assert.deepEqual(result.steps.map(s=>s.state),["unknown","done","done","failed"]);
});
test("expired job and missing ID don't return another job's result",()=>{
 const p=new TurnProgress(),r=req();
 p.begin(r);p.record(r.requestId,{kind:"finish"});
 const now=Date.now;
 try{Date.now=()=>now()+3600001;assert.equal(p.get(r.requestId),null);}
 finally{Date.now=now;}
 assert.equal(p.get("wrong"),null);
});
