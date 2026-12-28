// Disposable browser. Synthetic jobs only, including failures after PC acceptance.
const {chromium}=require(process.env.NAIA_PLAYWRIGHT||'playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
const origin='https://resume.invalid';
const csp=fs.readFileSync('auth.go','utf8').match(/"Content-Security-Policy", "([^"]+)"/)[1];
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,chromiumSandbox:true,
  args:['--mute-audio','--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking','--no-proxy-server','--disable-extensions']});
 let release,openEditor;
 try{
  const p=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true,locale:'ko-KR',serviceWorkers:'block'});
  let paired=false,offline=true,mode='',job={},rev=1,dialogs=0,loginCount=0,missing=false;
  const rows=[{role:'assistant',content:'시작'}],requests=[],errors=[],reads=[];
  p.setDefaultTimeout(4000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('dialog',d=>{dialogs++;return d.dismiss()});
  await p.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),k=u.pathname;
   if(u.origin!==origin){errors.push('external URL');return route.abort()}
   const file={'/':'index.html','/mobile.js':'mobile.js','/style.css':'style.css','/portrait.js':'portrait.js'}[k];
   if(file)return route.fulfill({path:file,headers:{'Content-Security-Policy':csp}});
   const reply=json=>route.fulfill({json});
   if(k==='/challenge')return reply(paired?{challenge:'demo'}:{pair:true});
   if(k==='/pair'){paired=true;return reply({})}
   if(k==='/login')return reply({token:'demo-'+(++loginCount)});
   if(k==='/status')return reply({model:'시험',voice:'시험'});
   if(k==='/files')return reply({names:['memo.txt']});
   if(k==='/open'){
    await new Promise(done=>{openEditor=done});
    return reply({version:'v1',body:'편집 전'});
   }
   if(k==='/chat'){
    const id=req.headers()['x-naia-request'];
    if(!id||requests.includes(id))errors.push('duplicate');
    requests.push(id);
    if(mode==='hold'){
     await new Promise(done=>{release=done});
     return route.abort().catch(()=>{});
    }
    offline=true;
    job=mode==='lost'?{state:'running',id,session:'A',seconds:1,step:'접수',quiet:0,log:[]}:{};
    return route.abort();
   }
   if(k==='/history'||k==='/poll'){
    const q=req.postDataJSON();
    if(offline)return route.abort();
    reads.push({path:k,...q});
    if(q.presenceOnly)return reply({});
    const session=q.session==='latest'?'A':q.session;
    if(missing&&session==='A')return reply({session:'',sessions:[],missing:true});
    const data={session,rev:session?String(rev):'',catalog:'cat'+rev,sessions:[{id:'A',updated:1,label:'시험'}]};
    if(session&&q.rev!==data.rev)data.rows=rows;
    return reply(data);
   }
   if(k==='/progress')return offline?route.abort():reply(job);
   if(!['/approvals','/logout','/bgm-stop'].includes(k))errors.push(k);
   return reply({});
  });
  const ready=()=>p.waitForSelector('#app:not([hidden]) #send:enabled');
  const settle=()=>p.waitForFunction(()=>!pending&&!polling&&!jobPoll&&!historyRetry?.busy);
  const online=async()=>{offline=false;await p.evaluate(()=>dispatchEvent(new Event('online')));await settle()};
  const send=async text=>{await p.fill('#msg',text);await p.click('#send');await ready();await settle()};
  const attach=()=>p.evaluate(()=>showFile({name:'demo.txt',body:'본문 예제',image:''},'시험 첨부'));
  const poll=async()=>{await settle();await p.evaluate(()=>watchPC());await settle()};
  const joined=()=>p.evaluate(()=>synced&&thread==='A');
  const report=async label=>console.log(label,await p.evaluate(()=>({synced,thread,interrupted:!!interrupted,state:job?.state})));
  await p.goto(origin);await p.fill('#code','123456789012');await p.click('#login');await ready();
  await p.uncheck('#aloud');await settle();
  const expiry=await p.evaluate(()=>idleAt);await online();await report('initial history online');
  assert.equal(await p.evaluate(()=>idleAt),expiry);
  const first=await joined();
  if(!first)await p.evaluate(()=>syncChat('latest'));
  mode='lost';await attach();await send('질문 하나');
  await p.fill('#msg','보존할 편집본');
  assert.equal(await p.inputValue('#msg'),'보존할 편집본');
  Object.assign(job,{state:'done',step:'완료',text:'첫 답변'});
  rows.push({role:'user',content:'질문 하나'},{role:'assistant',content:job.text});rev++;
  const until=await p.evaluate(()=>idleAt);
  offline=false;await poll();await report('late progress without online event');
  assert.equal(await p.evaluate(()=>idleAt),until);
  const completed=await p.evaluate(()=>synced&&job?.state==='done'&&!interrupted&&$('history').textContent.includes('첫 답변'));
  assert.equal(await p.inputValue('#msg'),'보존할 편집본');assert.equal(await p.innerText('#fileName'),'demo.txt');
  if(!completed){await online();await p.waitForFunction(()=>synced)}
  mode='unconfirmed';await send('같은 문장');await online();await report('unconfirmed with online event');
  const unknown=await joined();
  const quiet=reads.at(-1).path==='/poll'&&reads.at(-1).session==='A'&&!reads.at(-1).sync.follow;
  if(!unknown){await p.click('#sync');await ready()}
  await p.click('#send');await ready();assert.equal(dialogs,1);
  assert.equal(requests.length,2);assert.equal(await p.inputValue('#msg'),'같은 문장');
  mode='hold';await p.fill('#msg','잠금 전 입력');await p.click('#send');
  for(let i=0;i<150&&!release;i++)await p.waitForTimeout(20);
  assert(release);
  await p.click('#lock');
  const unlocked=!!await p.waitForSelector('#login:enabled',{timeout:1400}).catch(()=>null);
  console.log('lock releases pending login',unlocked);
  if(!unlocked)release();
  await p.waitForSelector('#login:enabled');
  assert.equal(await p.inputValue('#msg'),'');assert.equal(await p.textContent('#history'),'');
  assert.equal(await p.textContent('#fileName'),'');
  assert(await p.evaluate(()=>!token&&!interrupted&&!historyRetry&&!jobDraft&&!draftOwner&&!selectedFile));
  await online();assert.equal(loginCount,1);assert(await p.isVisible('#login'));
  await p.click('#login');await ready();await p.fill('#msg','새 연결');release();await poll();
  assert.equal(await p.inputValue('#msg'),'새 연결');assert.equal(loginCount,2);
  assert.equal(requests.length,3);assert.deepEqual(errors,[]);
  assert.deepEqual({first,completed,unknown,quiet,unlocked},{first:true,completed:true,unknown:true,quiet:true,unlocked:true});
  mode='lost';await attach();await send('늦은 접수');
  const late=job;job={};await online();
  assert.equal(await p.inputValue('#msg'),'늦은 접수');
  job=late;await poll();
  assert(await p.evaluate(()=>activeJob()&&!interrupted&&!selectedFile&&!$('msg').value));
  Object.assign(job,{state:'done',step:'완료',text:'두 번째 답변'});
  rows.push({role:'user',content:'늦은 접수'},{role:'assistant',content:job.text});rev++;
  await p.evaluate(()=>watchProgress(true));await settle();
  assert.equal(requests.length,4);assert((await p.innerText('#history')).includes(job.text));
  await p.click('#workTab');await ready();await p.fill('#filename','memo.txt');await p.click('#open');
  for(let i=0;i<150&&!openEditor;i++)await p.waitForTimeout(20);
  assert(openEditor);
  const at=reads.length;
  await p.evaluate(()=>dispatchEvent(new Event('online')));openEditor();await ready();await settle();
  const queued=reads.length>at;
  await p.fill('#body','저장 안 한 메모');await poll();
  const busy=reads.at(-1).presenceOnly&&reads.at(-1).sync.busy;
  await p.click('#talkTab');await ready();await poll();
  const hiddenDraft=reads.at(-1).sync.busy;
  assert.equal(await p.inputValue('#body'),'저장 안 한 메모');
  assert(!JSON.stringify(reads).includes('memo.txt')&&!JSON.stringify(reads).includes('저장 안 한 메모'));
  console.log('workspace protection',{queued,busy,hiddenDraft});
  assert(queued&&busy&&hiddenDraft);
  await p.fill('#msg','');missing=true;await poll();
  assert(await p.evaluate(()=>!synced&&$('syncState').textContent.includes('삭제')));
  const before=reads.length;await online();await poll();
  assert(reads.slice(before).every(q=>q.presenceOnly&&q.sync.busy));
  await p.click('#lock');offline=true;missing=false;job={};
  assert.equal(await p.inputValue('#body'),'');
  await p.click('#login');await ready();await p.fill('#msg','새 대화에서 작성');await online();
  assert(await p.evaluate(()=>synced&&thread===''&&draftOwner===''));
  assert.equal(await p.inputValue('#msg'),'새 대화에서 작성');assert.equal(requests.length,4);
  assert.deepEqual(errors,[]);
  console.log('PASS reconnect, late progress, attachment, edited draft, duplicate confirmation, lock, new login, missing thread, workspace, new chat');
 }finally{openEditor?.();release?.();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
