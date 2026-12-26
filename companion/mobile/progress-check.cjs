// Only simulated HTTPS responses in a disposable browser context.
const {chromium}=require(process.env.NAIA_PLAYWRIGHT||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const origin='https://mobile-test.invalid';
const csp=fs.readFileSync('auth.go','utf8').match(/"Content-Security-Policy", "([^"]+)"/)[1];
(async()=>{
 const browser=await chromium.launch({executablePath:'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',headless:true,chromiumSandbox:true,args:['--mute-audio','--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking','--no-proxy-server','--disable-extensions']});
 try{
 const ctx=await browser.newContext({viewport:{width:360,height:760},isMobile:true,serviceWorkers:'block'});
 const page=await ctx.newPage(),errors=[],ids=[];
 let paired=false,job={},cancelled=0,fail=false,rows=[],lost=false;
 page.setDefaultTimeout(6500);
 page.on('pageerror',e=>errors.push(e.message));
 page.on('dialog',d=>d.accept());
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
  if(path==='/history'||path==='/poll')return reply({sessions:rows.length?[{id:'x',label:'시험',updated:Date.now()}]:[],rows,session:rows.length?'x':'',rev:rows.length?'1':''});
  if(path==='/chat'){
   const id=req.headers()['x-naia-request'];assert.match(id,/^[a-f0-9-]{36}$/);
   assert(!ids.includes(id));ids.push(id);
   job={state:'running',seconds:0,id,step:'요청 접수',quiet:0,log:['00:00  요청 접수'],session:rows.length?'x':''};
   if(lost)return route.abort();
   return reply(job)
  }
  if(path==='/progress'){if(fail)return route.abort();return reply(job)}
  if(path==='/interrupt'){
   cancelled++;assert.equal(req.postDataJSON().id,job.id);job.state='stopping';return reply(job);
  }
  return reply({});
 });
 const ready=()=>page.waitForSelector('#app:not([hidden]) #send:enabled');
 const send=async()=>{await page.fill('#msg','시험');await page.click('#send');await ready()};
 const tick=()=>page.evaluate(()=>watchProgress(true));
 await page.goto(origin);await page.fill('#code','123456789012');await page.click('#login');await ready();await page.uncheck('#aloud');
 await send();await page.waitForSelector('#jobCancel');assert.equal(ids.length,1);
 await send();assert.equal(ids.length,1);
 await page.fill('#msg','');
 Object.assign(job,{seconds:31,step:'Chrome 읽기',log:['00:02  Chrome 읽기','00:30  <b>기록</b>']});
 await tick();assert.match(await page.innerText('#jobTime'),/0:3/);assert.match(await page.innerText('#status'),/Chrome/);
 await page.click('#jobDetails summary');assert.equal(await page.locator('#jobLog b').count(),0);
 assert(await page.evaluate(()=>document.body.scrollWidth<=innerWidth));
 await page.click('#jobToggle');assert(!await page.isVisible('#jobPanel'));
 fail=true;await tick();fail=false;
 await page.reload();await ready();await page.waitForSelector('#jobCancel');
 assert.equal(ids.length,1);
 await page.click('#jobCancel');await page.waitForFunction(()=>document.querySelector('#jobState').textContent==='중단 중');
 job.state='cancelled';job.step='중단했습니다.';await tick();
 assert.equal(cancelled,1);assert(!await page.isVisible('#jobCancel'));
 await page.click('#jobToggle');await page.uncheck('#aloud');await send();
 Object.assign(job,{state:'done',step:'답변 완료',session:'x',seconds:88,text:'테스트 <script>안녕</script>',emotion:'happy'});
 rows=[{role:'user',content:'시험'},{role:'assistant',content:job.text,emotion:'happy'}];
 await tick();await page.waitForSelector('#history .play');
 assert.equal(await page.locator('#history script').count(),0);assert.equal(ids.length,2);
 await page.reload();await ready();assert(!await page.isVisible('#job'));
 lost=true;await send();await page.waitForSelector('#jobCancel');assert.equal(ids.length,3);
 await page.reload();await ready();await page.waitForSelector('#jobCancel');
 Object.assign(job,{state:'done',step:'완료',session:'x',text:'재연결 답변'});
 rows.push({role:'user',content:'시험'},{role:'assistant',content:job.text});
 await tick();await page.waitForFunction(()=>document.querySelector('#history').innerText.includes('재연결 답변'));
 lost=false;
 await page.evaluate(()=>showFile({name:'draft.txt',body:'draft-only',image:''},'첨부 확인'));
 await send();await page.waitForSelector('#jobCancel');
 await page.fill('#msg','새로운 내용');
 Object.assign(job,{state:'failed',step:'실패'});
 await tick();await page.waitForSelector('#jobRestore');
 await page.click('#jobRestore');assert.equal(await page.inputValue('#msg'),'새로운 내용');
 await page.fill('#msg','');await page.click('#jobRestore');
 assert.equal(await page.inputValue('#msg'),'시험');
 assert.equal(await page.textContent('#fileName'),'draft.txt');
 assert.equal(await page.evaluate(()=>jobDraft),null);
 assert.equal(ids.length,4);
 await page.click('#lock');assert(!await page.isVisible('#job'));assert.equal(await page.textContent('#jobAnswer'),'');
 assert.deepEqual(errors,[]);
 console.log('PASS mobile progress, duplicate guard, 30s heartbeat, escaped log, collapse, interrupted network, reload, cancel, shared answer, lost response, lock');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
