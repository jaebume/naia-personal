'use strict';
const $=id=>document.getElementById(id);
let portrait,playId=0,avatarRevision=0;
try{portrait=window.NaiaPortrait?.create(api,()=>{avatarRevision++;notice('아바타를 변경했습니다.',2400)})}catch{}
function speechLine(text,mood){return window.NaiaPortrait?.line(text,mood)??{text,mood}}
let token='',seq=0,pairing=false,pending=false,desk=false,current='',version='',original='',ctx,source,record,timer,sessionTimer,initial=true;
const b64=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
// Only a UI preference goes into localStorage. Never persist a bearer token.
const pauseKey='naia.manualLock';
let resumeOnShow=true, idleAt=0, absoluteAt=0,warningTimer,releaseLogin,closingLogin;
let reconnectTimer,attempt=0,returnUntil=0,queuedReturn=false,lastResume=0;
function cancelRetry(){clearTimeout(reconnectTimer);reconnectTimer=null}
function scheduleRetry(){
 cancelRetry();
 if(paused()||document.hidden||pairing||token||!resumeOnShow)return;
 const delay=[1800,4000,9000][attempt++];
 if(!delay)return;
 $('hint').textContent='Tailscale 연결을 기다리고 있습니다. 잠시 후 자동으로 다시 시도합니다.';
 reconnectTimer=setTimeout(()=>{
  if(!paused()&&resumeOnShow&&!token&&!pairing&&!document.hidden&&!pending)run(()=>login(true));
 },delay);
}
function paused(){
 try{return localStorage.getItem(pauseKey)==='1'}catch{return true}
}
function manualLock(){
 try{localStorage.setItem(pauseKey,'1')}catch{}
 lock('자동 연결을 멈췄습니다. 다시 연결하려면 아래 버튼을 누르세요.');
}
addEventListener('storage',e=>{
 if(e.key===pauseKey&&e.newValue==='1')lock('다른 탭에서 잠갔습니다.');
});
function notice(msg='',ms=0){
 clearTimeout(timer);$('status').textContent=msg;$('status').hidden=!msg;
 if(ms)timer=setTimeout(()=>notice(),ms);
}
function on(id,fn){$(id).onclick=()=>run(fn)}
async function run(fn){
 if(pending)return;
 pending=true;notice();
 const buttons=Array.from(document.querySelectorAll('button:not(#lock):not(#silence):not(#permit):not(#decline):not(#rememberSite):not(#portraitZoom):not(#job button):not(#bgmOpen):not(#bgmToggle):not(#bgmRefresh)'));
 buttons.forEach(b=>b.disabled=true);
 try{await fn()}
 catch(e){notice(e.message||'다시 시도하세요.',6500)}
 finally{pending=false;buttons.forEach(b=>b.disabled=false);
  if(queuedReturn&&!document.hidden){queuedReturn=false;if(!token&&resumeOnShow&&!pairing)queueMicrotask(foreground)}
 }
}
function warnBeforeLock(){
 if(!token)return;
 $('expiryText').textContent='2분 이내에 잠깁니다. 작업실 편집을 저장하고 미전송 내용과 첨부를 확인하세요. 잠기면 모두 지워집니다.';
 $('extend').hidden=idleAt>=absoluteAt;
 $('expiryWarning').hidden=false;
}
on('extend',async()=>{
 if(!token||Date.now()>=idleAt||idleAt>=absoluteAt)return;
 await api('status');
 notice('연결 시간을 연장했습니다. 로그인 후 최대 4시간까지 사용할 수 있습니다.',4000);
});
function expiry(start=Date.now()){
 clearTimeout(sessionTimer);clearTimeout(warningTimer);$('expiryWarning').hidden=true;
 idleAt=Math.min(start+900000,absoluteAt);
 warningTimer=setTimeout(warnBeforeLock,Math.max(0,idleAt-Date.now()-120000));
 sessionTimer=setTimeout(()=>{if(token)lock('사용 시간이 지나 잠겼습니다.',true)},Math.max(0,idleAt-Date.now()));
}
async function api(path,payload={},type='application/json',requestId='',cancelSignal){
 const generation=seq,started=Date.now();
 const headers={'Content-Type':type,'X-Naia':'1'};
 if(path==='chat')headers['X-Naia-Request']=requestId;
 if(token)headers.Authorization='Bearer '+token;
 let res;
 const timeout=AbortSignal.timeout(['approvals','progress','interrupt','bgm-stop'].includes(path)?6500:['challenge','login','status','decide','avatar','avatars','bgm-prepare','bgm-library'].includes(path)?20000:135000);
 const signal=cancelSignal&&AbortSignal.any?AbortSignal.any([timeout,cancelSignal]):timeout;
 try{res=await fetch('/'+path,{method:'POST',headers,body:type==='application/json'?JSON.stringify(payload):payload,cache:'no-store',redirect:'error',credentials:path==='bgm-prepare'?'same-origin':'omit',signal})}
 catch(e){throw Object.assign(Error('Tailscale 연결과 PC의 나이아 모바일 창을 확인하세요.'),{connection:true})}
 if(seq!==generation)throw Error('잠금 상태입니다.');
 if(res.status===401){
  // Only reauthenticate a passive check following a return to the foreground.
  // Never replay a message, work request, attachment, or approval.
  const resume=['poll','approvals','progress'].includes(path)&&Date.now()<returnUntil&&
   !document.hidden&&!pending&&!record&&!paused()&&Date.now()-lastResume>10000;
  lock('연결이 만료되었거나 다른 탭에서 연결했습니다.',true);
  if(resume){lastResume=Date.now();queueMicrotask(foreground)}
  throw Error('다시 연결하세요.');
 }
 if(!res.ok){let msg=await res.json().catch(()=>({}));throw Object.assign(Error(msg.error||'연결할 수 없습니다.'),{connection:res.status>=500})}
 let data;
 try{data=['tts','portrait','bgm'].includes(path)?await res.arrayBuffer():await res.json()}
 catch{throw Object.assign(Error('응답을 끝까지 받지 못했습니다. 연결을 확인하세요.'),{connection:true})}
 if(seq!==generation)throw Error('잠금 상태입니다.');
 if(token&&!['poll','approvals','portrait','progress','bgm-stop'].includes(path)&&started+900000>idleAt)expiry(started);return data;
}
// Separate from run(): the chat request itself can be waiting for this vote.
let ballot=null,checking=false,voting=false,countdown;
function hideAction(){
 ballot=null;clearInterval(countdown);
 if($('decision').open)$('decision').close();
 $('actionBody').textContent='';
}
function showAction(data){
 if(!data.id||data.ms<1){hideAction();return}
 if(ballot?.id===data.id)return;
 hideAction();
 const a=JSON.parse(data.payload);
 if(!['AIChat 일반방 게시','Chrome 페이지 열기','AIChat 작업 수락','AIChat 답변 전송'].includes(a.Title))return;
 ballot={...data,until:performance.now()+Math.min(58000,data.ms)};
 $('actionTitle').textContent=a.Title;
 $('actionOrigin').textContent='나이아 · '+a.Source+' 요청';
 $('actionBody').textContent=a.Detail;
 $('rememberSite').hidden=!(a.Title==='Chrome 페이지 열기'&&a.Site);
 $('permit').disabled=$('rememberSite').disabled=true;$('decline').disabled=false;
 const ready=performance.now()+950;
 function tick(){
  if(!ballot)return;
  const left=Math.ceil((ballot.until-performance.now())/1000);
  if(left<=0){hideAction();return}
  $('actionTime').textContent=left+'초 후 자동 거절';
  $('permit').disabled=$('rememberSite').disabled=voting||performance.now()<ready;
 }
 $('decision').showModal();$('actionBody').scrollTop=0;
 countdown=setInterval(tick,200);tick();
}
async function watchActions(){
 if(!token||document.hidden||checking||voting||$('app').hidden)return;
 checking=true;const generation=seq,previous=ballot;
 try{
  const data=await api('approvals');
  if(token&&seq===generation&&!voting&&previous===ballot&&!document.hidden)showAction(data);
 }catch{if(generation===seq&&!voting)hideAction()}
 finally{checking=false}
}
async function chooseAction(event,choice){
 if(!event.isTrusted||!token||!ballot||voting||document.hidden||performance.now()>=ballot.until)return;
 const action=ballot,generation=seq;
 voting=true;$('permit').disabled=$('decline').disabled=$('rememberSite').disabled=true;
 try{
  const key=await keyDB();
  const msg=['naia-approval-v1',location.host,action.id,choice,action.payload].join(':');
  const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(msg));
  if(action!==ballot||generation!==seq||document.hidden||performance.now()>=action.until)return;
  await api('decide',{id:action.id,choice,signature:b64(sig)});
  if(seq===generation)notice(choice==='always'?'이 사이트의 Chrome 읽기를 계속 허용했습니다.':choice==='allow'?'한 번 승인했습니다. 실행 결과는 대화에서 확인하세요.':'요청을 거절했습니다.',3200);
 }catch(e){if(seq===generation)notice(e.message||'승인 결과를 확인해 주세요.',6500)}
 finally{if(ballot===action)hideAction();voting=false}
}
$('decision').oncancel=e=>{e.preventDefault();chooseAction(e,'deny')};
$('permit').onclick=e=>chooseAction(e,'allow');
$('rememberSite').onclick=e=>chooseAction(e,'always');
$('decline').onclick=e=>chooseAction(e,'deny');
setInterval(watchActions,2400);
document.addEventListener('visibilitychange',()=>{if(document.hidden)hideAction()});
function keyDB(value,slot='local'){
 return new Promise((resolve,reject)=>{
  const db=indexedDB.open('naia-key',1);
  db.onupgradeneeded=()=>db.result.createObjectStore('sign');
  db.onblocked=()=>reject(Error('다른 나이아 탭을 닫고 다시 시도하세요.'));
  db.onerror=()=>reject(Error('일반 브라우저에서 열어 주세요.'));
  db.onsuccess=()=>{
   const tx=db.result.transaction('sign',value?'readwrite':'readonly');
   const store=tx.objectStore('sign'),req=value?store.put(value,slot):store.get(slot);
   tx.oncomplete=()=>{db.result.close();resolve(req.result)};
   tx.onabort=()=>reject(Error('브라우저가 기기 키 저장을 차단했습니다.'));
  }
 });
}
function showPair(){
 $('login').hidden=$('help').hidden=false;
 pairing=true;$('pairbox').hidden=false;$('greeting').textContent='휴대폰 등록';
 $('hint').textContent='이 브라우저에 내보낼 수 없는 개인 키를 저장합니다. 코드는 5분간 유효합니다.';
 $('login').textContent='이 휴대폰 등록하기';
}
function promptLogin(title,message){
 $('greeting').textContent=title;$('hint').textContent=message;
 $('login').textContent='기기 키로 연결';$('login').hidden=false;
 $('help').hidden=true;
}
async function login(automatic=false){
 // Only one visible tab should start automatic authentication. Hold the
 // origin-local lock until logout, including across the asynchronous signature.
 if(!navigator.locks?.request)return loginHere(automatic);
 const generation=seq;
 // A 401 may trigger foreground() in the very next microtask. Wait until
 // this tab's former lease has actually left the browser lock manager.
 if(closingLogin){await closingLogin;closingLogin=null;if(generation!==seq||token)return}
 return new Promise((resolve,reject)=>{
  const lease=navigator.locks.request('naia-device-login',{ifAvailable:true},async held=>{
   if(generation!==seq||document.hidden){resolve();return}
   if(!held){
    if(automatic||!confirm('다른 탭이 나이아에 연결 중입니다. 이 탭으로 전환하면 기존 탭의 저장 전 내용이 사라질 수 있습니다. 계속할까요?')){
     resumeOnShow=false;
     promptLogin('다른 탭에서 연결 중','이미 열린 나이아 탭을 사용하거나 아래 버튼으로 전환하세요.');
     resolve();return;
    }
   }
   await loginHere(automatic);
   resolve();
   if(held&&token&&generation===seq)await new Promise(done=>{releaseLogin=()=>{closingLogin=lease;done()}});
  }).catch(reject);
 });
}
async function loginHere(automatic){
 cancelRetry();
 if(!automatic)attempt=0;
 const generation=seq;
 resumeOnShow=false;
 if(automatic&&paused()){
  promptLogin('잠금 상태','다시 연결하려면 아래 버튼을 누르세요.');return;
 }
 if(!pairing){
  $('login').hidden=$('help').hidden=true;
  $('greeting').textContent='내 PC에 연결 중…';$('hint').textContent='이 브라우저의 기기 키를 확인하고 있습니다.';
 }
 try{
 if(pairing){
  const code=$('code').value.replace(/\s/g,'');
  if(!/^\d{12}$/.test(code))throw Error('숫자 12자리를 입력하세요.');
  if(!(await api('challenge')).pair){
   pairing=false;$('code').value='';$('pairbox').hidden=true;
   throw Error('이미 등록된 기기가 있습니다. 등록한 브라우저에서 다시 연결하세요.');
  }
  const pair=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']);
  const pub=b64(await crypto.subtle.exportKey('spki',pair.publicKey));
  const kid=b64(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(pub)));
  // Keep the previous key intact on a bad code or lost HTTP response.
  const tag='pending';
  await keyDB({kid,key:pair.privateKey},tag);
  const stored=await keyDB(null,tag);
  const proof=new TextEncoder().encode('naia-mobile-storage-check:'+kid);
  const alg={name:'ECDSA',hash:'SHA-256'};
  if(stored?.kid!==kid || !(await crypto.subtle.verify(alg,pair.publicKey,await crypto.subtle.sign(alg,stored.key,proof),proof)))
   throw Error('이 브라우저에서 키를 저장하지 못했습니다. Chrome 일반 탭에서 시도하세요.');
  await api('pair',{code,public:pub});
  await keyDB(stored.key);
  pairing=false;$('code').value='';$('pairbox').hidden=true;
 }
 const c=await api('challenge');
 if(c.pair){showPair();return}
 const pendingKey=c.kid?await keyDB(null,'pending'):null;
 let key=await keyDB();
 if(pendingKey?.kid&&pendingKey.kid===c.kid&&pendingKey.key){
  key=pendingKey.key;
  await keyDB(key);
  await keyDB({done:true},'pending');
 }
 if(!key)throw Error('이 브라우저에 기기 키가 없습니다. 등록한 브라우저로 열거나 PC의 나이아 모바일에서 ‘브라우저 재등록’을 누른 후 여기서 다시 연결하세요.');
 const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(c.challenge));
 if(seq!==generation)return;
 const started=Date.now();
 const session=await api('login',{signature:b64(sig),challenge:c.challenge});
 if(seq!==generation)return;
 token=session.token;absoluteAt=started+14400000;expiry(started);
 const status=await api('status');
 if(seq!==generation)return;
 attempt=0;returnUntil=0;queuedReturn=false;
 if(!automatic){try{localStorage.removeItem(pauseKey)}catch{}}
 $('state').textContent=(status.model||'두뇌 확인 필요')+' · '+status.voice;
 $('start').hidden=true;$('app').hidden=$('lock').hidden=false;
 portrait?.select(status.portrait);
 watchActions();
 try{await syncChat('latest')}catch{if(token)$('syncState').textContent='기록 연결 실패 · 동기화를 누르세요.'}
 if(token&&generation===seq)await watchProgress(true);
 }catch(e){
  if(seq!==generation)return;
  if(pairing){$('code').value='';throw e}
  if(token)lock(e.message,true);
  else promptLogin('연결을 확인해 주세요',e.message||'다시 시도하세요.');
  if(e.connection&&!paused()){resumeOnShow=true;scheduleRetry()}
 }
}
function stop(){playId++;if(source){try{source.stop()}catch{}source=null}$('silence').hidden=true;portrait?.quiet();bgm.mix()}
function lock(message,resume=false){
 releaseLogin?.();releaseLogin=null;
 clearTimeout(warningTimer);$('expiryWarning').hidden=true;
 draftOwner=null;historyRetry=null;interrupted=null;
 bgm.reset();
 clearProgress();
 clearFile();
 cancelRetry();queuedReturn=false;returnUntil=0;
 hideAction();
 resumeOnShow=resume;
 if(token)api('logout').catch(()=>{});
 token='';seq++;stop();if(record)endMic(true);clearTimeout(sessionTimer);
 portrait?.reset();
 dropHistory();current=version=original='';$('body').value=$('msg').value=$('filename').value='';
 $('state').textContent='잠금';$('history').replaceChildren();$('report').textContent='';$('files').replaceChildren();$('title').textContent='';
 $('app').hidden=$('lock').hidden=$('editor').hidden=true;$('start').hidden=false;
 pairing=false;$('code').value='';$('pairbox').hidden=true;
 promptLogin('잠금 상태',message);tab(false);notice();
}
function audio(){
 if(!ctx)ctx=new (window.AudioContext||window.webkitAudioContext)();
 if(ctx.state==='suspended')ctx.resume().catch(()=>{});
 return ctx;
}
// Short built-ins share the TTS decoder. User files use a session-bound
// native audio stream, so a long recording never becomes a huge PCM buffer.
const bgm=(()=>{
 const open=$('bgmOpen'), panel=$('bgmPanel'), select=$('bgmTrack'), toggle=$('bgmToggle');
 const volume=$('bgmVolume'), state=$('bgmState'), initial=state.textContent, seek=$('bgmSeek');
 const pc=$('bgmPC'), list=$('bgmList'), refresh=$('bgmRefresh'), keep=$('bgmKeep');
 let current=null,listing=0,wake=null,wakeId=0;
 let decoding=Promise.resolve(),grants=Promise.resolve();
 // Only one native decode can run at a time. An obsolete queued choice
 // must not retain compressed bytes or replace a newer playback cookie.
 function scheduleGrant(fn){
  const task=grants.then(fn);
  grants=task.catch(()=>{});
  return task;
 }
 const active=e=>current===e&&!document.hidden&&!!token;
 const time=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
 function expand(show){panel.hidden=!show;open.setAttribute('aria-expanded',String(show))}
 async function load(){
  const n=++listing;
  refresh.disabled=true;list.textContent='PC 음악 확인 중…';
  try{
   const data=await api('bgm-library');
   if(n!==listing||!token||document.hidden)return;
   const value=select.value;
   const items=(data.tracks||[]).filter(t=>/^pc-[a-f0-9]{64}$/.test(t.id)&&typeof t.title==='string');
   pc.replaceChildren(...items.map(t=>new Option(t.title,t.id)));
   pc.disabled=pc.hidden=!items.length;
   if(!value.startsWith('pc-')||items.some(t=>t.id===value))select.value=value;
   else {halt('PC에서 곡이 변경됐습니다. 다시 선택하세요.');select.selectedIndex=0}
   list.textContent=(items.length?'PC 음악 '+items.length+'곡':'PC 음악 없음 · bgm-musics')+(data.truncated?' · 일부 목록':'');
  }catch(e){if(n===listing)list.textContent='PC 음악을 다시 불러오세요.'}
  finally{if(n===listing)refresh.disabled=false}
 }
 function mix(){
  const fraction=Number(volume.value)/100;
  $('bgmPercent').textContent=volume.value+'%';
  if(!current?.gain)return;
  const param=current.gain.gain, now=current.context.currentTime;
  param.cancelScheduledValues(now);
  if(record||!fraction)param.setValueAtTime(0,now);
  else param.setTargetAtTime(fraction*(source?0.2:1),now,source?0.018:0.07);
  if(current.started)state.textContent=record?'녹음 중에는 음악을 무음으로 전환합니다.':
    !fraction?'음량을 올리면 음악이 들립니다.':source?'답변을 읽는 동안 음악 소리를 낮춥니다.':
    '한 곡 반복 · 화면을 떠나면 멈춥니다.'+(keep.checked?'':' · 15분 미사용 시 잠금');
 }
 async function screen(){
  const n=++wakeId;
  if(wake){const old=wake;wake=null;await old.release().catch(()=>{})}
  if(n!==wakeId||!keep.checked||!current?.started||document.hidden)return;
  try{
   const held=await navigator.wakeLock.request('screen');
   if(n!==wakeId){await held.release();return}
   wake=held;
  }catch{if(n===wakeId)state.textContent='화면 유지가 지원되지 않습니다. 화면이 꺼지면 음악이 멈춥니다.'}
 }
 function halt(message=initial){
  const old=current;current=null;
  if(old){
   old.request.abort();delete old.encoded;clearInterval(old.clock);
   if(old.pcRequest){
    const generation=seq,track=old.pcRequest;
    scheduleGrant(()=>{if(seq===generation&&token)return api('bgm-stop',{track})});
   }
   if(old.media){
    old.media.onerror=old.media.onwaiting=old.media.onplaying=null;
    old.media.pause();old.media.removeAttribute('src');old.media.load();
   }
   if(old.buffer){try{old.node?.stop()}catch{}old.buffer=null}
   old.node?.disconnect();old.gain?.disconnect();
  }
  void screen();
  $('bgmSeekBox').hidden=true;
  toggle.textContent='재생';open.textContent='♫ 음악';delete open.dataset.playing;
  state.textContent=message;
 }
 function startAt(entry,pos){
  if(entry.node){entry.node.stop();entry.node.disconnect()}
  const a=entry.context,s=entry.node=a.createBufferSource();
  s.buffer=entry.buffer;s.loop=true;s.connect(entry.gain);
  entry.offset=a.currentTime-pos;s.start(0,pos);
 }
 function update(e){
  if(!active(e)||!e.started)return;
  const duration=e.buffer?.duration??e.media.duration;
  if(!Number.isFinite(duration)||duration<=0)return;
  const pos=e.buffer?(e.context.currentTime-e.offset)%duration:e.media.currentTime;
  if(!Number.isFinite(pos))return;
  $('bgmSeekBox').hidden=false;
  seek.max=String(Math.floor(duration));seek.value=String(Math.floor(pos));
  $('bgmAt').textContent=time(pos);$('bgmEnd').textContent=time(duration);
  // Only an explicit opt-in and advancing foreground playback count as
  // activity. The original absolute session limit still applies.
  if(keep.checked&&Date.now()-e.ping>240000&&pos!==e.lastPosition&&e.context.state==='running'&&!e.media?.paused){
   e.ping=Date.now();api('status').catch(()=>{if(active(e))halt('PC 연결을 확인하고 다시 재생하세요.')});
  }
  e.lastPosition=pos;
 }
 async function play(){
  halt();
  if(!token||document.hidden)return;
  const track=select.value;
  const entry={request:new AbortController(),ping:Date.now()};current=entry;
  toggle.textContent='정지';state.textContent='PC에서 선택한 곡을 불러오고 있어요.';
  try{
   const a=audio();entry.context=a;
   if(a.state!=='running')await a.resume();
   if(!active(entry))return;
   entry.gain=a.createGain();entry.gain.gain.value=0;entry.gain.connect(a.destination);
   if(track.startsWith('pc-')){
    const media=entry.media=new Audio();
    media.loop=true;media.preload='auto';
    entry.node=a.createMediaElementSource(media);entry.node.connect(entry.gain);
    const result=await scheduleGrant(()=>{
     if(!active(entry))return;
     entry.pcRequest=track;
     return api('bgm-prepare',{track});
    });
    if(!active(entry))return;
    if(!result.ok)throw Error('목록을 갱신해 주세요.');
    media.onerror=()=>{if(active(entry))halt('곡을 열 수 없습니다. 목록 갱신 후 재생해 주세요.')};
    media.onwaiting=()=>{if(active(entry))state.textContent='PC에서 음악을 불러오고 있어요.'};
    media.onplaying=()=>{if(active(entry))mix()};
    media.src='/bgm-stream/'+track;
    mix();await media.play();
   }else{
    entry.encoded=await api('bgm',{track},'application/json','',entry.request.signal);
    if(!active(entry))return;
    if(!entry.encoded.byteLength||entry.encoded.byteLength>5*1024*1024)throw Error('음악 파일을 확인하세요.');
    const task=decoding.then(()=>{
     if(!active(entry))return;
     const bytes=entry.encoded;delete entry.encoded;
     return a.decodeAudioData(bytes);
    });
    decoding=task.then(()=>{},()=>{});
    const buffer=await task;
    if(!active(entry))return;
    entry.buffer=buffer;
    startAt(entry,0);
   }
   if(!active(entry))return;
   if(a.state!=='running'){halt('기기에서 오디오 재생을 허용하고 다시 눌러 주세요.');return}
   entry.started=true;mix();void screen();update(entry);
   entry.clock=setInterval(()=>update(entry),500);
   open.textContent='♫ 재생 중';open.dataset.playing='true';
  }catch(e){
   if(current===entry)halt(e.name==='NotAllowedError'?'브라우저에서 소리를 허용하고 다시 눌러 주세요.':
    e instanceof DOMException?'음악을 재생할 수 없습니다.':e.message||'음악을 불러올 수 없습니다.');
  }
 }
 function reset(){
  listing++;keep.checked=false;halt();expand(false);refresh.disabled=false;
  pc.replaceChildren();pc.disabled=pc.hidden=true;list.textContent='PC 음악 목록';
 }
 open.onclick=()=>{expand(panel.hidden);if(!panel.hidden)void load()};
 refresh.onclick=()=>void load();
 toggle.onclick=()=>{if(current)halt();else void play()};
 select.onchange=()=>{if(current)void play();else state.textContent=initial};
 volume.oninput=mix;
 keep.onchange=()=>{mix();void screen()};
 seek.oninput=()=>{
  if(!current?.started)return;
  const pos=Number(seek.value);
  if(current.buffer)startAt(current,pos);else current.media.currentTime=pos;
  update(current);
 };
 document.addEventListener('visibilitychange',()=>{if(document.hidden)reset()});
 return {mix,reset};
})();
async function say(text,mood){
 if(!token||document.hidden||desk)return;
 const a=audio();stop();const id=playId;notice('음성을 준비하고 있어요.');
 portrait?.response(mood);
 const data=await api('tts',{text});
 const buffer=await a.decodeAudioData(data);
 if(!token||id!==playId||document.hidden||desk)return;
 if(a.state!=='running'){notice('답변 아래의 다시 듣기를 눌러 주세요.',5000);return}
 const s=a.createBufferSource();source=s;s.buffer=buffer;s.connect(a.destination);
 s.onended=()=>{if(source===s){source=null;$('silence').hidden=true;portrait?.quiet();bgm.mix()}};
 bgm.mix();
 const start=a.currentTime;s.start(start);notice();$('silence').hidden=false;
 portrait?.speak(a,buffer,start,mood);
}
function bubble(text,mine,scroll=true,emotion){
 if(initial){$('history').replaceChildren();initial=false}
 const line=mine?{text}:speechLine(text,emotion);
 text=line.text;
 const el=document.createElement('div');el.className='bubble'+(mine?' mine':'');el.textContent=text;
 if(!mine){const replay=document.createElement('button');replay.textContent='▷ 다시 듣기';replay.className='play';replay.onclick=()=>run(()=>say(text,line.mood));el.append(replay)}
 $('history').append(el);
 if(scroll)$('history').scrollTop=$('history').scrollHeight;
}
async function readChatFile(file,details={}) {
 if (!file.size || file.size > 12 * 1024 * 1024) throw Error("빈 파일이거나 12MB를 넘습니다.");
 const name = Array.from(file.name.replace(/[\\/\x00-\x1f\x7f-\x9f\u2028-\u202e\u2066-\u2069]/g, "_")).slice(-100).join("");
 if (/\.(pdf|docx|hwpx|pptx|xlsx)$/i.test(name)) {
  const {documentText}=await import('./documents.mjs');
  const body=await documentText(file,name.split('.').pop().toLowerCase(),details);
  return {name,body,image:""};
 }
 if (/\.(txt|md|csv|json|log|py|js|ts|html|css|yaml|yml)$/i.test(name)) {
  if (file.size > 64000) throw Error("텍스트 파일은 64KB까지 가능합니다.");
  let body;
  try { body = new TextDecoder("utf-8", {fatal:true}).decode(await file.arrayBuffer()); }
  catch { throw Error("UTF-8 텍스트 파일을 선택해 주세요."); }
  if (!body.trim() || body.includes("\0")) throw Error("텍스트 내용을 확인해 주세요.");
  return {name, body, image:""};
 }
 if (!/\.(png|jpe?g|webp)$/i.test(name)) throw Error("지원하지 않는 형식입니다. 사진은 JPG·PNG·WebP로, 문서는 PDF·DOCX·HWPX·PPTX·XLSX 또는 텍스트로 보내 주세요.");
 const sig = new Uint8Array(await file.slice(0,12).arrayBuffer());
 const webp=String.fromCharCode(...sig.slice(0,4),...sig.slice(8,12))==="RIFFWEBP";
 if (!(sig[0]===255 && sig[1]===216 && sig[2]===255) && sig.slice(0,8).join()!=="137,80,78,71,13,10,26,10" && !webp) throw Error("이미지 형식이 올바르지 않습니다.");
 const bitmap = await createImageBitmap(file).catch(()=>{throw Error("이미지를 열 수 없습니다. 다른 사진을 선택해 주세요.")});
 try {
  const canvas = document.createElement("canvas");
  for (const edge of [1600,1200,900,640]) {
   const scale = Math.min(1, edge / Math.max(bitmap.width,bitmap.height));
   canvas.width = Math.max(1, Math.round(bitmap.width*scale));
   canvas.height = Math.max(1, Math.round(bitmap.height*scale));
   const ctx = canvas.getContext("2d");
   if (!ctx) throw Error("이미지를 열 수 없습니다.");
   ctx.fillStyle = "white";
   ctx.fillRect(0,0,canvas.width,canvas.height);
   ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
   const image = canvas.toDataURL("image/jpeg",0.84);
   if (image.startsWith("data:image/jpeg;base64,") && image.length < 440000) return {name, image, body:""};
  }
  throw Error("더 작은 사진을 선택해 주세요.");
 } finally { bitmap.close(); }
}
// Two explicit new chats are different even before either one has a PC ID.
let selectedFile=null,draftOwner=null,historyRetry=null,selection=0;
function trackDraft(){
 if(desk||!token||(!$('msg').value&&!selectedFile))draftOwner=null;
 else if(draftOwner===null)draftOwner=thread;
}
$('msg').addEventListener('input',trackDraft);
const pickers={camera:'pickCamera',gallery:'pickPhoto',document:'pickFile'};
function fileMenu(open){
 $('attachMenu').hidden=!open;
 $('addFile').setAttribute('aria-expanded',String(open));
}
function clearFile(){
 selectedFile=null;fileMenu(false);
 trackDraft();
 for(const id of Object.values(pickers))$(id).value='';
 $('attachment').hidden=true;$('previewPhoto').removeAttribute('src');
 $('fileName').textContent=$('fileSize').textContent=$('previewText').textContent='';
}
function showFile(item,description){
 selectedFile=item;trackDraft();
 $('fileName').textContent=item.name;
 $('fileSize').textContent=description;
 $('previewPhoto').hidden=!item.image;
 if(item.image)$('previewPhoto').src=item.image;
 $('previewText').hidden=!item.body;$('previewText').textContent=item.body;
 $('attachment').hidden=false;
}
$('addFile').onclick=()=>{if(!pending&&!desk&&!record&&token)fileMenu($('attachMenu').hidden)};
$('cancelFile').onclick=()=>fileMenu(false);
$('dropFile').onclick=clearFile;
for(const [button,id] of Object.entries(pickers)){
 const input=$(id);
 let intent;
 $(button).onclick=()=>{
  if(pending||desk||record||!token)return;
  intent={generation:seq,thread,selection};
  fileMenu(false);input.click();
 };
 input.oncancel=()=>{intent=null};
 input.onchange=()=>{
  const target=intent;intent=null;
  const file=input.files[0];input.value='';
  if(!file||pending||desk||record||!token)return;
  const owner=token,here=thread,view=selection;
  if(target&&(target.generation!==seq||target.thread!==here||target.selection!==view)){
   notice('파일을 고르는 중 대화가 바뀌었습니다. 원래 대화에서 다시 첨부하세요.',5400);return;
  }
  clearFile();
  run(async()=>{
   notice('첨부 준비 중…');
   const details={},item=await readChatFile(file,details);
   if(token!==owner||desk)return;
   if(thread!==here||selection!==view){notice('대화가 바뀌어 첨부를 중단했습니다.',4600);return}
   const size=Math.ceil(file.size/1024).toLocaleString('ko-KR');
   showFile(item,size+' KB · '+(details.scope?'Codex에 '+details.scope:(item.image?'사진':'본문 텍스트')+'를 Codex에 전송'));notice();
  });
 };
}
// Only the opaque ID of the last acknowledged job is retained locally.
let job=null,jobAt=0,jobPoll=0,jobSerial=0,jobSmall=false,ownJob='',ownThread='',ownSelection=0,jobBeat=0;
// One conversation-bound draft in memory only. Never silently resubmit.
let jobDraft=null,interrupted=null;
function forgetDraft(){jobDraft=null;$('jobRestore').hidden=true}
// Preserve only the unacknowledged request in memory. Never replay from a
// timer. A retry of the same input must first look up its original ID.
function sameInput(d){
 return !!d&&!desk&&d.thread===thread&&d.selection===selection&&
  d.text===$('msg').value.trim()&&d.file===selectedFile;
}
function recoverInterrupted(next){
 const d=interrupted;
 if(!d||next.id!==d.id)return false;
 interrupted=null;
 const own=d.thread===thread&&d.selection===selection;
 if(sameInput(d)){$('msg').value='';clearFile()}
 if(next.state!=='done')jobDraft=d;
 showProgress(next,own);
 return true;
}
$('jobRestore').onclick=()=>{
 if(!jobDraft||jobDraft.id!==job?.id||activeJob()||!token||pending||record)return;
 if(desk||jobDraft.thread!==thread){notice('요청을 보낸 대화에서 복원하세요.',4000);return}
 if($('msg').value||selectedFile){notice('현재 입력한 내용과 첨부를 먼저 저장하거나 비워 주세요.',4500);return}
 $('msg').value=jobDraft.text;trackDraft();
 if(jobDraft.file)showFile(jobDraft.file,jobDraft.description);
 forgetDraft();notice('입력 내용을 복원했습니다. 다시 보내기 전에 결과를 확인하세요.',5000);
};
const activeJob=()=>job&&['running','saving','stopping','expiring'].includes(job.state);
function clearProgress(){
 forgetDraft();
 jobSerial++;jobPoll=0;job=null;ownJob='';jobSmall=false;
 $('job').hidden=true;$('jobDetails').open=false;
 for(const id of ['jobState','jobTime','jobStep','jobLog','jobAnswer'])$(id).textContent='';
}
function elapsed(n){
 return Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
}
function jobClock(){
 if(!job||$('job').hidden)return;
 const extra=activeJob()?Math.max(0,Math.floor((performance.now()-jobAt)/1000)):0;
 $('jobTime').textContent=elapsed(job.seconds+extra)+' 경과';
 if(activeJob()&&extra>10)$('jobStep').textContent='연결 확인 중 · 마지막 상태 '+job.step;
}
function layoutJob(){
 $('jobPanel').hidden=jobSmall;
 $('jobToggle').textContent=!activeJob()?'닫기':jobSmall?'자세히':'백그라운드';
 $('jobToggle').setAttribute('aria-expanded',String(!jobSmall));
}
$('jobToggle').onclick=()=>{
 if(!activeJob()){clearProgress();return}
 jobSmall=!jobSmall;layoutJob();
 if(jobSmall)notice('PC에서 계속 실행합니다. 다시 연결하면 결과를 확인할 수 있어요.',3600);
};
$('jobOpen').onclick=()=>{
 if(!job||!job.session||pending||record)return;
 if(desk){
  if($('msg').value.trim()&&!confirm('작업실에 입력한 요청을 지우고 결과 대화를 열까요?'))return;
  tab(false);
 }
 changeSession(job.session);
};
$('jobCancel').onclick=async()=>{
 if(!job||job.state!=='running'||!confirm('이 작업을 중단할까요? 이미 전송된 글이나 실행한 동작은 되돌릴 수 없습니다.'))return;
 const id=job.id,serial=++jobSerial;
 $('jobCancel').disabled=true;
 try{
  const result=await api('interrupt',{id});
  if(serial===jobSerial&&job?.id===id)showProgress(result);
 }catch(e){if(serial===jobSerial)notice(e.message,4200)}
 finally{$('jobCancel').disabled=false}
};
function showProgress(next,own=false){
 const fresh=job?.id!==next.id;
 if(fresh){
  jobSmall=false;$('jobDetails').open=false;
  ownJob=own?next.id:'';ownThread=own?thread:next.session;ownSelection=selection;jobBeat=Math.floor(next.seconds/30);
 }
 job=next;jobAt=performance.now();
 const active=activeJob();
 if(jobDraft&&(jobDraft.id!==job.id||job.state==='done'))forgetDraft();
 $('jobRestore').hidden=active||!jobDraft;
 if(!active&&!own&&fresh&&next.state!=='unsaved'){
  try{if(localStorage.getItem('naia.lastJob')===next.id){clearProgress();return}}catch{}
 }
 $('job').hidden=false;
 const title=({running:'작업 중',stopping:'중단 중',expiring:'시간 초과',saving:'저장 중',cancelled:'중단됨',timeout:'시간 초과',failed:'작업 실패',done:'답변 완료',unsaved:'저장 확인 필요'})[job.state];
 if($('jobState').textContent!==title)$('jobState').textContent=title;
 $('jobStep').textContent=job.step+(active&&job.quiet>=30?' · '+elapsed(job.quiet)+' 동안 새 활동 없음':'');
 $('jobLog').textContent=job.log.join('\n');
 $('jobAnswer').textContent=job.text||'';
 $('jobOpen').hidden=job.state!=='done';
 $('jobCancel').hidden=job.state!=='running';
 if(!active)jobSmall=false;
 layoutJob();jobClock();
 if(active){
  if(fresh)portrait?.wait();
  if(Math.floor(job.seconds/30)>jobBeat){
   jobBeat=Math.floor(job.seconds/30);
   if(!document.hidden&&!record&&!pending&&!ballot)notice(elapsed(job.seconds)+' 경과 · '+$('jobStep').textContent,3800);
  }
  return;
 }
 if(document.hidden||record)return;
 try{localStorage.setItem('naia.lastJob',job.id)}catch{}
 if(job.state==='unsaved')$('jobDetails').open=true;
 portrait?.quiet();
 notice(job.step,4500);
 const generation=seq,id=job.id;
 if(job.state!=='done'){
  if(ownJob===id&&!desk&&thread===job.session)renderHistory(true);
  return;
 }
 // A recovered task may refresh the current thread, never navigate to another.
 if(thread!==ownThread||(ownJob!==id&&thread!==job.session))return;
 // Only this view's first accepted request can name the provisional chat.
 // An explicit reset while it ran creates another, distinct blank view.
 const first=!thread&&!!job.session&&ownJob===id&&ownThread==='';
 if((first&&ownSelection!==selection)||(desk&&!first))return;
 if(!first&&thread!==job.session&&(selectedFile||$('msg').value)){
  notice('기존 입력은 유지했습니다. 상세에서 결과 대화를 열어 주세요.',4600);return;
 }
 const line=speechLine(job.text,job.emotion);
 const speak=!desk&&ownJob===id&&$('aloud').checked&&!source;
 synced=false;
 if(!desk)portrait?.response(line.mood);
 historyRetry={generation,id,target:job.session,from:thread,line,speak,busy:false,first,selection};
 void retryHistory();
}
// This is only a history read. Never submit a second chat to recover a reply.
async function retryHistory(){
 const h=historyRetry;
 if(!h||h.busy||!token||h.generation!==seq||document.hidden||desk||record)return;
 if(thread!==h.from||h.selection!==selection){historyRetry=null;return}
 if(!h.first&&h.target!==thread&&(selectedFile||$('msg').value)){
  historyRetry=null;
  $('syncState').textContent='기존 입력은 유지했습니다. 상세에서 결과 대화를 열거나 현재 대화를 동기화하세요.';
  return;
 }
 h.busy=true;
 try{
  const ok=await syncChat(h.target,false,false,h.first?h:null);
  if(historyRetry!==h||h.generation!==seq||!ok||thread!==h.target)return;
  historyRetry=null;
  if(h.speak&&job?.id===h.id&&!record&&!pending&&!desk&&!source&&!document.hidden){
   try{await say(h.line.text,h.line.mood)}catch{if(seq===h.generation)notice('답변 아래의 다시 듣기를 눌러 주세요.',4500)}
  }
 }catch{
  if(historyRetry===h)$('syncState').textContent='답변 저장 완료 · 대화 기록 연결을 다시 시도합니다.';
 }finally{h.busy=false}
}
async function watchProgress(force=false,claim=''){
 if(!token||document.hidden||jobPoll||record||(!force&&(pending||!activeJob())))return;
 const serial=++jobSerial,previous=job?.id;
 jobPoll=serial;
 try{
  const next=await api('progress');
  if(jobSerial!==serial||previous!==job?.id||document.hidden||record||(!force&&pending))return;
  if(next.id){
   if(recoverInterrupted(next))return;
   if(job?.id!==next.id||activeJob())showProgress(next,next.id===claim);
  }else if(activeJob()){
   clearProgress();portrait?.quiet();notice('PC의 작업 정보를 찾지 못했어요. 대화 기록을 확인하세요.',5000);
  }
 }catch{if(serial===jobSerial&&activeJob())$('jobStep').textContent='연결 대기 · 자동으로 다시 확인합니다.'}
 finally{if(jobPoll===serial)jobPoll=0}
}
setInterval(jobClock,1000);
setInterval(()=>watchProgress(),2200);
async function send(manual=false){
 const item=desk?null:selectedFile;
 if(item&&!manual)throw Error('첨부를 확인한 뒤 보내기를 눌러 주세요.');
 const draft=$('msg').value.trim();
 const text=draft||(item?'첨부 내용을 설명해 주세요.':'');
 const display=item?text+'\n[첨부: '+item.name+']':text;
 if(!text)throw Error('메시지를 입력하세요.');
 if(desk){await assist('draft',text);return}
 if($('threads').value!==thread||(draftOwner!==null&&draftOwner!==thread))throw Error('입력한 대화와 선택된 대화가 다릅니다. 원래 대화를 확인하세요.');
 if(activeJob())throw Error('현재 작업이 끝난 뒤 보내거나 먼저 중단해 주세요.');
 if($('aloud').checked)audio();stop();
 if(!synced)throw Error('먼저 동기화를 눌러 대화를 확인하세요.');
 const retry=sameInput(interrupted)?interrupted:null;
 if(retry){
  if(!manual)throw Error('이전 요청의 처리 여부를 확인한 후 보내기를 눌러 주세요.');
  const next=await api('progress');
  if(interrupted!==retry||!sameInput(retry))return;
  if(recoverInterrupted(next))return;
  if(!confirm('이전 요청의 처리 결과를 확인하지 못했습니다. 작업이 중복될 수 있습니다. 같은 요청 번호로 다시 시도할까요?'))return;
 }
 const prior=rows,here=thread,requestId=retry?.id||crypto.randomUUID();
 const backup={id:requestId,text:draft,thread:here,selection,file:item,description:$('fileSize').textContent};
 epoch++;$('threads').disabled=true;$('msg').readOnly=true;
 fileMenu(false);bubble(display,true);$('msg').value='';trackDraft();notice('나이아가 답변을 준비하고 있어요.');
 portrait?.wait();
 let out;
 try{
  out=await api('chat',{text,session:thread,rev:rev||'new',...(item?{attachment:item}:{})},'application/json',requestId);
  interrupted=null;
  clearFile();
  if(out.id){
   if(out.id===requestId)jobDraft=backup;
   jobSerial++;notice();showProgress(out,true);return;
  }
 }catch(e){
  portrait?.quiet();
  if(token){
   if(!$('msg').value)$('msg').value=draft;trackDraft();
   renderHistory(true);synced=false;
   try{await syncChat(here)}catch{ $('syncState').textContent='연결 확인 필요 · 동기화를 누르세요.' }
   if(token)await watchProgress(true,requestId);
   if(token&&job?.id===requestId){
    interrupted=null;
    if(job.state!=='done'){jobDraft=backup;$('jobRestore').hidden=activeJob()}
    clearFile();if($('msg').value===draft)$('msg').value='';trackDraft();
    if(activeJob()){ownJob=requestId;ownThread=here;ownSelection=selection;notice('PC에서 요청을 접수한 것을 확인했습니다.',3200)}
    return;
   }
   if(token&&e.connection)interrupted=backup;
  }
  throw e;
 }finally{$('threads').disabled=false;$('msg').readOnly=false}
 const line=speechLine(out.text,out.emotion);
 portrait?.response(line.mood);
 thread=out.session;rev='';synced=false;rows=prior.concat([{role:'user',content:display},{role:'assistant',content:line.text,emotion:line.mood}]);renderHistory(true);
 try{await syncChat(thread)}
 catch{ $('syncState').textContent='PC 저장 완료 · 기록을 다시 동기화하세요.' }
 notice();if(token&&$('aloud').checked)await say(line.text,line.mood);
}
let thread='',rev='',catalog='',rows=[],synced=false,epoch=0,shown=50,polling=false;
const pageId=crypto.randomUUID();
let followPC=true,seenPC=0,spoken=0,latestPC,readingCheckin=false;
function mobileBusy(){
 return Boolean(record||desk||source||readingCheckin||activeJob()||selectedFile||$('msg').value.trim());
}
function syncPresence(){
 return {client:pageId,audio:$('aloud').checked&&ctx?.state==='running',busy:mobileBusy(),follow:followPC,since:seenPC};
}
function showCheckin(pc){
 latestPC=pc;
 $('pcJob').hidden=!pc?.working;
 $('pcJob').textContent=pc?.working?'PC에서 요청한 작업 진행 중 · '+Math.max(0,Math.floor((pc.at-pc.working)/1000))+'초 경과':'';
 $('checkinBar').hidden=!pc?.enabled;
 if(!pc?.enabled)return;
 const ready=syncPresence().audio;
 $('checkinAudio').hidden=!!ready;
 const later=pc.next>pc.at?new Date(pc.next).toLocaleTimeString('ko-KR',{hour:'2-digit',minute:'2-digit'}):'';
 $('checkinState').textContent='먼저 말하기 · '+(pc.busy||mobileBusy()?'대화 후 대기':!ready?'음성을 켜면 여기서 들어요':thread&&pc.session!==thread?'다른 대화를 보는 중':later?later+' 이후':'대기 중');
}
async function unlockCheckin(){
 if(!token||desk||document.hidden)return;
 const a=audio();
 if(a.state==='suspended')await a.resume();
 showCheckin(latestPC);watchPC();
}
$('checkinAudio').onclick=()=>{$('aloud').checked=true;unlockCheckin().catch(()=>notice('다시 듣기를 눌러 음성을 시작하세요.',3500))};
$('aloud').addEventListener('change',()=>{if($('aloud').checked)unlockCheckin().catch(()=>{});else{stop();showCheckin(latestPC);watchPC()}});
document.addEventListener('pointerup',()=>{if(token&&!desk&&$('aloud').checked&&ctx?.state!=='running')unlockCheckin().catch(()=>{})},{passive:true});
async function readCheckin(m,now){
 if(!m?.proactive||!now||m.playOn!==pageId||m.timestamp<=spoken||now<m.timestamp||now-m.timestamp>25000)return;
 spoken=m.timestamp;
 if(!token||document.hidden||pending||mobileBusy()||!syncPresence().audio||!latestPC?.enabled)return;
 readingCheckin=true;
 try{await say(m.content,m.emotion)}catch{notice('먼저 온 메시지는 다시 듣기로 들을 수 있어요.',4500)}
 finally{readingCheckin=false}
}
function dropHistory(){
 followPC=true;seenPC=0;showCheckin(null);
 epoch++;thread='';rev='';catalog='';rows=[];synced=false;shown=50;
 $('threads').replaceChildren(new Option('새 대화',''));$('recent').hidden=$('earlier').hidden=true;
 $('syncState').textContent='';$('history').replaceChildren();
}
function renderHistory(bottom){
 const box=$('history'),pos=box.scrollTop;box.replaceChildren();initial=false;
 $('earlier').hidden=rows.length<=shown;
 if(!rows.length){
  const empty=document.createElement('div');empty.className='welcome';
  empty.textContent='새 대화입니다. 첫 답변이 끝나면 PC에도 저장됩니다.';box.append(empty);
 }
 for(const m of rows.slice(-shown))bubble(m.content,m.role==='user',false,m.emotion);
 box.scrollTop=bottom?box.scrollHeight:pos;
}
function threadOptions(list){
 const el=$('threads'),opts=[new Option('＋ 새 대화','')];
 for(const item of list){
  const when=new Date(item.updated).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false});
  opts.push(new Option(when+'  '+(item.label||'제목 없음'),item.id));
 }
 el.replaceChildren(...opts);el.value=thread;
 $('recent').hidden=!list.length||list[0].id===thread;
}
async function syncChat(id=thread,quiet=false,discard=false,first=null){
 const expected=++epoch, current=thread, old=rev, avatarBefore=avatarRevision;
 if(!quiet)$('syncState').textContent='PC 기록을 확인 중…';
 const sync=syncPresence();
 if(!quiet&&id!=='latest')sync.follow=false;
 const result=await api(quiet?'poll':'history',{session:id,rev:id===thread?rev:'',catalog:quiet?catalog:'',sync});
 if(!token||expected!==epoch||(quiet&&(pending||record||desk||document.hidden)))return;
 if(quiet&&result.session!==thread&&mobileBusy())return;
 if(first&&(historyRetry!==first||first.selection!==selection||thread!==''||
    first.target!==result.session||result.missing))return;
 if(!first&&!discard&&result.session!==thread&&($('msg').value||selectedFile))return;
 showCheckin(result.pc);
 if(result.pc&&!mobileBusy())seenPC=Math.max(seenPC,result.pc.at);
 if(avatarBefore===avatarRevision)portrait?.select(result.portrait);
 const view=$('history'),bottom=view.scrollHeight-view.scrollTop-view.clientHeight<70;
 const changed=current!==result.session||old!==(result.rev||'');
 thread=result.session;rev=result.rev||'';synced=!result.missing;
 if(first&&draftOwner==='')draftOwner=thread;
 if(result.missing||result.rows||!thread){
  if(thread!==current)shown=50;
  rows=result.rows||[];
  if(changed||!quiet||result.missing)renderHistory(!quiet||bottom);
 }
 if(result.sessions){
  if(changed||!quiet||catalog!==result.catalog||$('threads').options.length!==result.sessions.length+1||
       ($('threads').options[1]?.value||'')!==(result.sessions[0]?.id||''))threadOptions(result.sessions);
  catalog=result.catalog||'';
 }
 $('threads').value=thread;
 if($('threads').value!==thread){
  synced=false;catalog='';
  throw Error('대화 목록을 새로고침해 주세요.');
 }
 $('syncState').textContent=result.missing?'기록이 삭제되거나 변경됐습니다. 대화를 다시 선택하세요.':thread?
   'PC와 동기화됨 · 메시지 '+rows.length+'개':'새 대화 · PC에 함께 저장';
 if(quiet&&changed&&!result.missing){
  notice('PC에서 추가한 대화를 불러왔습니다.',2600);
  if(result.rows)await readCheckin(rows.at(-1),result.pc?.at);
 }
 return synced;
}
async function watchPC(){
 if(!token||desk||document.hidden||polling||document.activeElement===$('threads'))return;
 if(historyRetry&&!pending&&!record)return retryHistory();
 if(!synced)return;
 if(pending||record||activeJob()){
  polling=true;
  try{const state=await api('poll',{session:thread,presenceOnly:true,sync:{...syncPresence(),busy:true}});if(token)showCheckin(state.pc)}catch{}finally{polling=false}
  return;
 }
 polling=true;
 try{await syncChat(thread,true)}catch{if(token)$('syncState').textContent='PC 재연결 대기 중'}finally{polling=false}
}
function changeSession(id){
 if(pending||record){$('threads').value=thread;return}
 if(($('msg').value.trim()||selectedFile)&&!confirm('입력 중인 메시지와 첨부를 지우고 대화를 전환할까요?')){$('threads').value=thread;return}
  run(async()=>{stop();$('threads').disabled=true;$('msg').readOnly=true;
    const previous=followPC;
    try{
     followPC=id==='latest';
     if(await syncChat(id,false,true)){selection++;historyRetry=null;interrupted=null;$('msg').value='';clearFile()}
     else followPC=previous;
    }catch(e){followPC=previous;throw e}
    finally{$('threads').value=thread;$('threads').disabled=false;$('msg').readOnly=false}
 });
}
$('threads').onchange=()=>changeSession($('threads').value);
$('recent').onclick=()=>changeSession('latest');
on('sync',()=>historyRetry?retryHistory():syncChat(thread));
on('earlier',()=>{const box=$('history'),prev=box.scrollHeight,before=box.scrollTop;shown+=50;renderHistory(false);box.scrollTop=before+box.scrollHeight-prev});
setInterval(watchPC,8000);
function foreground(){
 if(document.hidden){cancelRetry();return}
 if(pending){queuedReturn=true;return}
 if(token&&Date.now()>=idleAt)lock('사용 시간이 지나 잠겼습니다.',true);
 if(!token&&resumeOnShow&&!pairing)run(()=>login(true));
 else if(token){returnUntil=Date.now()+15000;watchActions();watchProgress(true);watchPC()}
}
document.addEventListener('visibilitychange',foreground);
addEventListener('pageshow',e=>{if(e.persisted)foreground()});
let micEpoch=0;
function discardMic(){
 micEpoch++;
 if(record)endMic(true).catch(()=>{});
}
function micActive(ticket){
 return !!token&&ticket.generation===seq&&ticket.epoch===micEpoch&&!document.hidden&&ticket.mode===desk&&
  ticket.thread===thread&&ticket.selection===selection;
}
async function mic(){
 if(record)return endMic(false);
 const ticket={generation:seq,epoch:++micEpoch,mode:desk,thread,selection};
 if(!micActive(ticket))return;
 stop();const a=audio();
 if(!navigator.mediaDevices?.getUserMedia)throw Error('HTTPS 주소를 Chrome 또는 Safari에서 여세요.');
 let stream;
 try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,channelCount:1}})}
 catch{throw Error('이 사이트의 마이크 권한을 확인하세요.')}
 if(!micActive(ticket)){stream.getTracks().forEach(t=>t.stop());return}
 let input,node;
 try{
  input=a.createMediaStreamSource(stream);node=a.createScriptProcessor(4096,1,1);
  input.connect(node);node.connect(a.destination);
 }catch(e){stream.getTracks().forEach(t=>t.stop());input?.disconnect();throw e}
 const rec={stream,input,node,ticket,samples:[],rate:a.sampleRate,start:Date.now(),left:a.sampleRate*45};record=rec;bgm.mix();
 const finish=()=>{
  if(record!==rec)return;
  if(pending||!micActive(ticket)){discardMic();return}
  void run(()=>endMic(false));
 };
 node.onaudioprocess=e=>{
  if(record!==rec)return;
  if(!micActive(ticket)){discardMic();return}
  const block=e.inputBuffer.getChannelData(0).slice(0,rec.left);
  rec.samples.push(block);rec.left-=block.length;
  if(!rec.left)finish();
 };
 rec.limit=setTimeout(finish,45000);
 rec.interval=setInterval(()=>{
  const n=Math.floor((Date.now()-rec.start)/1000);
  $('mic').textContent='■ 종료 '+n+'초';if(n>=45)finish();
 },250);
 $('mic').classList.add('recording');$('mic').textContent='■ 녹음 종료';
 $('msg').readOnly=true;notice('듣고 있어요. 최대 45초');
}
async function endMic(discard){
 const r=record;if(!r)return;record=null;clearInterval(r.interval);clearTimeout(r.limit);
 r.stream.getTracks().forEach(t=>t.stop());r.node.onaudioprocess=null;r.node.disconnect();r.input.disconnect();bgm.mix();
 $('mic').classList.remove('recording');$('mic').textContent='●  말하기';$('msg').readOnly=false;
 if(discard)return;
 if(!r.samples.length)throw Error('조금 더 길게 말씀해 주세요.');
 notice('Whisper가 듣고 있어요.');
 const n=r.samples.reduce((a,b)=>a+b.length,0),frames=Math.min(800000,Math.ceil(n*16000/r.rate));
 const offline=new OfflineAudioContext(1,frames,16000);
 const buf=offline.createBuffer(1,n,r.rate);let offset=0;
 for(const arr of r.samples){buf.copyToChannel(arr,0,offset);offset+=arr.length}
 const src=offline.createBufferSource();src.buffer=buf;src.connect(offline.destination);src.start();
 const mono=(await offline.startRendering()).getChannelData(0);
 if(!micActive(r.ticket))return;
 const pcm=Int16Array.from(mono,x=>Math.round(Math.min(1,Math.max(-1,x))*32767));
 const res=await api('stt',pcm.buffer,'audio/pcm');
 if(!micActive(r.ticket))return;
 const draft=$('msg').value.trim();
 $('msg').value=(draft+' '+res.text).trim();trackDraft();notice();
 if(!desk&&$('auto').checked){
  if(draft||selectedFile){notice('작성 중인 내용이나 첨부가 있어 자동 전송하지 않았습니다. 확인 후 보내세요.',5600);return}
  await send();
 }
}
function tab(work){
 if(desk!==work)discardMic();
 clearFile();$('addFile').hidden=work;
 desk=work;$('talkTab').setAttribute('aria-pressed',String(!work));$('workTab').setAttribute('aria-pressed',String(work));
 $('talk').hidden=work;$('desk').hidden=!work;
 portrait?.resume();
 $('msg').value='';trackDraft();$('msg').placeholder=work?'파일을 열고 작성 또는 수정 요청을 입력하세요.':'나이아에게 메시지 보내기';
 $('send').textContent=work?'초안 만들기':'보내기 ↑';
 $('notice').textContent=work?'요약·초안 요청 시 편집 중인 파일과 요청을 Codex에 보냅니다. 비밀키 등은 제외하세요.':'대화는 PC에 저장됩니다. 최근 대화와 질문, 첨부 내용은 Codex에 보냅니다.';
}
async function refresh(){
 const f=$('files'),a=await api('files');f.replaceChildren(new Option('새 파일',''));
 for(const n of a.names.sort())f.add(new Option(n,n));
 f.value=a.names.includes(current)?current:'';
}
// Textarea values use LF. Compare in that representation, but preserve the
// original line endings in saved files, including untouched mixed endings.
function editorOriginal(){return original.replace(/\r\n?/g,'\n')}
function fileBody(value){
 if(value===editorOriginal())return original;
 const endings=original.match(/\r\n?|\n/g);
 if(!endings)return value;
 let i=0;
 return value.replace(/\n/g,()=>endings[i++]??endings[0]);
}
function dirty(){$('dirty').textContent=editorOriginal()!==$('body').value?'저장 전':version==='new'?'새 파일':'저장됨'}
async function openFile(){
 const name=$('filename').value.trim();
 const before=$('body').value;
 if(!name)throw Error('파일 이름과 확장자를 입력하세요.');
 if(current&&editorOriginal()!==$('body').value&&!confirm('저장하지 않은 편집을 버리고 파일을 열까요?'))return;
 const doc=await api('open',{name});
 if(name!==$('filename').value.trim()||before!==$('body').value)
  throw Error('열기를 기다리는 동안 파일 이름이나 편집 내용이 바뀌어 현재 내용을 유지했습니다.');
 current=name;version=doc.version;original=doc.body;
 $('title').textContent=name;$('body').value=original;$('report').textContent='';$('editor').hidden=false;dirty();
}
async function assist(mode,text){
 if(!current||current!==$('filename').value.trim())throw Error('먼저 열기 또는 만들기를 누르세요.');
 const body=$('body').value,prompt=$('msg').value,name=current;
 if(mode==='summary'&&!body)throw Error('요약할 내용이 없습니다.');
 if(body&&!confirm(current+'의 편집 내용과 요청을 Codex에 보내시겠습니까?'))return;
 $('body').readOnly=true;notice('파일을 검토하고 있어요.');
 try{
 const result=await api(mode,{name:current,body,text});
 if(name!==$('filename').value.trim()||name!==current||body!==$('body').value){
  $('report').textContent='작업 대상이 바뀌어 원본을 유지했습니다. '+name+' 결과\n'+result.text;
  notice('결과를 보고서에서 확인하세요.',4200);return;
 }
 // Server-side version backups do not contain unsaved editor changes.
 if(mode==='draft'&&body&&body!==editorOriginal()&&body!==result.text&&
    !confirm('저장하지 않은 편집 내용을 새 초안으로 바꿀까요? 취소하면 현재 편집을 유지하고 아래에 초안을 표시합니다.')){
  $('report').textContent='적용하지 않은 초안 · '+name+'\n'+result.text;
  notice('편집 내용을 유지했습니다. 아래에서 초안을 확인하세요.',4200);return;
 }
 if(mode==='summary'){$('report').textContent=result.text;notice('요약이 준비됐습니다.',2200)}
 else{$('body').value=result.text;$('report').textContent='미리보기입니다. 내용을 확인한 후 저장하세요.';if($('msg').value===prompt)$('msg').value='';dirty();notice('초안이 준비됐습니다.',2200)}
 }finally{$('body').readOnly=false}
}
async function save(){
 if(current!==$('filename').value.trim()||!current)throw Error('저장할 파일을 먼저 여세요.');
 // Saving is initiated by a deliberate tap. The server checks the revision and backs up edits.
 const body=fileBody($('body').value);const out=await api('save',{name:current,version,body});
 original=body;version=out.version;dirty();$('report').textContent='PC에 저장했습니다.';notice('저장 완료',2000);await refresh();
}
on('login',login);on('mic',mic);on('send',()=>send(true));on('refresh',refresh);on('open',openFile);on('save',save);
on('summary',()=>assist('summary',$('msg').value.trim()||'이 파일을 요약해 주세요.'));
$('reset').onclick=()=>changeSession('');
on('talkTab',async()=>{
 if(!desk)return;
 if($('msg').value.trim()&&!confirm('작업실에 입력한 요청을 지우고 대화로 이동할까요?'))return;
 tab(false);
 if(historyRetry)await retryHistory();
 else await syncChat(thread);
});
on('workTab',async()=>{
 if(!desk&&($('msg').value.trim()||selectedFile)&&!confirm('작성 중인 메시지와 첨부를 지우고 작업실로 이동할까요?'))return;
 stop();if(!desk)tab(true);await refresh();
});
$('files').onchange=()=>{$('filename').value=$('files').value};
$('body').oninput=dirty;$('lock').onclick=manualLock;
$('silence').onclick=stop;
document.addEventListener('click',e=>{if(record&&e.target.closest('button')&&!['mic','lock'].includes(e.target.closest('button').id)){e.stopPropagation();notice('녹음을 먼저 종료하세요.',2000)}},true);
document.addEventListener('visibilitychange',()=>{if(document.hidden){discardMic();stop()}});
addEventListener('pagehide',()=>{if(token||pending)lock('다시 연결하세요.',true)});
addEventListener('online',()=>{if(!pairing&&!paused()){attempt=0;resumeOnShow=true;foreground()}});
foreground();

