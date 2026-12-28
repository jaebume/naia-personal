const fs = require('node:fs');
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {registerHooks} = require('node:module');
registerHooks({resolve(spec,ctx,next) {
 if(spec.endsWith('.js') && ctx.parentURL?.includes('/agent/src/')) return next(spec.slice(0,-3)+'.ts',ctx);
 return next(spec,ctx);
}});
const {readChatFile}=require('./shell/packages/shell/src/lib/read-chat-file.ts');
const {chatRequestToDomain}=require('./agent/src/main/adapters/grpc/grpc-codec.ts');
const {decodeRequest}=require('./agent/src/main/adapters/protocol.ts');
const {makeCodexAppServerProvider}=require('./agent/src/main/adapters/codex-app-server-provider.ts');
const mobile=fs.readFileSync(__dirname+'/./companion/mobile/mobile.js','utf8');
const mobileRead = require('node:vm').runInNewContext('('+mobile.slice(mobile.indexOf('async function readChatFile'),mobile.indexOf('let selectedFile')).trim()+'\n)',{TextDecoder,Uint8Array});
for(const read of [readChatFile,mobileRead]){
 test((read===mobileRead?'mobile':'desktop')+' file validation',async()=>{
  assert.equal((await read(new File(['한글'],'글.txt'))).body,'한글');
  for(const f of [new File([],'empty.txt'),new File(['x'],'wrong.png'),new File(['x'],'x.exe'),new File(['x'.repeat(64001)],'big.md'),new File([new Uint8Array([255])],'bad.txt')]) await assert.rejects(read(f));
 });
}
test('transport and Codex photo input',async()=>{
 const uri='data:image/jpeg;base64,/9j/2Q==';
 const msg={role:'user',content:'질문\n'+uri,attachments:[{kind:'image',id:'photo_1',mimeType:'image/jpeg',localRef:'chat_photo_v1',sizeBytes:4}]};
 const req={type:'chat_request',requestId:'test',messages:[msg]};
 for(const decoded of [chatRequestToDomain(req),decodeRequest(JSON.stringify(req))]){
  const provider=makeCodexAppServerProvider({async *runTurn(input){
   assert.deepEqual(input.photos,[uri]);
   assert.ok(input.prompt.includes('질문')&&!input.prompt.includes('base64'));
   yield {kind:'completed'};
  }});
  for await(const chunk of provider.chat({model:'test'},decoded.messages,{})){}
 }
 msg.content='wrong';
 assert.throws(()=>chatRequestToDomain(req));
 assert.equal(decodeRequest(JSON.stringify(req)),null);
});
test('mobile explicit send only, no body in history, clear on success', async()=>{
 const noop=()=>{};
 const html=fs.readFileSync(__dirname+'/companion/mobile/index.html','utf8');
 const fields=Object.fromEntries([...html.matchAll(/\bid=["']([^"']+)["']/g)].map(([,id])=>[id,{setAttribute:noop,removeAttribute:noop}]));
 fields.msg.value='요약';
 fields.threads.value='abc';
 fields.msg.addEventListener=(type,handler)=>{fields.msg[type]=handler};
 const calls=[];
 let cancelledCheckins=0;
 const env={ $:id=>fields[id], desk:false, synced:true, thread:'abc', rev:'old', rows:[],epoch:0,
  cancelCheckin:()=>{cancelledCheckins++},
  stop:noop, bubble:noop, notice:noop, portrait:null, renderHistory:noop, syncChat:noop, crypto:require('node:crypto'),setInterval:noop,
  speechLine:text=>({text}), api:async(path,payload)=>{calls.push(payload);return {session:'abc',text:'ok'}},token:'test'};
 const script=mobile.slice(mobile.indexOf('let selectedFile='),mobile.indexOf("let thread=''"));
 const api=require('node:vm').runInNewContext(script+"\nselectedFile={name:'memo.txt',body:'sample'};({send,get:()=>selectedFile})",env);
 await assert.rejects(api.send(), /첨부를 확인/);
 fields.msg.input();
 assert.equal(cancelledCheckins,1);
 fields.threads.value='other';
 await assert.rejects(api.send(true), /선택된 대화/);
 env.thread='other';
 await assert.rejects(api.send(true), /선택된 대화/);
 env.thread=fields.threads.value='abc';
 assert.equal(calls.length,0);
 await api.send(true);
 assert.equal(calls[0].attachment.body,'sample');
 assert.equal(api.get(),null);
 assert.ok(!JSON.stringify(env.rows).includes('sample'));
});
