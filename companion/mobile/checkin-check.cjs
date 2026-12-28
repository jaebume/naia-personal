// Isolated mobile browser, temporary pairing and synthetic turns. Only real service is loopback TTS.
const {chromium}=require(process.env.NAIA_PLAYWRIGHT);
const fs=require('node:fs'),assert=require('node:assert/strict');
const origin='https://mobile-test.invalid';
const csp=fs.readFileSync('auth.go','utf8').match(/"Content-Security-Policy", "([^"]+)"/)[1];
(async()=>{
 const browser=await chromium.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true,chromiumSandbox:true,args:['--mute-audio','--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking','--no-proxy-server','--disable-extensions']});
 try{
 const ctx=await browser.newContext({viewport:{width:360,height:760},isMobile:true,serviceWorkers:'block'});
 const page=await ctx.newPage(),errors=[];
 let paired=false,rows=[],calls=0,client='',audio=false,sample,busy=false,skew=0,pcSession='x';
 page.setDefaultTimeout(12000);
 page.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',async route=>{
  const req=route.request(),u=new URL(req.url()),path=u.pathname;
  if(u.origin!==origin)return route.abort();
  const asset={'/':'index.html','/mobile.js':'mobile.js','/style.css':'style.css','/portrait.js':'portrait.js'}[path];
  if(asset)return route.fulfill({path:asset,headers:{'Content-Security-Policy':csp}});
  const reply=json=>route.fulfill({json});
  if(path==='/challenge')return reply(paired?{challenge:'example'}:{pair:true});
  if(path==='/pair'){paired=true;return reply({})}
  if(path==='/login')return reply({token:'fake-test-token'});
  assert.equal(req.headers().authorization,'Bearer fake-test-token');
  if(path==='/status')return reply({model:'모의',voice:'시험'});
  if(path==='/files')return reply({names:[]});
  if(path==='/tts'){
   calls++;
   if(sample)return route.fulfill({body:sample,contentType:'audio/wav'});
   const result=await fetch('http://127.0.0.1:18243/v1/audio/speech',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({voice:'default',model:'tts',input:req.postDataJSON().text,response_format:'wav'})});
   assert(result.ok);const body=Buffer.from(await result.arrayBuffer());assert(body.length>8000);
   sample=body;
   return route.fulfill({body,contentType:'audio/wav'});
  }
  if(path==='/history'||path==='/poll'){
   const q=req.postDataJSON();client=q.sync.client;audio=!!q.sync.audio;busy=!!q.sync.busy;
   return reply({pc:{session:pcSession,enabled:true,at:Date.now()+skew,next:Date.now()+600000},sessions:[{id:'x',label:'시험',updated:Date.now()}],rows,session:'x',rev:String(rows.length)});
  }
  return reply({});
 });
 const ready=()=>page.waitForSelector('#app:not([hidden]) #send:enabled');
 const tick=async()=>{await page.waitForFunction(()=>!polling);await page.evaluate(()=>watchPC())};
 await page.goto(origin);await page.fill('#code','123456789012');await page.click('#login');await ready();
 await page.waitForSelector('#checkinBar');if(await page.isVisible('#checkinAudio'))await page.click('#checkinAudio');
 await tick();assert(audio);assert(client);
 rows.push({role:'assistant',content:'좋은 아침이에요. 오늘은 무엇을 해 볼까요?',proactive:true,playOn:client,timestamp:Date.now()});
 await tick();await page.waitForFunction(()=>!!source);assert.equal(calls,1);
 assert((await page.innerText('#history')).includes('좋은 아침'));
 await tick();assert.equal(calls,1);
 await page.evaluate(()=>stop());
 // Use one real local WAV. Pause either the fetch or the decoder so each
 // interaction happens after the greeting arrived and before it could play.
 await page.evaluate(()=>{
  const w=window,decode=ctx.decodeAudioData.bind(ctx),fetchVoice=window.fetch,start=AudioBufferSourceNode.prototype.start;
  w.voiceTest={starts:0,aborted:0,stage:'',release:null};
  const test=w.voiceTest;
  AudioBufferSourceNode.prototype.start=function(...args){
   if(test.failStart){test.failStart=false;throw new DOMException('Playback failed','InvalidStateError')}
   test.starts++;return Reflect.apply(start,this,args);
  };
  const hold=(stage,signal)=>{
   if(test.stage!==stage)return;
   test.stage='';
   return new Promise((resolve,reject)=>{
    test.release=resolve;
    signal?.addEventListener('abort',()=>{test.aborted++;reject(new DOMException('test cancelled','AbortError'))},{once:true});
   });
  };
  window.fetch=async(url,options)=>{
   const result=await fetchVoice(url,options);
   if(url==='/tts')await hold('fetch',options.signal);
   if(url==='/poll')await hold('history');
   return result;
  };
  ctx.decodeAudioData=async data=>{
   const buffer=await decode(data);
   await hold('decode');
   return buffer;
  };
 });
 const greeting=rows[0];
 for(let i=1;i<=24;i++)rows.push({role:'assistant',content:'읽기 연습 '+i,timestamp:Date.now()-5000+i});
 await tick();
 const starts=()=>page.evaluate(()=>window.voiceTest.starts);
 const holdNext=async(stage='decode')=>{
  await page.waitForFunction(()=>!polling&&!pending&&!preparingSpeech);
  await page.evaluate(stage=>{
   stop();jumpToLatest();
   window.voiceTest.stage=stage;window.voiceTest.release=null;
  },stage);
  rows.push({...greeting,playOn:client,timestamp:Date.now()});
  await page.evaluate(()=>{void watchPC()});
  await page.waitForFunction(()=>!!window.voiceTest.release);
 };
 const release=async()=>{
  await page.evaluate(()=>window.voiceTest.release());
  await page.waitForFunction(()=>!polling&&!pending&&!preparingSpeech);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 };
 const leaked=[];
 const interrupted=async(name,act,stage)=>{
  const before=await starts();
  await holdNext(stage);
  await act();
  await release();
  if(await starts()!==before)leaked.push(name);
  await page.evaluate(()=>stop());
 };
 await interrupted('typing',async()=>{
  await page.fill('#msg','작성 중');
  await page.evaluate(()=>notice('새로운 상태 표시'));
 },'fetch');
 assert.equal(await page.innerText('#status'),'새로운 상태 표시');
 assert.equal(await page.inputValue('#msg'),'작성 중');
 await page.fill('#msg','');
 await interrupted('reading',async()=>{
  await page.locator('#history').evaluate(el=>el.scrollTop=130);
  await page.waitForSelector('#jumpLatest:not([hidden])');
 });
 assert(Math.abs(await page.locator('#history').evaluate(el=>el.scrollTop)-130)<2);
 await page.click('#jumpLatest');
 await interrupted('attachment',()=>page.click('#addFile'));
 assert(await page.isVisible('#attachMenu'));
 await page.click('#cancelFile');
 await interrupted('file',async()=>{
  await page.setInputFiles('#pickFile',{name:'fixture.txt',mimeType:'text/plain',buffer:Buffer.from('첨부 시험')});
  await page.waitForSelector('#attachment:not([hidden])');
 });
 assert.equal(await page.innerText('#fileName'),'fixture.txt');
 await page.click('#dropFile');
 await interrupted('editing then clearing',async()=>{
  await page.fill('#msg','입력');await page.fill('#msg','');
 });
 await interrupted('newer message',async()=>{
  rows.push({role:'assistant',content:'새 답변',timestamp:Date.now()});
  await tick();
  assert(busy,'PC should see that audio preparation is in progress');
 });
 await interrupted('different PC conversation',async()=>{
  pcSession='elsewhere';await tick();
  pcSession='x';await tick();
 });
 await interrupted('Korean composition',()=>page.locator('#msg').dispatchEvent('compositionstart'));
 await interrupted('hidden and visible',async()=>{
  await page.evaluate(()=>{
   Object.defineProperty(document,'hidden',{value:true,configurable:true});
   document.dispatchEvent(new Event('visibilitychange'));
   Reflect.deleteProperty(document,'hidden');
   document.dispatchEvent(new Event('visibilitychange'));
  });
 });
 // Only a small fraction of the 25 s delivery window remains.
 skew=23500;
 await interrupted('late decoder',()=>page.waitForFunction(()=>!preparingSpeech,null,{timeout:2800}));
 skew=0;
 await interrupted('mute',()=>page.uncheck('#aloud'));
 await page.check('#aloud');
 await tick();
 console.log('late automatic starts',JSON.stringify(leaked));
 assert.deepEqual(leaked,[]);
 assert.equal(await page.evaluate(()=>window.voiceTest.aborted),1);
 assert((await page.innerText('#history')).includes('좋은 아침'));
 const count=calls;
 await tick();assert.equal(calls,count,'a skipped greeting must not restart');
 const played=await starts();
 await holdNext();
 assert.equal(await page.evaluate(()=>polling),false,'speech should not block presence checks');
 await page.locator('.bubble .play').last().click();
 await page.waitForFunction(()=>!!source);
 await release();
 assert.equal(await starts(),played+1,'manual replay wins');
 assert(await page.isVisible('#silence'));
 await page.click('#silence');
 await holdNext();
 await release();
 assert.equal(await starts(),played+2,'an uninterrupted greeting should play');
 await page.evaluate(()=>stop());
 assert.deepEqual(errors,[]);
 console.log('PASS interrupted proactive voice, reading, draft, attachment menu, manual replay, fresh greeting');
 // Pause a real replay at both asynchronous steps. Cancelling it must
 // release the composer before we let either promise finish.
 const prepareReplay=async stage=>{
  await page.waitForFunction(()=>!polling&&!pending&&!preparingSpeech);
  await page.evaluate(stage=>{
   window.voiceTest.stage=stage;window.voiceTest.release=null;
  },stage);
  await page.locator('.bubble .play').last().click();
  await page.waitForFunction(()=>!!window.voiceTest.release);
 };
 const sampleControls=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>
  resolve({blocked:pending||$('send').disabled||$('workTab').disabled,stale:!$('status').hidden,
   busy:!!preparingSpeech,aborted:window.voiceTest.aborted})))));
 const snapshots=[];
 for(const stage of ['fetch','decode']){
  await prepareReplay(stage);
  await page.uncheck('#aloud');
  snapshots.push(await sampleControls());
  await release();
  await page.check('#aloud');
 }
 const beforeResume=calls;
 await page.waitForFunction(()=>!polling&&!pending);
 await page.evaluate(()=>{
  window.voiceTest.stage='history';window.voiceTest.release=null;
  showProgress({id:'test-done',session:'x',seconds:5,log:[],state:'done',step:'완료',text:'시험 응답'},true);
 });
 await page.waitForFunction(()=>!!window.voiceTest.release);
 await page.uncheck('#aloud');
 await release();
 await page.waitForFunction(()=>!historyRetry&&!preparingSpeech);
 const lateFetch=calls-beforeResume;
 console.log('mute during replay',JSON.stringify(snapshots),'TTS requested after mute during recovery',lateFetch);
 assert.deepEqual(snapshots,Array(2).fill({blocked:false,stale:false,busy:false,aborted:2}));
 assert.equal(lateFetch,0);
 assert.equal(await starts(),played+2);
 await page.click('#jobDetails summary');
 assert(await page.isVisible('#jobOpen'));
 assert.equal(await page.innerText('#jobAnswer'),'시험 응답');
 await page.click('#jobToggle');
 await page.check('#aloud');
 await page.fill('#msg','보내지 않은 내 답장');
 await page.setInputFiles('#pickFile',{name:'keep.txt',mimeType:'text/plain',buffer:Buffer.from('유지')});
 await page.waitForSelector('#attachment:not([hidden])');
 await prepareReplay('decode');
 assert.equal(await page.innerText('#silence'),'음성 취소');
 assert(await page.isVisible('#silence'));
 assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 await page.evaluate(()=>notice('새로운 안내'));
 await page.click('#silence');
 await ready();
 assert.equal(await page.innerText('#status'),'새로운 안내');
 assert.equal(await page.inputValue('#msg'),'보내지 않은 내 답장');
 assert.equal(await page.innerText('#fileName'),'keep.txt');
 await page.locator('.bubble .play').last().click();
 await page.waitForFunction(()=>!!source);
 await release();
 assert.equal(await starts(),played+3,'finishing a cancelled decode must not interrupt a later replay');
 assert.equal(await page.innerText('#silence'),'재생 중지');
 assert(await page.evaluate(()=>!!source));
 await page.click('#silence');await page.click('#dropFile');await page.fill('#msg','');
 await prepareReplay('decode');
 await page.click('#silence');await ready();
 await page.click('#workTab');
 await page.waitForSelector('#desk:not([hidden])');
 await release();
 assert(await page.isHidden('#status'));
 assert.equal(await starts(),played+3);
 await page.click('#talkTab');
 await ready();
 await page.evaluate(()=>{window.voiceTest.failStart=true});
 await page.locator('.bubble .play').last().click();
 await ready();
 const failed=await page.evaluate(()=>({playing:!!source,blocked:mobileBusy(),stop:!$('silence').hidden}));
 console.log('after refused audio start',JSON.stringify(failed));
 assert.deepEqual(failed,{playing:false,blocked:false,stop:false});
 assert.match(await page.innerText('#status'),/다시 듣기/);
 await page.locator('.bubble .play').last().click();
 await page.waitForFunction(()=>!!source);
 await page.click('#silence');
 assert.equal(await starts(),played+4);
 assert.deepEqual(errors,[]);
 console.log('PASS immediate voice cancellation, recovery mute, draft and attachment preservation, replay ownership');
 const requests=calls,previousRows=rows.length;
 const old=client;await page.reload();await ready();await tick();assert.notEqual(old,client);assert.equal(calls,requests);
 await page.uncheck('#aloud');await tick();
 rows.push({...rows[0],timestamp:Date.now(),playOn:client});await tick();assert.equal(calls,requests);
 assert.equal(await page.locator('.bubble').count(),previousRows+1);
 assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);
 console.log('PASS authenticated page, PC presence, Pulip WAV playback, duplicate, reload, mute, 360px');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
