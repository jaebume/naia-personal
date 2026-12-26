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
 let paired=false,rows=[],calls=0,client='',audio=false;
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
  if(path==='/tts'){
   calls++;
   const result=await fetch('http://127.0.0.1:18243/v1/audio/speech',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({voice:'default',model:'tts',input:req.postDataJSON().text,response_format:'wav'})});
   assert(result.ok);const body=Buffer.from(await result.arrayBuffer());assert(body.length>8000);
   return route.fulfill({body,contentType:'audio/wav'});
  }
  if(path==='/history'||path==='/poll'){
   const q=req.postDataJSON();client=q.sync.client;audio=!!q.sync.audio;
   return reply({pc:{session:'x',enabled:true,at:Date.now(),next:Date.now()+600000},sessions:[{id:'x',label:'시험',updated:Date.now()}],rows,session:'x',rev:String(rows.length)});
  }
  return reply({});
 });
 const ready=()=>page.waitForSelector('#app:not([hidden]) #send:enabled');
 const tick=async()=>{await page.waitForFunction(()=>!polling);await page.evaluate(()=>watchPC())};
 await page.goto(origin);await page.fill('#code','123456789012');await page.click('#login');await ready();
 await page.waitForSelector('#checkinBar');if(await page.isVisible('#checkinAudio'))await page.click('#checkinAudio');
 await tick();assert(audio);assert(client);
 rows.push({role:'assistant',content:'좋은 아침이에요. 오늘은 무엇을 해 볼까요?',proactive:true,playOn:client,timestamp:Date.now()});
 await tick();await page.waitForFunction(()=>source!==null);assert.equal(calls,1);
 assert((await page.innerText('#history')).includes('좋은 아침'));
 await tick();assert.equal(calls,1);
 await page.evaluate(()=>stop());
 const old=client;await page.reload();await ready();await tick();assert.notEqual(old,client);assert.equal(calls,1);
 await page.uncheck('#aloud');await tick();
 rows.push({...rows[0],timestamp:Date.now(),playOn:client});await tick();assert.equal(calls,1);
 assert.equal(await page.locator('.bubble').count(),2);
 assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 assert.deepEqual(errors,[]);
 console.log('PASS authenticated page, PC presence, Pulip WAV playback, duplicate, reload, mute, 360px');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
