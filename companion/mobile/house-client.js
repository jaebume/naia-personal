import { dispatchPanel } from './dispatch-client.js';
// Only the lead owns a WebGL context. Companions are small renders, mounted
// only in the full view and fetched through the authenticated channel.
const starter=[
 ['rug',50,93,118],['lamp',17.5,32],['lamp',82.5,32],['pine',9,73,90],
 ['jar',86,72,85],['desk',13,90],['tea',82,88],['cushion',76,95],
 ['cat',94,79,85],['peony',24,74,79],['treats',68,77,80]
].map(([kind,x,y,scale=100])=>({kind,x,y,scale}));
const fallback={items:starter,light:'day',followClock:true};
let drawing;
function pictures(){
 if(!drawing){
  const bytes=Uint8Array.from(atob(HOUSE_ART),s=>s.charCodeAt(0));
  const source=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  drawing=new Response(source).json().catch(e=>{drawing=null;throw e});
 }
 return drawing;
}
function read(k,def){try{return JSON.parse(localStorage.getItem(k)??'null')??def}catch{return def}}
function save(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch{}}
const enabledKey='naia.mobile.home.show',rosterKey='naia.mobile.home.guests';
// Measure only the idle clip, once per speaker. Fitting each animation frame
// would turn a blink or a moving prop into a change of scale.
const frames=new WeakMap();
function idleBounds(video){
 if(frames.has(video))return frames.get(video);
 const w=video.videoWidth,h=video.videoHeight;
 const sample=document.createElement('canvas'),scale=Math.min(1,320/Math.max(w,h));
 const sw=sample.width=Math.max(1,Math.round(w*scale)),sh=sample.height=Math.max(1,Math.round(h*scale));
 let bounds={x:w/2,y:h/2,w,h};
 try{
  const ctx=sample.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(video,0,0,sw,sh);
  const rgba=ctx.getImageData(0,0,sw,sh).data;
  let l=sw,t=sh,r=-1,b=-1;
  for(let i=3;i<rgba.length;i+=4){
   if(rgba[i]<4)continue;
   const x=(i>>2)%sw,y=Math.floor((i>>2)/sw);
   l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
  }
  if(b-t>sh*.1&&r>l)bounds={x:(l+r+1)*w/(2*sw),y:(t+b+1)*h/(2*sh),w:(r-l+1)*w/sw,h:(b-t+1)*h/sh};
 }catch{} // A frame with no readable alpha can still use its full dimensions.
 frames.set(video,bounds);
 return bounds;
}
export function house(api,catalog,resize,idle){
 const $=id=>document.getElementById(id),stage=$('portrait'),mode=$('houseMode'),invite=$('houseGuests');
 const scene=$('homeScene'),decor=$('homeDecor'),friends=$('homeFriends'),picker=$('homePicker');
 const hint=$('houseHint'),choices=$('homeChoices'),canvas=$('portraitView');
 const actions=$('studioActions');
 const spaceKey='naia.mobile.home.space.v1',spaces=$('homeScenes');
 let preference=read(spaceKey,'pc'),snapshot=null,artwork=null;
 if(!['pc','office','hanok'].includes(preference))preference='pc';
 function displayRoom(){
  if(!snapshot||!artwork)return;
  const active=snapshot.space||'hanok',second=snapshot.other;
  const localView=second&&second.space===preference?second:snapshot;
  for(const btn of spaces.querySelectorAll('button[data-scene]')){
   const id=btn.dataset.scene;
   btn.disabled=id!=='pc'&&id!==active&&id!==second?.space;
   btn.setAttribute('aria-pressed',String(id===(preference===active||preference===second?.space?preference:'pc')));
  }
  roomView(localView,artwork);
 }
 spaces.onclick=e=>{
  const id=e.target.closest('button[data-scene]')?.dataset.scene;
  if(!['pc','office','hanok'].includes(id))return;
  preference=id;save(spaceKey,id);displayRoom();
 };
 let endPreview;
 function clearPreview(){
  if(endPreview)endPreview();
  endPreview=undefined;
 }
 const all=a=>Array.isArray(a)?[...new Set(a)].filter(x=>typeof x==='string'&&Object.hasOwn(catalog,x)):[];
 const label=id=>catalog[id].label.replace(/ 3D$/,'')+(catalog[id].mesh?' 3D':'');
 let enabled=read(enabledKey,false)===true,main='',run=0,timer,flash,controller,layout='',people='',local=read(rosterKey,null),limit=4;
 let guests=[],ids=[],selection=[],defaultRoster=[],follow=false,showing=false;
 const team=dispatchPanel(api,label,async()=>{
  const data=await api('house');
  const lead=stage.dataset.active||data.members[0];
  const others=all(local===null?data.members:local).filter(id=>id!==lead&&data.ids.includes(id));
  return all([lead,...others]).filter(id=>data.ids.includes(id)).slice(0,data.limit);
 });
 let frame=null;
 const observer=new ResizeObserver(place);
 const urls=new Map();
 function note(s){
  clearTimeout(flash);hint.hidden=!s;hint.textContent=s;
  if(s)flash=setTimeout(()=>hint.hidden=true,3500);
 }
 function drop(){
  for(const url of urls.values())URL.revokeObjectURL(url);
  urls.clear();friends.replaceChildren();people='';
 }
 function stop(){
  snapshot=artwork=null;
  clearPreview();
  actions.replaceChildren();actions.hidden=true;
  ++run;controller?.abort();clearTimeout(timer);note('');
  if(picker.open)picker.close();
  drop();decor.replaceChildren();layout='';showing=false;
  stage.classList.remove('in-house');scene.hidden=true;
  observer.disconnect();clearSeat();
  delete stage.dataset.seats;resize();
 }
 function roomView(room,art){
  const hour=new Date().getHours();
  const light=room.followClock?(hour<6||hour>=20?'night':hour>=17?'dusk':'day'):room.light;
  const tag=JSON.stringify([room.space,light,room.items]);if(tag===layout)return;
  clearPreview();
  const buttons=[];
  const backgrounds=room.space==='office'?art.office:art.backgrounds;
  scene.dataset.space=room.space||'hanok';
  const img=document.createElement('img');img.className='homeSky';img.alt='';img.src=backgrounds[light]||backgrounds.day;
  const nodes=[img];
  for(const p of room.items.slice(0,28).sort((a,b)=>a.y-b.y)){
   if(!Object.hasOwn(art.furniture,p.kind))continue;
   const [label,width,height,url,other]=art.furniture[p.kind],piece=document.createElement('img');
   const base=p.unlit&&other?other:url;
   piece.alt='';piece.src=base;piece.className='homeItem';
   if(other||p.kind==='armchair'){
    const button=document.createElement('button');button.type='button';
    button.textContent=label;
    button.onclick=()=>{
     if(follow!==(local===null)||selection.join('|')!==guests.join('|')){
      $('homeCount').textContent='초대 변경을 먼저 적용해 주세요';
      return;
     }
     clearPreview();picker.close();
     if(other)piece.src=p.unlit?url:other;
     const anim=p.kind==='armchair'&&!matchMedia('(prefers-reduced-motion: reduce)').matches?
      piece.animate([{scale:'1'},{scale:'1.06 .94'},{scale:'1'}],{duration:600}):null;
     note(label+' · 동작 미리보기');
     const t=setTimeout(clearPreview,2100);
     endPreview=()=>{clearTimeout(t);anim?.cancel();piece.src=base};
    };
    buttons.push(button);
   }
   piece.style.width=(width*p.scale/100)+'%';piece.style.aspectRatio='320 / '+height;
   piece.style.left=p.x+'%';piece.style.top=p.y+'%';piece.dataset.kind=p.kind;
   if(p.unlit)piece.classList.add('unlit');
   nodes.push(piece);
  }
  actions.hidden=!buttons.length;
  actions.replaceChildren();
  if(buttons.length){
   const title=document.createElement('p');title.textContent='소품 동작 미리보기 · PC 배치는 유지됩니다';
   actions.append(title,...buttons);
  }
  scene.dataset.light=light;decor.replaceChildren(...nodes);layout=tag;
 }
 function clearSeat(){
  frame=null;
  for(const key of ['width','height','left','bottom'])canvas.style.removeProperty(key);
 }
 function place(){
  if(!showing)return;
  const nodes=[...friends.children],count=nodes.length+1;
  stage.dataset.seats=String(count);
  if(count===1){
   clearSeat();canvas.style.width='85%';canvas.style.left='50%';resize();return;
  }
  const w=stage.clientWidth,h=stage.clientHeight;
  if(!w||!h)return;
  const video=idle();
  frame=video?.readyState>=2?idleBounds(video):null;
  // Reserve room for the full-body camera on a 3D speaker. The other
  // seats use the trimmed artwork, including swords, sleeves and tails.
  nodes.splice(count===2?0:1,0,canvas);
  const seats=nodes.map(node=>{
   const lead=node===canvas,id=lead?main:node.dataset.avatar;
   const img=node.firstElementChild;
   const aspect=lead?(frame?frame.w/frame.h:.74):img.naturalWidth/img.naturalHeight;
   // The rose trail extends below the feet. The polearm extends above the hair.
   const extra=id==='RoseArc' ? .075 : id==='ScarletReaper' ? .035 : 0;
   const foot=(id==='RoseArc' ? .05 : 0)+(lead ? (frame ? .012 : .018) : .005);
   const height=(1+extra)*(lead ? (frame ? 1.025 : 1.04) : 1);
   return {node,foot,height,width:height*aspect};
  });
  const total=seats.reduce((sum,s)=>sum+s.width,0);
  const top=Math.min(stage.querySelector('.identity').offsetHeight,h*.55);
  const floor=h*.07,pad=Math.min(5,w*.012);
  const unit=Math.min((h-top-floor)/Math.max(...seats.map(s=>s.height-s.foot)),(w-2*pad)/total);
  const gap=(w-total*unit)/(count+1);
  let x=gap;
  for(const s of seats){
   const width=s.width*unit;
   Object.assign(s.node.style,{left:(x+width/2)+'px',width:width+'px',
    height:s.height*unit+'px',bottom:(floor-s.foot*unit)+'px'});
   x+=width+gap;
  }
  resize();
 }
 async function populate(next,ticket){
  const tag=[main,...next].join('|');
  if(tag===people)return;
  const keep=new Set(next);
  for(const [id,url] of urls)if(!keep.has(id)){URL.revokeObjectURL(url);urls.delete(id)}
  const nodes=[];
  for(const id of next){
   if(ticket!==run)return;
   const button=document.createElement('button'),image=document.createElement('img');
   button.type='button';button.className='homeGuest';button.setAttribute('aria-label',label(id));image.alt='';
   try{
    if(!urls.has(id)){
     const data=await api('house-portrait',{name:id,version:'still'},undefined,'',controller.signal);
     if(ticket!==run)return;
     if(!data?.byteLength||data.byteLength>1048576)throw Error('size');
     urls.set(id,URL.createObjectURL(new Blob([data],{type:'image/webp'})));
    }
    image.src=urls.get(id);await image.decode();
    if(ticket!==run)return;
   }catch{
    if(ticket!==run)return;
    if(urls.has(id)){URL.revokeObjectURL(urls.get(id));urls.delete(id)}
    continue;
   }
   button.dataset.avatar=id;button.append(image);
   button.onclick=()=>{
    note(label(id));
    team.open(id);
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches)
     image.animate([{translate:'0 0'},{translate:'0 -6px',rotate:'-4deg'},{translate:'0 0'}],{duration:510});
   };
   nodes.push(button);
  }
  if(ticket!==run)return;
  friends.replaceChildren(...nodes);place();
  people=nodes.length===next.length?tag:'';
  if(!people)note('일부 손님을 불러오지 못했어요. 잠시 후 다시 시도해요.');
 }
 async function refresh(manual=false){
  if(!showing)return;
  const ticket=++run;controller?.abort();clearTimeout(timer);
  controller=new AbortController();
  try{
   const [data,art]=await Promise.all([api('house',{},undefined,'',controller.signal),pictures()]);
   if(ticket!==run||!showing)return;
   ids=all(data.ids).filter(id=>id!==main);
   limit=Number.isInteger(data.limit)?Math.max(1,Math.min(4,data.limit)):4;
   defaultRoster=all(data.members).filter(x=>ids.includes(x)).slice(0,limit-1);
   guests=local===null?defaultRoster:all(local).filter(x=>ids.includes(x)).slice(0,limit-1);
   snapshot=data.room||fallback;artwork=art;
   displayRoom();
   invite.disabled=false;
   if(manual&&picker.open){selection=[...defaultRoster];follow=true;list()}
   await populate(guests,ticket);
  }catch{
   if(ticket===run)note('PC의 집을 불러오지 못했어요. 잠시 후 다시 시도해요.');
  }finally{
   if(ticket===run&&showing){
    $('homeSync').disabled=false;
    timer=setTimeout(()=>{if(!picker.open)refresh()},60000);
   }
  }
 }
 function sync(){
  const id=stage.dataset.active,large=stage.classList.contains('large');
  const active=large&&!document.hidden&&!stage.hidden&&!$('app').hidden&&!$('talk').hidden&&!!id;
  mode.hidden=!large;mode.textContent=enabled?'집 끄기':'집 보기';
  mode.setAttribute('aria-pressed',String(enabled));invite.hidden=!large||!enabled;
  if(showing&&(!active||id!==main||!enabled))stop();
  if(active&&enabled&&!showing){
   main=id;showing=true;stage.classList.add('in-house');scene.hidden=false;
   invite.disabled=true;observer.observe(stage);place();refresh();
  }
 }
 function list(){
  choices.replaceChildren();
  for(const id of ids){
   const item=document.createElement('label'),box=document.createElement('input');
   box.type='checkbox';box.value=id;box.checked=selection.includes(id);
   item.append(box,document.createTextNode(label(id)));choices.append(item);
  }
  count();
 }
 function count(){
  $('homeCount').textContent=(follow?'PC와 함께':'이 휴대폰')+' · '+(selection.length+1)+' / '+limit+'명';
  for(const box of choices.querySelectorAll('input'))box.disabled=!box.checked&&selection.length>=limit-1;
 }
 choices.onchange=()=>{
  selection=[...choices.querySelectorAll('input:checked')].map(el=>el.value).slice(0,limit-1);
  follow=false;count();
 };
 mode.onclick=()=>{enabled=!enabled;save(enabledKey,enabled);sync()};
 invite.onclick=()=>{
  if(!showing||picker.open)return;
  follow=local===null;selection=[...guests];list();picker.showModal();
 };
 $('homeSync').onclick=()=>{$('homeSync').disabled=true;refresh(true)};
 $('homeCancel').onclick=()=>picker.close();
 $('homeApply').onclick=()=>{local=follow?null:selection;save(rosterKey,local);picker.close()};
 picker.onclose=()=>{choices.replaceChildren();if(showing)refresh()};
 return {sync,place,get frame(){return frame},reset(){stop();mode.hidden=true;invite.hidden=true;main='';guests=[];ids=[];selection=[];defaultRoster=[]}};
}
