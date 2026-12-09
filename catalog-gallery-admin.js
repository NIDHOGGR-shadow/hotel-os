'use strict';
// Real property-scoped galleries. The Storage policies and existing database RPC
// enforce authorization and the seven-photo limit.
(()=>{
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const roles=['owner','manager'];
 const elem=(tag,label,cls)=>{const n=document.createElement(tag);if(label!==undefined)n.textContent=label;if(cls)n.className=cls;return n};
 const button=(label,fn)=>{const n=elem('button',label,'button outline');n.type='button';n.addEventListener('click',fn);return n};
 const valid=(rows,scope,kind,id)=>Array.isArray(rows)&&rows.length<=7&&rows.every(r=>r&&r.property_id===scope.property&&r.kind===kind&&r.entity_id===id&&UUID.test(r.id||'')&&typeof r.caption==='string'&&r.caption.length<=120&&Number.isInteger(r.position)&&r.position>0&&typeof r.path==='string'&&r.path.startsWith(scope.property+'/'+kind+'/'+id+'/')&&!!window.HotelMedia.url(r.path))&&new Set(rows.map(r=>r.id)).size===rows.length;
 function editor(kind,item){
  const root=elem('details',undefined,'catalog-gallery-editor'),summary=elem('summary','Photo gallery');
  root.append(summary);
  const content=elem('div',undefined,'catalog-gallery-content'),status=elem('p','','form-message');
  status.setAttribute('role','status');
  const list=elem('div',undefined,'catalog-gallery-grid'),label=elem('label','Add up to seven photos of this '+(kind==='room-types'?'room category':'dish'));
  const picker=elem('input');picker.type='file';picker.multiple=true;picker.accept='image/jpeg,image/png,image/webp';label.append(picker);
  const scope=staffScope();let busy=false,rows=[],loaded=false,coverPath=item.image_path||null,generation=0;
  const current=()=>root.isConnected&&staffCurrent(scope)&&roles.includes(scope.role);
  const say=t=>{status.textContent=t;};
  const add=button('Add selected photos',async()=>{
   if(!loaded||busy||!current())return;
   if(window.HotelMediaSources?.pending(picker)){say('Finish the media import first.');return;}
   const files=window.HotelMediaSources?.files(picker)||[...picker.files];if(!files.length){say('Choose photos first.');return;}
   if(files.length>7-rows.length){say('Choose no more than '+(7-rows.length)+' additional photos.');return;}
   if(!window.confirm('Publish these photographs? Confirm they accurately show this room or dish and that you may use them.'))return;
   busy=true;sync();let count=0;
   try{
    for(const file of files){if(!current())throw Error('Your staff session changed.');await window.HotelMedia.upload(file,kind,item.id,true,'');count++;}
    if(window.HotelMediaSources)window.HotelMediaSources.clear(picker);else picker.value='';say(count+' photos added.');
   }catch(error){say(count+' added. '+(error?.message||'Photo upload could not be confirmed.')+' Reload before retrying.');}
   finally{busy=false;if(current())await load(true);}
  });
  const refresh=button('Reload photos',()=>{void load()});
  content.append(status,list,label,add,refresh);root.append(content);
  window.HotelMediaSources?.attach(picker,{max:7,available:()=>current()&&loaded&&!busy&&rows.length<7});
  function sync(){picker.disabled=busy||!loaded||rows.length>=7;add.disabled=picker.disabled;refresh.disabled=busy;for(const n of list.querySelectorAll('button,input'))n.disabled=busy||!loaded||n.dataset.boundary==='true'||n.dataset.cover==='true';}
  function draw(){
   list.replaceChildren();
   if(!rows.length)list.append(elem('p',loaded?'No gallery photos yet. Existing cover photo remains unchanged.':'Gallery unavailable. Reload to try again.','helper'));
   for(const [index,row] of rows.entries()){
    const card=elem('article',undefined,'catalog-gallery-item'),img=elem('img');img.loading='lazy';img.alt=row.caption||item.name;img.src=window.HotelMedia.url(row.path);img.addEventListener('error',()=>{img.hidden=true;});
    const caption=elem('input');caption.value=row.caption;caption.maxLength=120;caption.setAttribute('aria-label','Caption for photo '+(index+1));
    const cover=button(row.path===coverPath?'Cover photo':'Use as cover',()=>void mutate(row,'cover'));
    cover.dataset.cover=String(row.path===coverPath);
    const captionBtn=button('Save caption',()=>void mutate(row,'caption',caption.value.trim()));
    const earlier=button('Move earlier',()=>void mutate(row,'move_up'));earlier.dataset.boundary=String(index===0);
    const later=button('Move later',()=>void mutate(row,'move_down'));later.dataset.boundary=String(index===rows.length-1);
    const remove=button('Remove',()=>{if(window.confirm('Remove this photo from the public gallery?'))void mutate(row,'remove')});
    card.append(img,caption,cover,captionBtn,earlier,later,remove);list.append(card);
   }
   sync();
  }
  async function load(keepMessage=false){
   if(busy||!current())return;
   const request=++generation;busy=true;loaded=false;sync();if(!keepMessage)say('Loading photos…');
   try{
    const result=await operations('catalog_photos',undefined,{kind,entity:item.id});
    if(request!==generation||!current())return;
    if(!valid(result?.data,scope,kind,item.id))throw Error('The saved gallery could not be verified.');
    rows=result.data;loaded=true;if(!keepMessage)say(rows.length+' of 7 photos.');
   }catch(error){if(current()){rows=[];say(error?.message||'Could not load photos.');}}
   finally{if(request===generation&&current()){busy=false;draw();}}
  }
  async function mutate(row,action,caption){
   if(busy||!loaded||!current()||!rows.some(r=>r.id===row.id))return;
   if(action==='caption'&&(typeof caption!=='string'||caption.length>120||/[\u0000-\u001f\u007f]/u.test(caption)))return say('Use a caption of up to 120 characters.');
   busy=true;sync();
   try{
    const result=await operations('manage_catalog_photo',{p_property:scope.property,p_kind:kind,p_entity:item.id,p_action:action,p_photo:row.id,...(action==='caption'?{p_caption:caption}:{})});
    if(!current())return;
    if(result?.data!==row.id)throw Error('The change was not confirmed. Reload before retrying.');
    if(action==='cover')coverPath=row.path;
    if(action==='remove'&&coverPath===row.path)coverPath=rows.find(r=>r.id!==row.id)?.path||null;
    say('Photo gallery updated.');
   }catch(error){if(current())say(error?.message||'Photo update could not be confirmed.');}
   finally{busy=false;if(current())await load(true);}
  }
  root.addEventListener('toggle',()=>{if(root.open&&!loaded&&!busy)void load()});
  sync();return root;
 }
 window.HotelGalleryAdmin=Object.freeze({editor,valid});
})();
