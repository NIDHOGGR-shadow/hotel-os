'use strict';
// Uses existing staff authorization, versioned RPC and exact property Storage prefix.
(()=>{
 const root=document.getElementById('publicProfileForm');if(!root)return;
 const fields=document.getElementById('publicProfileFields'),status=document.getElementById('publicProfileStatus'),refresh=document.getElementById('refreshPublicProfile');
 const names=['name','description','address','email','phone'];
 const permitted=['dining','event','housekeeping','laundry','room_service','transport','concierge','facility_appointment'];
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
 const amenityRoot=document.getElementById('publicAmenityEditor');
 let snapshot=null,amenityEditor=null,busy=false,version=0;
 const field=name=>root.elements.namedItem(name);
 const allowed=scope=>staffCurrent(scope)&&['owner','manager'].includes(scope.role);
 const sources=()=>window.HotelMediaSources,videoApi=()=>window.HotelPropertyVideo;
 const selection=name=>sources()?.files(field(name))[0]||null;
 const clearSelection=name=>sources()?.clear(field(name));
 function attachSources(){for(const name of ['logo','hero','heroVideo'])sources()?.attach(field(name),{kind:name==='heroVideo'?'video':'image',available:()=>!!snapshot&&!busy&&allowed(snapshot.scope)});}
 function showVideo(scope,path){const node=document.getElementById('profileVideoPreview');node.pause();node.hidden=true;node.removeAttribute('src');node.load();const url=videoApi()?.url(scope,path);if(url){node.src=url;node.hidden=false;}}
 function validPath(property,path){if(path==='')return true;if(typeof path!=='string'||!UUID.test(property||''))return false;const prefix=property+'/property-media/';if(!path.startsWith(prefix))return false;const [name,ext,...rest]=path.slice(prefix.length).split('.');return !rest.length&&UUID.test(name)&&['jpg','jpeg','png','webp'].includes(ext);}
 function assetUrl(scope,path){return path&&validPath(scope.property,path)&&/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config?.supabaseUrl||'')?config.supabaseUrl+'/storage/v1/object/public/hotel-media/'+path:null;}
 function checkedServices(){return Array.from(root.querySelectorAll('input[name="services"]')).filter(n=>n.checked).map(n=>n.value);}
 function showPhoto(scope,id,path){const el=document.getElementById(id);el.hidden=true;el.removeAttribute('src');const url=assetUrl(scope,path);if(url){el.onload=()=>{if(el.getAttribute('src')===url&&allowed(scope))el.hidden=false;};el.onerror=()=>{el.hidden=true;};el.src=url;}}
 function setContent(scope,content,published){for(const name of names)field(name).value=content[name];for(const checkbox of root.querySelectorAll('input[name="services"]'))checkbox.checked=content.services.includes(checkbox.value);field('published').checked=published;for(const name of ['logo','hero','heroVideo'])clearSelection(name);field('removeLogo').checked=field('removeHero').checked=field('removeHeroVideo').checked=false;showPhoto(scope,'profileLogoPreview',content.logoPath);showPhoto(scope,'profileHeroPreview',content.heroPath);showVideo(scope,content.heroVideoPath||'');}
 function contentValid(property,c){const max={name:140,description:1600,address:300,email:254,phone:25};return !!c&&Object.keys(c).length===(Object.hasOwn(c,'heroVideoPath')?9:8)&&(!Object.hasOwn(c,'heroVideoPath')||videoApi()?.validPath(property,c.heroVideoPath))&&Object.entries(max).every(([k,n])=>typeof c[k]==='string'&&c[k].length<=n&&c[k]===c[k].trim()&&!/[\u0000-\u001f\u007f]/u.test(c[k]))&&c.name.length>=2&&(!c.email||/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email))&&(!c.phone||/^[+0-9 ()-]{7,25}$/.test(c.phone))&&validPath(property,c.logoPath)&&validPath(property,c.heroPath)&&Array.isArray(c.services)&&new Set(c.services).size===c.services.length&&c.services.every(x=>permitted.includes(x));}
 function clear(){version++;busy=false;snapshot=null;amenityEditor=null;amenityRoot?.replaceChildren();root.hidden=true;root.setAttribute('aria-busy','false');fields.disabled=true;refresh.disabled=false;root.reset();for(const name of ['logo','hero','heroVideo'])clearSelection(name);showVideo({property:''},'');for(const id of ['profileLogoPreview','profileHeroPreview']){const img=document.getElementById(id);img.onload=null;img.onerror=null;img.hidden=true;img.removeAttribute('src');}status.textContent='';}
 async function load(){const scope=staffScope();if(!allowed(scope)||busy)return;const request=++version;busy=true;fields.disabled=true;refresh.disabled=true;snapshot=null;root.setAttribute('aria-busy','true');status.textContent='Loading property profile…';
  try{const [response,rooms,module]=await Promise.all([
   operations('hotel_public_profiles'),
   operations('room_types').catch(()=>null),
   import('/public-amenity-admin.js')
  ]);if(request!==version||!allowed(scope))return;const rows=response.data;if(!Array.isArray(rows)||rows.length>1)throw Error('Unexpected profile records.');const row=rows[0];const blank={name:'',description:'',address:'',email:'',phone:'',logoPath:'',heroPath:'',services:[]};if(row&&(row.property_id!==scope.property||!Number.isSafeInteger(row.version)||row.version<1||typeof row.published!=='boolean'||!contentValid(scope.property,row.content)))throw Error('Invalid or mismatched profile.');const content=row?row.content:blank;
   const amenities=row?.amenity_details;
   const roomTypes=Array.isArray(rooms?.data)?rooms.data.filter(r=>r.property_id===scope.property&&UUID.test(r.id||'')&&typeof r.name==='string'):[];
   amenityEditor=amenityRoot?module.loadAmenityEditor(amenityRoot,roomTypes,amenities||{}):null;
   setContent(scope,content,row?.published===true);snapshot={scope,version:row?.version||0,content,amenities};attachSources();root.hidden=false;fields.disabled=false;status.textContent=row?(row.published?'Published':'Draft'):'No profile yet.';
  }catch(e){if(request===version&&allowed(scope)){root.hidden=true;status.textContent=e?.httpStatus===401?'Sign in again to load the property profile.':e?.httpStatus===403?'Your role cannot manage this profile.':'Profile could not be loaded. Reload and try again.';}}
  finally{if(request===version){root.setAttribute('aria-busy','false');busy=false;refresh.disabled=false;}}}
 async function upload(scope,file){const ready=await window.HotelMedia.prepareImage(file);if(!allowed(scope))throw Error('Staff session changed.');const token=await withToken();if(!allowed(scope))throw Error('Staff session changed.');const path=scope.property+'/property-media/'+crypto.randomUUID()+'.'+ready.ext;if(!assetUrl(scope,path))throw Error('Invalid photo destination.');const response=await fetch(config.supabaseUrl+'/storage/v1/object/hotel-media/'+path,{method:'POST',headers:{apikey:config.anonKey,Authorization:'Bearer '+token,'Content-Type':ready.file.type,'cache-control':'3600','x-upsert':'false'},body:ready.file,signal:AbortSignal.timeout(30000)});if(!response.ok)throw Error('Photo upload was not confirmed.');if(!allowed(scope))throw Error('Staff session changed.');return path;}
 root.addEventListener('submit',async event=>{event.preventDefault();if(busy||!snapshot||!allowed(snapshot.scope)||!root.reportValidity())return;const state=snapshot,scope=state.scope,request=version;
  if(['logo','hero','heroVideo'].some(name=>sources()?.pending(field(name)))){status.textContent='Finish the media import before saving.';return;}
  const content=Object.fromEntries(names.map(name=>[name,field(name).value.trim()]));content.logoPath=field('removeLogo').checked?'':state.content.logoPath;content.heroPath=field('removeHero').checked?'':state.content.heroPath;content.services=checkedServices();const published=field('published').checked;const logo=selection('logo'),hero=selection('hero'),video=selection('heroVideo');
  if(Object.hasOwn(state.content,'heroVideoPath')||field('removeHeroVideo').checked)content.heroVideoPath=field('removeHeroVideo').checked?'':state.content.heroVideoPath;
  if(video&&field('removeHeroVideo').checked){status.textContent='Choose a replacement video or turn the video off, not both.';return;}
  const amenities=amenityEditor?.read();
  if(amenityEditor&&!amenities){status.textContent='Check the amenity details. Use one condition per room type and fill in each condition.';return;}
  const saveAmenities=amenities&&(Object.keys(amenities).length>0||Object.keys(state.amenities||{}).length>0);
  if(!contentValid(scope.property,content)){status.textContent='Check the public name, contact information and description. Use plain text on one line per field.';return;}
  if((logo||hero||video)&&!window.confirm('Confirm these files accurately show the property and you may publish them. Promotional media are public even if the profile is a draft.'))return;
  if(published&&!window.confirm('Publish this property information and the selected service listings?'))return;
  busy=true;fields.disabled=true;refresh.disabled=true;root.setAttribute('aria-busy','true');status.textContent='Saving property profile…';let confirmed=false;
  try{if(logo)content.logoPath=await upload(scope,logo);if(hero)content.heroPath=await upload(scope,hero);if(video){status.textContent='Uploading welcome video…';content.heroVideoPath=await videoApi().upload(scope,video);}if(!allowed(scope)||request!==version)return;const params={p_property:scope.property,p_expected_version:state.version,p_content:content,p_published:published};
   const result=saveAmenities
    ?await operations('save_public_profile_amenities',{...params,p_amenities:amenities})
    :await operations('save_public_profile',params);if(!allowed(scope)||request!==version)return;if(result.data?.propertyId!==scope.property||result.data.version!==state.version+1||result.data.published!==published)throw Error('Save was not confirmed.');snapshot={scope,version:result.data.version,content,amenities};setContent(scope,content,published);confirmed=true;status.textContent=(published?'Profile published':'Draft saved');
  }catch(e){if(request===version&&allowed(scope)){snapshot=null;status.textContent=(e.httpStatus===409?'Another staff member changed the saved profile. ':'Profile save was not confirmed. ')+'Reload the saved profile before trying again. '+((logo||hero||video)?' Uploaded promotional media may already be public.':'');}}
  finally{if(request===version){root.setAttribute('aria-busy','false');busy=false;refresh.disabled=false;fields.disabled=!confirmed;}}
 });
 refresh.addEventListener('click',()=>{if(!busy&&(!snapshot||window.confirm('Reloading discards unsaved changes. Continue?')))void load();});
 window.HotelPublicProfileAdmin=Object.freeze({load,clear,validPath,contentValid});
})();
