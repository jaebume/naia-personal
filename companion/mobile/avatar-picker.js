// All names come from the bundled catalog, never a browser-supplied path.
export function avatarPicker(api,catalog,changed){
 const $=id=>document.getElementById(id);
 const open=$('avatars'),dialog=$('avatarPicker'),options=$('avatarOptions');
 const status=$('avatarStatus'),close=$('avatarClose'),apply=$('avatarApply');
 let generation=0,saving=false,active='',version='';
 const label=id=>catalog[id].label.replace(/ 3D$/,'');
 const picked=()=>options.querySelector('input:checked')?.value;
 function reset(){
  generation++;saving=false;active=version='';
  if(dialog.open)dialog.close();
  options.replaceChildren();status.textContent='';close.disabled=false;apply.disabled=true;
 }
 function update(){
  const id=picked();
  apply.disabled=saving||!id||id===active;
  status.textContent=id?(id===active?'현재 아바타 · ':'선택한 아바타 · ')+label(id)+(catalog[id].mesh?' 3D':catalog[id].focus?' 2D':''):'아바타를 선택하세요.';
 }
 open.hidden=false;
 close.onclick=reset;
 dialog.oncancel=e=>{e.preventDefault();if(!saving)reset()};
 options.onchange=update;
 open.onclick=async()=>{
  if(dialog.open||$('app').hidden)return;
  reset();
  const ticket=generation;
  status.textContent='PC에 설치된 아바타를 확인하고 있어요.';
  dialog.showModal();
  try{
   const data=await api('avatars');
   if(ticket!==generation)return;
   const ids=Object.keys(catalog).filter(id=>data.ids.includes(id));
   version=data.version;
   active=ids.includes(data.portrait)?data.portrait:'';
   for(const [title,filter] of [['3D 아바타',item=>item.mesh],['2D 일러스트',item=>!item.mesh&&item.focus],['비디오',item=>!item.mesh&&!item.focus]]){
    const group=ids.filter(id=>filter(catalog[id]));
    if(!group.length)continue;
    const box=document.createElement('fieldset'),legend=document.createElement('legend');
    if(catalog[group[0]].mesh)box.className='mesh';
    legend.textContent=title;box.append(legend);
    for(const id of group){
     const row=document.createElement('label'),input=document.createElement('input');
     input.type='radio';input.name='avatar';input.value=id;input.checked=id===active;
     row.append(input,label(id));box.append(row);
    }
    options.append(box);
   }
   if(ids.length)update();
   else status.textContent='PC에 등록된 아바타가 없습니다.';
  }catch(e){if(ticket===generation)status.textContent=e.message}
 };
 apply.onclick=async()=>{
  const id=picked(),ticket=generation;
  if(saving||!id||active===id||!dialog.open)return;
  saving=true;close.disabled=apply.disabled=true;
  for(const box of options.children)box.disabled=true;
  status.textContent='아바타를 적용하고 있어요.';
  try{
   const result=await api('avatar',{name:id,version});
   if(ticket!==generation)return;
   if(result.portrait!==id)throw Error('아바타를 다시 확인하세요.');
   reset();changed(id);
  }catch(e){
   if(ticket!==generation)return;
   saving=false;close.disabled=apply.disabled=false;
   for(const box of options.children)box.disabled=false;
   status.textContent=e.message;
  }
 };
 return reset;
}
