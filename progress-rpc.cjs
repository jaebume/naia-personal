// Verify packaged JS against the existing agent runtime, isolated from production.
const path=require("node:path"),fs=require("node:fs"),mod=require("node:module");
const {fileURLToPath,pathToFileURL}=require("node:url");
const assert=require("node:assert/strict");
const root=path.join(process.env.USERPROFILE,".naia-runtime/naia-floating-023/agent/");
const rt=path.join(root,"dist/main/");
const stage=path.resolve("./progress-release/pc/agent/dist/main")+path.sep;
const load=mod.createRequire(path.join(root,"package.json"));
const grpc=load("@grpc/grpc-js"),proto=load("@grpc/proto-loader");
const contract=path.join(rt,"adapters/grpc/naia_agent.proto");
const Client=grpc.loadPackageDefinition(proto.loadSync(contract,{defaults:true,oneofs:true})).naia.agent.v1.NaiaAgent;
const testRoot=path.resolve("./progress-fixture");
fs.mkdirSync(testRoot,{recursive:true});
fs.cpSync(stage,testRoot,{recursive:true});
fs.copyFileSync(contract,path.join(testRoot,"adapters/grpc/naia_agent.proto"));
const test=pathToFileURL(testRoot+path.sep).href;
mod.registerHooks({resolve(spec,ctx,next){
 if(ctx.parentURL?.startsWith(test)){
  if(spec.startsWith(".")&&fs.existsSync(fileURLToPath(new URL(spec,ctx.parentURL)))) return next(spec,ctx);
  return next(spec,{...ctx,parentURL:ctx.parentURL.replace(test,pathToFileURL(rt).href)});
 }
 return next(spec,ctx);
}});
const factProof=crypto.randomUUID().replaceAll("-","");
process.env.NAIA_FACT_CONTROL=factProof;
const {makeGrpcServer}=require(testRoot+"/adapters/grpc/grpc-server.js");
const server=makeGrpcServer({diag:{log(){}}});
const id="req-"+Date.now()+"-"+crypto.randomUUID();
let calls=0;
server.ingress.onRequest(r=>{calls++;server.egress.emit(r.requestId,{kind:"text",text:"진행"});});
async function run(){
 const endpoint=await server.start();
 const c=new Client(endpoint,grpc.credentials.createInsecure());
 const poll=async()=>{
  const rows=[];
  for await(const row of c.toolRequest({requestId:"poll-"+crypto.randomUUID(),toolName:"naia.progress."+id}))rows.push(row);
  assert.equal(rows.length,1);
  return JSON.parse(rows[0].logEntry.message);
 };
 try {
  const {makeReloadableMemory,bindDesktopMemory}=require(testRoot+"/adapters/reloadable-memory.js");
  const {makeNaiaMemory}=require(testRoot+"/adapters/naia-memory.js");
  const {LocalAdapter}=await import(pathToFileURL(path.join(root,"node_modules/@nextain/naia-memory/dist/memory/adapters/local.js")));
  const storePath=path.join(fs.mkdtempSync(path.join(testRoot,"mock-memory-")),"store.json");
  const seed=new LocalAdapter({storePath});
  const fact=x=>({id:x,project:"fixture",content:"fixture "+x,topics:[],entities:[],createdAt:1,updatedAt:1,importance:0.6,recallCount:0,lastAccessed:1,strength:0.9,sourceEpisodes:[]});
  await seed.semantic.upsert(fact("A"));await seed.semantic.upsert(fact("B"));await seed.close();
  const agent=makeNaiaMemory({storePath,project:"fixture",consolidation:false});
  await agent.ready();
  const slot=makeReloadableMemory(agent);
  bindDesktopMemory(slot);
  async function forget(path,proof){
    const md=new grpc.Metadata();
    if(proof)md.set("naia-fact-control",proof);
    md.set("naia-fact-selection-bin",Buffer.from(JSON.stringify({path,id:"A"})));
    const result=[];
    for await(const row of c.toolRequest({requestId:crypto.randomUUID(),toolName:"naia.desktop.fact.remove"},md)){
      result.push(row.logEntry?.message);
    }
    return result;
  }
  assert.deepEqual(await forget(storePath,null),["unconfirmed"]);
  assert.deepEqual(await forget(storePath+".missing",factProof),["unconfirmed"]);
  assert.deepEqual(await forget(storePath,factProof),["removed"]);
  assert.deepEqual(await forget(storePath,factProof),["unconfirmed"]);
  await agent.save("synthetic input","synthetic answer");
  await slot.close();
  const check=new LocalAdapter({storePath});
  assert.deepEqual((await check.semantic.getAll()).map(f=>f.id),["B"]);
  await check.close();
  console.log("PASS local memory control, workspace, flush and reopen");
  const q={requestId:id,messages:[{role:"user",content:"합성 빌드"}]};
  const stream=c.chat(q);
  await new Promise((resolve,reject)=>{stream.once("data",row=>row.text?resolve():reject(Error("unexpected "+Object.keys(row))));stream.on("error",e=>{if(e.code!==1)reject(e)});});
  stream.cancel();
  await new Promise(r=>setTimeout(r,100));
  assert.equal((await poll()).state,"running");
  for await(const row of c.chat({...q,requestId:"req-"+Date.now()+"-"+crypto.randomUUID()}))assert.match(row.error.message,/동일/);
  server.egress.emit(id,{kind:"text",text:" 완료"});
  server.egress.emit(id,{kind:"finish"});
  const p=await poll();
  assert.equal(p.state,"done");assert.equal(p.answer,"진행 완료");assert.equal(calls,1);
  console.log("PASS local gRPC disconnect + duplicate guard + recovered result");
 }finally{c.close();await server.shutdown();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
