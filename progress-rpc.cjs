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
