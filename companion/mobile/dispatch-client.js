// The room, chat and PC-workshop composers have independent lifetimes.
export function dispatchPanel(api, label, roster) {
 const $=id=>document.getElementById('dispatch'+id);
 const panel=$('Panel'),button=$('Open'),list=$('List'),task=$('Task'),mode=$('Mode'),who=$('Who'),submit=$('Send');
 if(!panel||!button)return {open(){},reset(){}};
 const titles={sending:'전달 중',queued:'대기 중',running:'진행 중',stopping:'중단 요청',stopped:'중단됨',done:'완료',failed:'실패',unknown:'확인 필요'};
 const live=r=>['sending','queued','running','stopping'].includes(r.state);
 const drafts=new Map(),cards=new Map();
 let timer,current=null,seq=0,mutating=false,version=0,owner='',readSeq=0;
 const toast=text=>{$('Note').textContent=text};
 function choose(next){
  if(owner)remember();
  owner=next;who.value=next;
  task.value=drafts.get(owner)?.text||'';
  mode.value=drafts.get(owner)?.mode||'workspace';
  info();
 }
 function remember(){
  if(!owner)return;
  const old=drafts.get(owner);
  const id=old?.text===task.value&&old?.mode===mode.value?old.id:null;
  drafts.set(owner,{text:task.value,mode:mode.value,id});
 }
 function info(){
  const n=current?.counts?.[owner]||{running:0,queued:0},choice=current?.models?.[owner]?.split(':').slice(1).join(':');
  const allow=current?.access;
  for(const opt of mode.options)opt.disabled=opt.value==='project'?allow!=='project':opt.value==='workspace'&&!['workspace','project'].includes(allow);
  if(allow&&mode.selectedOptions[0]?.disabled)mode.value='ask';
  $('State').textContent=!current?'PC 연결 확인 중…':!current.ready?'PC 나이아를 열어 주세요. 연결되면 다시 맡길 수 있어요.':!owner?'크게 보기에서 집을 켜고 아바타를 초대해 주세요.':'아바타당 동시 3건 · 자리가 나면 대기 순서대로 시작해요.';
  $('Capacity').textContent=owner?[choice||'PC 설정 모델','실행 '+n.running+'/3','대기 '+n.queued+'건'].join(' · '):'';
  $('Hint').textContent=mode.value==='project'?'PC 소스를 직접 수정해요. 담당 파일을 나눠 주세요.':mode.value==='ask'?'도구 없이 답변해요.':'PC의 작업공간과 도구를 사용해요.';
  submit.disabled=mutating||!current?.ready||!owner||!task.value.trim();
  submit.textContent=mutating?'처리 중':n.running>=3?'대기 등록':'맡기기';
  who.disabled=mode.disabled=task.readOnly=mutating;
 }
 function itemCard(key){
  const card=document.createElement('article'),title=document.createElement('strong'),meta=document.createElement('small'),status=document.createElement('span');
  const row=document.createElement('div'),details=document.createElement('details'),summary=document.createElement('summary');
  const out=document.createElement('p'),stop=document.createElement('button'),phase=document.createElement('small');
  row.className='row';stop.type='button';stop.onclick=()=>mutate('house-stop',{id:key});
  row.append(status,stop);details.append(summary,out);card.append(row,title,meta,phase,details);
  return {card,title,meta,status,details,summary,out,stop,phase};
 }
 function render(data){
  current=data;
  const items=(data.items||[]).slice().reverse();
  const ids=new Set(items.map(j=>j.order.id));
  for(const [key,c] of cards){
   if(!ids.has(key)){c.card.remove();cards.delete(key)}
  }
  let prev=null;
  for(const j of items){
   const {order:q,report:r}=j;
   let c=cards.get(q.id);
   if(!c){c=itemCard(q.id);cards.set(q.id,c)}
   if((prev?prev.nextElementSibling:list.firstElementChild)!==c.card)list.insertBefore(c.card,prev?prev.nextElementSibling:list.firstElementChild);
   prev=c.card;
   const state=j.stop&&live(r)?'stopping':r.state;
   c.card.dataset.state=state;
   c.status.textContent=label(q.who)+' · '+(titles[state]||'조회 중');
   c.title.textContent=q.task;
   const ms=Math.max(0,(r.end||Date.now())-(r.start||j.created));
   const elapsed=Math.floor(ms/60000)+':'+String(Math.floor(ms/1000)%60).padStart(2,'0');
   c.meta.textContent=[{workspace:'기본 작업공간',project:'나이아 소스',ask:'질문'}[q.mode],r.model,live(r)||r.end?elapsed:''].filter(Boolean).join(' · ');
   c.phase.textContent=r.phase||'';
   c.stop.hidden=!live(r)||state==='stopping';c.stop.disabled=mutating;
   c.stop.textContent=state==='queued'||state==='sending'?'대기 취소':'중단';
   c.details.hidden=!r.answer;
   c.summary.textContent=live(r)?'답변 미리 보기':r.partial?'결과 일부 · 전체는 PC 내역에서':'결과 보기';
   if(c.out.textContent!==(r.answer||''))c.out.textContent=r.answer||'';
  }
  $('Empty').hidden=items.length!==0;
  info();
 }
 function schedule(){
  clearTimeout(timer);
  if(panel.open&&!document.hidden)timer=setTimeout(sync,current?.items?.some(x=>live(x.report))?2400:5200);
 }
 async function sync(){
  if(mutating||!panel.open)return;
  const job=++readSeq;
  try{
   const cache=new Map((current?.items||[]).filter(x=>x.revision).map(x=>[x.revision,x]));
   const data=await api('house-jobs',cache.size?{known:[...cache.keys()]}:{});
   if(job===readSeq&&panel.open){
    data.items=(data.items||[]).map(x=>typeof x==='string'?cache.get(x):x);
    if(data.items.some(x=>!x))throw Error('작업 목록을 다시 확인 중입니다.');
    render(data);
   }
  }catch(e){
   if(job===readSeq&&panel.open){current=null;info();$('State').textContent=e.message}
  }finally{if(job===readSeq)schedule()}
 }
 async function mutate(path,body){
  if(mutating)return;
  const token=seq;
  ++readSeq;mutating=true;clearTimeout(timer);toast('');info();
  try{
   const data=await api(path,body);
   if(token!==seq)return;
   if(path==='house-assign'){
    if(drafts.get(body.who)?.id===body.id){
     drafts.delete(body.who);
     if(owner===body.who)task.value='';
    }
    toast('접수했어요. 아래에서 진행 상황을 확인하세요.');
   }else toast('중단을 요청했어요.');
   render(data);
  }catch(e){
   if(token===seq)toast(e.message+(e.connection?' 내역을 먼저 확인하세요.':''));
  }finally{
   if(token===seq){mutating=false;if(current)render(current);else info();schedule()}
  }
 }
 async function open(id,reload=false){
  if(panel.open&&!reload||mutating&&reload)return;
  ++readSeq;clearTimeout(timer);
  const v=++version;
  if(!panel.open)panel.showModal();
  current=null;toast('');info();
  try{
   const people=await roster();
   if(!panel.open||v!==version)return;
   const chosen=[id,owner,...people].find(p=>people.includes(p));
   who.replaceChildren(...people.map(p=>new Option(label(p),p)));
   choose(chosen||'');
  }catch(e){if(v===version){choose('');who.replaceChildren();toast(e.message)}}
  if(v===version)await sync();
 }
 submit.onclick=()=>{
  if(submit.disabled)return;
  remember();
  const draft=drafts.get(owner);
  // Reuse the same request identifier after an ambiguous transport failure.
  draft.id??=crypto.randomUUID().replaceAll('-','');
  mutate('house-assign',{id:draft.id,who:owner,task:draft.text.trim(),mode:draft.mode});
 };
 button.hidden=false;button.onclick=()=>open();
 $('Close').onclick=()=>panel.close();
 $('Sync').onclick=()=>{if(!owner)open(undefined,true);else sync()};
 who.onchange=()=>{choose(who.value);toast('')};
 mode.onchange=task.oninput=()=>{remember();info()};
 panel.onclose=()=>{if(panel.open)return;remember();++version;++readSeq;clearTimeout(timer)};
 document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden&&panel.open)sync()});
 function reset(){
  ++seq;++readSeq;++version;clearTimeout(timer);
  if(panel.open)panel.close();
  owner='';mutating=false;current=null;task.value='';who.replaceChildren();toast('');list.replaceChildren();cards.clear();drafts.clear();info();
 }
 window.addEventListener('naia-team-lock',reset);
 return {open,reset};
}
