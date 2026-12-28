import { PortraitFace, portraitRig } from '@naia-avatar/portrait-face.ts';
import { motionAt } from '@naia-avatar/nva-procedural-motion.ts';
import { makeBust } from '@naia-avatar/gnm-bust.ts';
import { avatarPicker } from './avatar-picker.js';
import { house } from './house-client.js';

const catalog=PORTRAITS;
const labels={neutral:'기본',happy:'기쁨',sad:'슬픔',angry:'화남',think:'생각 중',surprised:'놀람'};
export function line(text,mood){
 const tag=text.match(/^\s*\[(HAPPY|SAD|ANGRY|THINK|NEUTRAL|SURPRISED)\]\s*(?=\S)/);
 if(tag){text=text.slice(tag[0].length);mood=tag[1].toLowerCase()}
 if(!Object.hasOwn(labels,mood)){
  mood=/^(?:와[!,. ]|세상에|깜짝|어머|헉)/.test(text)?'surprised':
   /^(?:축하|안녕|반가|기뻐|좋아요|고마워|감사)/.test(text)?'happy':
   /^(?:미안|죄송|안타깝|속상|아쉽)/.test(text)?'sad':'neutral';
 }
 return {text,mood};
}
export function create(api,onChange=()=>{}){
 const $=id=>document.getElementById(id);
 const stage=$('portrait'),canvas=$('portraitView'),c=canvas.getContext('2d',{alpha:true});
 let view=null,gen=0,frame=0,last=0,large=false,stream=null,mood='neutral',thinking=false,resetTimer;
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const home=house(api,catalog,resize,()=>view?.bust?null:view?.videos.idle);
 function state(){
  $('portraitState').textContent=thinking?'생각 중':stream?'말하는 중':mood!=='neutral'?labels[mood]:'대화 대기 중';
  stage.classList.toggle('speaking',!!stream);
 }
 function emotion(next){
  clearTimeout(resetTimer);mood=Object.hasOwn(labels,next)?next:'neutral';state();
 }
 function quiet(){
  stream=null;thinking=false;emotion('neutral');choose();
 }
 function response(m){
  thinking=false;emotion(m);resetTimer=setTimeout(()=>{if(!stream&&!thinking)emotion('neutral')},3200)
 }
 function wait(){
  thinking=true;emotion('think');
 }
 function speak(a,buffer,start,m){
  thinking=false;stream={a,rate:buffer.sampleRate,samples:buffer.getChannelData(0),start};emotion(m);choose()
 }
 function level(){
  if(!stream||stream.a.state!=='running')return 0;
  const {a,rate,samples,start}=stream;
  const i=Math.floor((a.currentTime-start)*rate),end=Math.min(i+Math.ceil(rate*0.02),samples.length);
  if(i<0||end<=i)return 0;
  let sum=0;for(let j=i;j<end;j++)sum+=samples[j]*samples[j];
  return Math.min(1,Math.max(0,(Math.sqrt(sum/(end-i))-0.006)*6));
 }
 function choose(){
  if(!view)return;
  if(view.face)view.face.speaking=!!stream;
  if(view.face||!view.loaded)return;
  const key=stream?'talk':'idle';
  if(!view.videos[key]){if(stream&&!view.talkPending)load(view,'talk');return}
  for(const [k,v] of Object.entries(view.videos)){
   if(k===key&&visible()){if(v.paused)v.play().catch(()=>{})}else v.pause();
  }
 }
 function visible(){return !document.hidden&&!$('talk').hidden&&!stage.hidden&&!$('app').hidden}
 function release(v){
  v.pause();URL.revokeObjectURL(v.src);v.removeAttribute('src');v.load()
 }
 function clear(){
  ++gen;cancelAnimationFrame(frame);frame=0;
  view?.bust?.dispose();delete canvas.dataset.gnm;
  if(view)for(const v of Object.values(view.videos))release(v);
  view=null;stage.hidden=true;c.clearRect(0,0,canvas.width,canvas.height);
  home.reset();
  stage.removeAttribute('data-active');state()
 }
 const resetPicker=avatarPicker(api,catalog,id=>{select(id);onChange()});
 function reset(){
  resetPicker();
  clear();large=false;stage.classList.remove('large');quiet();
  $('portraitHint').hidden=true;$('portraitZoom').textContent='크게 보기';$('portraitZoom').setAttribute('aria-expanded','false')
 }
 async function load(item,mode){
  if(mode==='talk')item.talkPending=true;
  let video;
  try{
   const data=await api('portrait',{name:item.id,version:mode});
   if(item.gen!==gen)return;
   const v=document.createElement('video');video=v;
   v.muted=true;v.defaultMuted=true;v.playsInline=true;v.loop=true;v.preload='auto';
   item.videos[mode]=v;
   await new Promise((ok,fail)=>{
    const timer=setTimeout(()=>fail(Error('video')),12000);
    v.onloadeddata=()=>{clearTimeout(timer);ok()};
    v.onerror=()=>{clearTimeout(timer);fail(Error('video'))};
    v.src=URL.createObjectURL(new Blob([data],{type:'video/webm'}));
    v.play().catch(()=>{});
   });
   if(gen!==item.gen)return;
   if(item.face){
    const m=item.meta.manifest.canvas;
    if(v.videoWidth!==m.width||v.videoHeight!==m.height)throw Error('canvas');
    // One decoded still serves the entire animated portrait.
    v.pause();
   }
   if(mode==='idle'){
    const history=$('history'),bottom=history.scrollHeight-history.scrollTop-history.clientHeight<60;
    item.loaded=true;stage.hidden=false;stage.dataset.active=item.id;
    state();resize();resume()
    if(bottom)history.scrollTop=history.scrollHeight;
   }else choose()
  }catch{
   if(item.gen!==gen)return;
   if(mode==='talk'){if(video)release(video);delete item.videos.talk;choose()}
   else{clear();$('portraitHint').hidden=false}
  }finally{item.talkPending=false}
 }
 async function load3D(item){
  try{
   const data=await api('portrait',{name:item.id,version:'mesh'});
   if(item.gen!==gen)return;
   const model=await makeBust(data,item.id);
   if(item.gen!==gen){model.dispose();return}
   item.bust=model;canvas.dataset.gnm='ready';home.place();
  }catch{if(item.gen===gen)canvas.dataset.gnm='fallback'}
 }
 function select(id){
  if(id===undefined||view?.id===id)return;
  clear();$('portraitHint').hidden=true;
  if(!Object.hasOwn(catalog,id))return;
  // Build-time byte comparison guarantees a fallback only borrows landmarks
  // from the exact same decoded portrait.
  const meta=catalog[id],rig=portraitRig((catalog[meta.fallback]||meta).manifest);
  view={id,meta,gen,videos:{},face:rig?new PortraitFace(rig):null};
  load(view,'idle');
  if(meta.mesh)load3D(view);
 }
 function resize(){
  if(!view||!visible())return;
  // Keep fine facial detail on a narrow speaker, without supersampling
  // the full mobile screen or allocating another WebGL surface.
  const narrow=large&&stage.classList.contains('in-house')&&canvas.clientWidth<190;
  const ratio=Math.min(2.5,Math.max(narrow?2.25:1,window.devicePixelRatio||1));
  canvas.width=Math.ceil(canvas.clientWidth*ratio);canvas.height=Math.ceil(canvas.clientHeight*ratio);
  last=0
 }
 function draw(t){
  frame=0;if(!view||!visible())return;
  frame=requestAnimationFrame(draw);
  if(t-last<1000/30-1)return;
  last=t;
  const {face,videos,meta}=view;
  if(view.bust){
   try{view.bust.draw(c,t,mood,!!stream,level(),!large,reduced.matches);return}
   catch{view.bust.dispose();view.bust=null;canvas.dataset.gnm='fallback';home.place()}
  }
  const v=stream&&videos.talk?.readyState>=2?videos.talk:videos.idle;
  if(!v||v.readyState<2)return;
  const w=v.videoWidth,h=v.videoHeight,cw=canvas.width,ch=canvas.height;
  const box=home.frame;
  const [x,y,size]=large?[box?.x??w/2,box?.y??h/2,0]:(meta.focus||[w/2,h*0.412,h*0.60]);
  const k=size?Math.min(ch/size,cw/(size*1.15)):Math.min(cw/(box?.w??w),ch/(box?.h??h))*0.98;
  c.clearRect(0,0,cw,ch);c.save();c.translate(cw/2,ch/2);c.scale(k,k);
  if(face&&!reduced.matches){
   const {breath,angleDeg}=motionAt(t,meta.manifest.motion);
   c.translate(0,-h*breath*0.62);c.rotate(angleDeg*Math.PI/180);
  }
  c.translate(-x,-y);c.drawImage(v,0,0,w,h);
  if(face)face.draw(c,{dx:0,dy:0,dw:w,dh:h},t,mood,level());
  c.restore();
 }
 function resume(){
  cancelAnimationFrame(frame);frame=0;
  home.sync();
  if(!view?.loaded)return;
  choose();if(visible()){resize();frame=requestAnimationFrame(draw)}
 }
 $('portraitZoom').onclick=()=>{
  const history=$('history'),bottom=history.scrollHeight-history.scrollTop-history.clientHeight<60;
  large=!large;stage.classList.toggle('large',large);home.sync();resize();
  $('portraitZoom').textContent=large?'작게 보기':'크게 보기';$('portraitZoom').setAttribute('aria-expanded',String(large))
  if(bottom)history.scrollTop=history.scrollHeight;
 };
 document.addEventListener('visibilitychange',resume);
 let pointerX=0;
 canvas.addEventListener('pointerdown',e=>{if(view?.bust){pointerX=e.clientX;canvas.setPointerCapture(e.pointerId)}});
 canvas.addEventListener('pointermove',e=>{
  if(!view?.bust||!canvas.hasPointerCapture(e.pointerId))return;
  view.bust.yaw=Math.max(-1.3,Math.min(1.3,view.bust.yaw+(e.clientX-pointerX)*.013));pointerX=e.clientX;
 });
 canvas.addEventListener('dblclick',()=>{if(view?.bust)view.bust.yaw=0});
 new ResizeObserver(resize).observe(canvas);
 return {select,reset,quiet,speak,response,wait,resume,metrics:()=>view?.bust?.metrics?.()??null};
}
