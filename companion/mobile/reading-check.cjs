// Synthetic data in a disposable, network-isolated Chrome profile.
const {chromium}=require(process.env.NAIA_PLAYWRIGHT||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const origin='https://reading.invalid';
const csp=fs.readFileSync('auth.go','utf8').match(/"Content-Security-Policy", "([^"]+)"/)[1];
const fixture=n=>({role:n%2?'assistant':'user',timestamp:1700000000000+n,content:(n+1)+'번 '+(n%2?'산책을 마치면 잠시 쉬어 가요. 다음에 갈 곳도 함께 정해요.':'지금은 어디를 걸어 볼까?')});
const a=Array.from({length:80},(_,i)=>fixture(i)),b=[fixture(100),fixture(101)];
let paired=false,active='A',stamp=1700000000100,rev=1,hold,started;
(async()=>{
 const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true,chromiumSandbox:true,
  args:['--mute-audio','--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking','--no-proxy-server','--disable-extensions']});
 try{
  const p=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true,locale:'ko-KR',serviceWorkers:'block'});
  const errors=[];
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',async route=>{
   const u=new URL(route.request().url()),k=u.pathname;
   if(u.origin!==origin){errors.push('external URL');return route.abort()}
   const file={'/':'index.html','/mobile.js':'mobile.js','/style.css':'style.css','/portrait.js':'portrait.js'}[k];
   if(file)return route.fulfill({path:file,headers:{'Content-Security-Policy':csp}});
   const json=data=>route.fulfill({json:data});
   if(k==='/challenge')return json(paired?{challenge:'fixture'}:{pair:true});
   if(k==='/pair'){paired=true;return json({})}
   if(k==='/login')return json({token:'synthetic'});
   if(k==='/status')return json({model:'시험',voice:'음성 꺼짐'});
   if(k==='/files')return json({names:[]});
   if(k==='/history'||k==='/poll'){
    const q=route.request().postDataJSON();
    const dest=q.session==='latest'||(q.sync.follow&&!q.sync.busy&&q.sync.since<stamp)?active:q.session;
    if(hold&&k==='/poll'){const pending=hold;hold=null;started();await pending}
    const data={pc:{session:active,at:stamp,enabled:true},session:dest,rev:dest+rev,catalog:'cat'+rev,
      sessions:[active,active==='A'?'B':'A'].map(id=>({id,label:'연습 대화 '+id,updated:stamp}))};
    if(q.rev!==data.rev||q.session!==dest)data.rows=dest==='A'?a:b;
    return json(data);
   }
   if(['/chat','/tts','/stt','/draft','/save'].includes(k))errors.push(k);
   return json({});
  });
  const settle=()=>p.waitForTimeout(130);
  const poll=async()=>{await p.waitForFunction(()=>!polling&&!pending);await p.evaluate(()=>watchPC());await settle()};
  const snap=()=>p.evaluate(()=>{
   const h=$('history'),rect=h.getBoundingClientRect();
   const first=[...h.children].find(e=>e.getBoundingClientRect().bottom>rect.top+2);
   return {key:first?.firstChild?.textContent?.split(' ')[0],offset:Math.round(first.getBoundingClientRect().top-rect.top),
    scroll:Math.round(h.scrollTop),left:Math.round(h.scrollHeight-h.scrollTop-h.clientHeight),session:$('threads').value,
    overflow:document.documentElement.scrollWidth>innerWidth};
  });
  const same=async(original,label)=>{
   const now=await snap();
   console.log(label,original.key,original.offset,'->',now.key,now.offset);
   assert.equal(now.session,original.session);assert.equal(now.key,original.key);
   assert(Math.abs(now.offset-original.offset)<=2);assert(!now.overflow);
  };
  const jump=p.locator('#jumpLatest');
  const picture=async label=>{if(process.argv[2])await p.screenshot({path:path.join(process.argv[2],label+'.png')})};
  await p.goto(origin);await p.fill('#code','123456789012');await p.click('#login');await p.waitForSelector('.bubble');await settle();
  assert((await snap()).left<=2);
  // The Android keyboard can change only visualViewport. A preview can make
  // the final history heights identical despite an intermediate scroll clamp.
  const keyboardHeight=async height=>{
   await p.evaluate(value=>{
    if(value)Object.defineProperty(visualViewport,'height',{value,configurable:true});
    else delete visualViewport.height;
    visualViewport.dispatchEvent(new Event('resize'));
   },height);await settle();
  };
  const sample='산책할 곳을 정리해 줘.\n시간표도 참고해 줘.\n일요일이 좋아.';
  await p.setInputFiles('#pickFile',{name:'시간표.txt',mimeType:'text/plain',buffer:Buffer.from('일요일 오후\n'.repeat(8))});
  await p.waitForSelector('#attachment');await p.fill('#msg',sample);
  await keyboardHeight(330);
  assert((await snap()).left<=2);assert(!await jump.isVisible());
  const remove=await p.locator('#dropFile').boundingBox(),submit=await p.locator('#send').boundingBox();
  assert(remove.y+remove.height<=submit.y&&submit.y+submit.height<=331);
  await keyboardHeight(null);
  assert((await snap()).left<=2);assert(!await jump.isVisible());
  await p.evaluate(()=>{$('history').scrollTop=540});await settle();
  const lineBeforeEdit=await snap();
  await keyboardHeight(330);await same(lineBeforeEdit,'file and keyboard');
  await keyboardHeight(null);await same(lineBeforeEdit,'file after keyboard closes');
  await keyboardHeight(330);
  await p.locator('#dropFile').tap();await settle();
  assert(await p.locator('#attachment').isHidden());
  assert.equal(await p.inputValue('#msg'),sample);
  await same(lineBeforeEdit,'remove file while typing');
  await p.fill('#msg','');await keyboardHeight(null);
  await p.evaluate(()=>{document.activeElement.blur();jumpToLatest()});await settle();
  await p.evaluate(()=>{
   const h=$('history'),item=h.children[6];
   h.scrollTop+=item.getBoundingClientRect().top-h.getBoundingClientRect().top+8;
   window.marker=item;
  });
  await settle();
  const initial=await snap();
  const add=()=>{a.push(fixture(a.length),fixture(a.length+1));stamp+=10;rev++};
  add();await poll();await picture('reading');
  await same(initial,'append past 50 row window');
  assert(await p.evaluate(()=>$('history').contains(window.marker)));
  assert.match(await jump.innerText(),/2개/);
  add();await p.click('#sync');await settle();await same(initial,'manual refresh');
  assert.match(await jump.innerText(),/4개/);
  await p.click('#earlier');await settle();await same(initial,'load earlier');
  assert(await p.evaluate(()=>$('history').contains(window.marker)));
  assert.equal(await p.locator('.bubble').count(),84);
  await p.setViewportSize({width:640,height:360});await settle();await same(initial,'landscape');
  await p.setViewportSize({width:360,height:740});await settle();await same(initial,'portrait');
  a[4].content+='변경된 앞부분 '.repeat(30);rev++;await poll();await same(initial,'revision before anchor');
  await p.click('#workTab');await p.waitForSelector('#desk');assert(!await jump.isVisible());
  await p.click('#talkTab');await settle();await same(initial,'return from workspace');
  active='B';stamp+=100;rev++;await poll();await same(initial,'hold thread during reading');
  await picture('switch');await jump.click();await settle();
  assert((await snap()).left<=2);assert(!await jump.isVisible());
  await p.click('#recent');await settle();assert.equal((await snap()).session,'B');assert((await snap()).left<=2);
  active='A';stamp+=100;rev++;await poll();assert.equal((await snap()).session,'A');assert((await snap()).left<=2);
  await p.evaluate(()=>{const h=$('history');h.scrollTop-=45});await settle();
  const near=await snap();add();await poll();await same(near,'read just above last line');
  assert.equal(await p.locator('.bubble').count(),52);
  await jump.click();await settle();
  add();await poll();assert((await snap()).left<=2);assert(!await jump.isVisible());
  assert.equal(await p.locator('.bubble').count(),50);
  await p.setViewportSize({width:320,height:568});await settle();
  await p.evaluate(()=>{$('history').scrollTop=300});await settle();
  const small=await snap();assert(small.left>1000);
  add();await poll();await same(small,'small phone');
  assert((await jump.boundingBox()).height>=28);
  await p.evaluate(()=>{$('history').scrollTop=$('history').scrollHeight});await settle();
  assert(!await jump.isVisible());
  active='B';stamp+=100;rev++;
  let release;
  hold=new Promise(resolve=>release=resolve);
  const begun=new Promise(resolve=>started=resolve);
  const request=poll();await begun;
  await p.evaluate(()=>{$('history').scrollTop=400});await settle();const during=await snap();
  release();await request;await same(during,'begin reading during poll');
  // A just-sent question remains on screen until its reply reaches disk.
  await p.evaluate(()=>{bubble('아직 처리 중인 질문',true);$('history').scrollTop=500});await settle();
  const waiting=await snap();
  await p.click('#earlier');await settle();
  await same(waiting,'load earlier while current reply is pending');
  assert.equal(await p.locator('#history .bubble').last().innerText(),'아직 처리 중인 질문');
  // Follow the actual line of a long reply when the keyboard or rotation
  // changes text wrapping. A fixed pixel offset into the bubble is not enough.
  active='A';stamp+=100;
  const target=a[a.length-11];
  target.content='위 단락의 설명을 확인하고, 다음 단계를 순서대로 살펴보겠습니다. '.repeat(60)+
    '여기부터 다시 읽기 '+'일정과 준비물을 하나씩 비교해 보세요. '.repeat(90);
  rev++;await poll();await settle();
  const mark=(move=false)=>p.evaluate(move=>{
   const box=$('history'),elem=[...box.children].find(x=>x.textContent.includes('여기부터 다시 읽기'));
   const range=document.createRange(),node=elem.firstChild,i=node.data.indexOf('여기부터 다시 읽기');
   range.setStart(node,i);range.setEnd(node,i+1);
   const y=()=>range.getBoundingClientRect().top-box.getBoundingClientRect().top;
   if(move)box.scrollTop+=y()-3;
   const j=$('jumpLatest'),r=j.getBoundingClientRect();
   return {y:Math.round(y()),height:box.clientHeight,visible:r.height>=28&&r.left>=0&&r.right<=innerWidth&&
    document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===j};
  },move);
  await mark(true);await settle();
  const issues=[];
  const checkLine=async(label,button=true)=>{
   await settle();
   const state=await mark();
   console.log(label,JSON.stringify(state));
   if(Math.abs(state.y-3)>29||state.height<70||button&&!state.visible)issues.push(label);
  };
  await checkLine('long reply');
  await p.setViewportSize({width:700,height:372});await checkLine('wide landscape');
  await p.setViewportSize({width:360,height:740});await checkLine('portrait after rotation');
  a[4].content+='개정된 도입부 '.repeat(20);rev++;await poll();
  await checkLine('revision above long reply');
  await p.evaluate(()=>{
   showCheckin({at:Date.now(),working:Date.now()-40000,enabled:true});
   $('bgmPanel').hidden=false;
  });
  await checkLine('music and PC task status');
  await p.evaluate(()=>{$('bgmPanel').hidden=true});
  for(let i=0;i<3;i++){
   await p.setViewportSize({width:770,height:354});await settle();
   await p.setViewportSize({width:360,height:740});await settle();
  }
  await checkLine('repeated rotation');
  await p.fill('#msg','보존할 입력');await p.setViewportSize({width:360,height:392});
  await checkLine('keyboard');await picture('keyboard');
  add();await poll();await checkLine('new reply while typing');
  await picture('new-during-typing');
  assert.match(await jump.textContent(),/2개/);
  await p.evaluate(()=>{document.activeElement.blur();$('portrait').hidden=false;$('portrait').classList.add('large')});
  await p.setViewportSize({width:360,height:740});await checkLine('expanded portrait');
  await p.evaluate(()=>{$('portrait').classList.remove('large');$('portrait').hidden=true});
  await checkLine('compact portrait');
  await p.setViewportSize({width:320,height:426});await p.focus('#msg');
  await checkLine('small keyboard');await picture('narrow-keyboard');
  if((await mark()).visible){
   await p.evaluate(()=>$('msg').setSelectionRange(1,3));
   await jump.tap();await settle();
   assert.equal(await p.inputValue('#msg'),'보존할 입력');
   assert((await snap()).left<=2);assert(!await jump.isVisible());
   assert(await p.evaluate(()=>document.activeElement===$('msg')&&$('msg').selectionStart===1&&$('msg').selectionEnd===3));
  }
  assert.deepEqual(issues,[]);
  await p.evaluate(()=>document.activeElement.blur());await p.setViewportSize({width:360,height:740});await settle();
  // Also cover the older Range-based caret API in a fresh scroll position.
  await p.evaluate(()=>Object.defineProperty(document,'caretPositionFromPoint',{value:undefined,configurable:true}));
  await mark(true);await settle();
  await p.setViewportSize({width:715,height:385});await checkLine('legacy caret');
  await p.setViewportSize({width:360,height:740});await checkLine('legacy caret return');
  assert.deepEqual(issues,[]);
  // Only explicit returns in the conversation picker resume an earlier line.
  // Nothing about a transcript should survive locking or enter browser storage.
  await p.fill('#msg','');await p.evaluate(()=>document.activeElement.blur());await settle();
  const choose=async id=>{
   await p.waitForFunction(()=>!polling&&!pending);
   await p.selectOption('#threads',id);
   await p.waitForFunction(id=>thread===id&&!pending,id);
   await settle();
  };
  const scrollToRow=async index=>{
   await p.evaluate(i=>{
    const box=$('history'),item=box.children[i];
    box.scrollTop+=item.getBoundingClientRect().top-box.getBoundingClientRect().top+6;
   },index);
   await settle();return snap();
  };
  b.push(...Array.from({length:62},(_,i)=>fixture(i+102)));rev++;
  await mark(true);await settle();
  await choose('B');assert((await snap()).left<=2);
  const other=await scrollToRow(5);
  // Recreate a response arriving before the resize callback gets to align.
  const duringResize=await p.evaluate(()=>{
   const box=$('history'),expected=readingAnchor.index;
   box.style.width='185px';
   const shifted=visibleMessage(box).index;
   bookmarkThread();
   const saved=threadMarks.get(thread)?.before;
   threadMarks.delete(thread);box.style.removeProperty('width');
   return {shifted,expected,saved};
  });
  assert.notEqual(duringResize.shifted,duringResize.expected);
  assert.equal(duringResize.saved,duringResize.expected);
  add();
  await p.setViewportSize({width:675,height:372});
  await choose('A');await picture('return-to-line');
  await checkLine('return to conversation after rotation');
  assert.deepEqual(issues,[]);
  assert.match(await jump.innerText(),/2개/);
  await p.setViewportSize({width:360,height:740});await settle();
  // The earlier page loaded above was restored, including the first message.
  assert(!await p.locator('#earlier').isVisible());
  assert.equal(await p.locator('.bubble').count(),a.length);
  const pageOne=await scrollToRow(5);
  assert.equal(pageOne.key,'6번');
  await choose('B');await same(other,'independent position in second conversation');
  // User and assistant in a single persisted turn can have the same timestamp.
  a[4].timestamp=a[5].timestamp;
  a.unshift(fixture(800),fixture(801));add();
  await choose('A');await same(pageOne,'return to older page after insertion');
  await picture('return-to-older');
  assert.equal(await p.locator('.bubble').count(),a.length-2);
  assert.match(await jump.innerText(),/4개/);
  assert(await p.locator('#earlier').isVisible());
  await p.click('#earlier');await settle();await same(pageOne,'prepend across a restored page');
  await choose('B');
  await p.click('#recent');await settle();
  assert.equal((await snap()).session,'A');assert((await snap()).left<=2);assert(!await jump.isVisible());
  // Automatic PC follow and explicit navigation to a job's result open the end.
  active='B';stamp+=100;rev++;await poll();
  assert.equal((await snap()).session,'B');assert((await snap()).left<=2);
  await scrollToRow(4);await choose('A');
  await p.evaluate(()=>changeSession('B'));await p.waitForFunction(()=>thread==='B'&&!pending);
  await settle();assert((await snap()).left<=2);
  await scrollToRow(5);await choose('A');
  b.splice(b.length-45,1);rev++;
  await choose('B');assert((await snap()).left<=2);assert(!await jump.isVisible());
  // A duplicate timestamp with the same role must not choose an arbitrary row.
  await scrollToRow(5);await choose('A');
  b.push({...b.at(-45)});rev++;
  await choose('B');assert((await snap()).left<=2);
  await scrollToRow(5);await choose('A');
  assert(await p.evaluate(()=>threadMarks.size>0&&[...threadMarks.values()].every(entry=>
   Object.values(entry).every(value=>typeof value==='number'))));
  assert(await p.evaluate(()=>{
   threadOptions([{id:'A',label:'연습 대화',updated:1700000000000}]);
   return !threadMarks.has('B');
  }));
  rev++;await poll();await choose('B');await scrollToRow(5);await choose('A');
  assert(await p.evaluate(()=>threadMarks.has('B')));
  assert(await p.evaluate(()=>[localStorage,sessionStorage].every(store=>
   Object.keys(store).every(key=>!/bookmark|threadmark|readinganchor/i.test(key)))));
  await p.click('#lock');await settle();
  assert(await p.evaluate(()=>readingAnchor===null&&unread===0&&historyStart===0&&threadMarks.size===0));
  assert(!await jump.isVisible());assert.equal(await p.locator('#history .bubble').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS picker return, independent positions, unread, deleted and ambiguous rows, jump, auto-follow, lock cleanup and no external requests');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
