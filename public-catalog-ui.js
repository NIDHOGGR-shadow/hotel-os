'use strict';
// Public catalog presentation only. The server remains authoritative for price,
// availability, publication, payment eligibility and property isolation.
(()=>{
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const filename=/^[0-9a-f-]{36}\.(?:jpe?g|png|webp)$/i;
 const currencyCodes=new Set(Intl.supportedValuesOf('currency'));
 function currency(value){return typeof value==='string'&&/^[A-Z]{3}$/.test(value)&&currencyCodes.has(value)?value:null;}
 function validCatalog(data){return !!data&&uuid.test(data.propertyId||'')&&currency(data.currency)!==null&&Array.isArray(data.roomTypes);}
 function money(minor,code){
  if(!Number.isSafeInteger(minor)||minor<0||!currency(code))throw Error('Invalid catalog price');
  const formatter=new Intl.NumberFormat(undefined,{style:'currency',currency:code,currencyDisplay:'code'});
  const scale=10**formatter.resolvedOptions().maximumFractionDigits;
  return formatter.format(minor/scale);
 }
 function photoUrl(data,kind,id,value){
  if(!uuid.test(data?.propertyId||'')||!uuid.test(id||'')||!['room-types','menu-items'].includes(kind)||typeof value!=='string')return null;
  try{
   const url=new URL(value),prefix=`/storage/v1/object/public/hotel-media/${data.propertyId}/${kind}/${id}/`;
   if(url.protocol!=='https:'||url.username||url.password||url.port||url.search||url.hash||!(/^[a-z0-9-]+\.supabase\.co$/.test(url.hostname))||!url.pathname.startsWith(prefix)||!filename.test(url.pathname.slice(prefix.length)))return null;
   return url.href;
  }catch{return null;}
 }
 function room(room){return !!room&&uuid.test(room.id||'')&&typeof room.name==='string'&&room.name.trim().length>0&&room.name.trim().length<=140&&Number.isSafeInteger(room.nightlyRateMinor)&&room.nightlyRateMinor>0&&Number.isSafeInteger(room.capacity)&&room.capacity>=1&&room.capacity<=30;}
 // Use a small lookahead on fast connections and the visible viewport on
 // constrained ones. Critical covers bypass the observer.
 const connection=typeof navigator==='undefined'?null:navigator.connection;
 const conserveData=()=>Boolean(connection?.saveData||['slow-2g','2g','3g'].includes(connection?.effectiveType));
 const photoStates=new WeakMap(),waiting=new Set();
 let photoObserver=null,photoMargin;
 function photoSource(image){return photoStates.get(image)?.url||null;}
 function clearPhoto(image){
  const old=photoStates.get(image);
  if(old){image.removeEventListener('load',old.loaded);image.removeEventListener('error',old.failed);photoStates.delete(image);}
  waiting.delete(image);photoObserver?.unobserve(image);
  image.removeAttribute('src');image.removeAttribute('data-hotel-photo');
 }
 function photoStart(image,state){
  if(photoStates.get(image)!==state||state.started)return;
  waiting.delete(image);photoObserver?.unobserve(image);state.started=true;
  image.setAttribute('data-hotel-photo','loading');image.src=state.url;
 }
 function observer(){
  if(typeof IntersectionObserver!=='function')return null;
  const margin=conserveData()?0:300;
  if(photoObserver&&margin===photoMargin)return photoObserver;
  if(photoObserver)photoObserver.disconnect();
  else if(typeof MutationObserver==='function'&&typeof document!=='undefined'&&document.documentElement){
   const removalObserver=new MutationObserver(records=>{
    if(!waiting.size||!records.some(r=>r.removedNodes.length))return;
    for(const image of waiting)if(!image.isConnected)clearPhoto(image);
   });
   removalObserver.observe(document.documentElement,{childList:true,subtree:true});
  }
  photoMargin=margin;
  // An edge touch has zero area. Observe the transition to a visible pixel.
  photoObserver=new IntersectionObserver((entries,source)=>{
   if(source!==photoObserver)return;
   for(const entry of entries){
    const image=entry.target,state=photoStates.get(image);
    if(!image.isConnected||!state){clearPhoto(image);continue;}
    if(!entry.isIntersecting||!waiting.has(image))continue;
    const rect=entry.intersectionRect;
    const visible=rect.height>0&&rect.bottom>0&&rect.top<window.innerHeight;
    if(!visible&&margin===0)continue;
    image.fetchPriority=visible?'auto':'low';
    photoStart(image,state);
   }
  },{rootMargin:margin+'px 0px',threshold:Number.EPSILON});
  for(const image of waiting)photoObserver.observe(image);
  return photoObserver;
 }
 connection?.addEventListener?.('change',()=>{if(photoObserver)observer();});
 function loadPhoto(image,url,{priority=false}={}){
  if(!image||typeof url!=='string'||!url)return;
  if(photoSource(image)===url&&photoStates.get(image)?.status!=='failed')return;
  clearPhoto(image);
  const state={url,started:false,status:'pending'};
  state.loaded=()=>{if(photoStates.get(image)!==state)return;state.status='loaded';image.setAttribute('data-hotel-photo','loaded');};
  state.failed=()=>{if(photoStates.get(image)!==state)return;state.status='failed';image.setAttribute('data-hotel-photo','failed');};
  photoStates.set(image,state);
  image.addEventListener('load',state.loaded,{once:true});image.addEventListener('error',state.failed,{once:true});
  image.decoding='async';image.setAttribute('data-hotel-photo','pending');
  const io=priority?null:observer();
  image.loading=priority||io?'eager':'lazy';
  image.fetchPriority=priority?'high':'low';
  if(io){waiting.add(image);io.observe(image);}
  else photoStart(image,state);
 }
 function photoPreview(url,caption,{priority=false}={}){
  const link=document.createElement('a');
  link.href=url;
  link.className='catalog-photo-preview';
  link.setAttribute('aria-label','Enlarge photo: '+caption);
  const image=document.createElement('img');
  image.alt=caption;
  image.addEventListener('error',()=>{
   const message=document.createElement('p');
   message.className='room-detail-no-photo';
   message.textContent='Photo unavailable';
   link.replaceWith(message);
  },{once:true});
  link.append(image);
  loadPhoto(image,url,{priority});
  link.addEventListener('click',event=>{
   if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
   const dialog=document.createElement('dialog');
   if(typeof dialog.showModal!=='function')return;
   event.preventDefault();
   dialog.className='catalog-photo-dialog';
   dialog.setAttribute('aria-label',caption);
   const close=document.createElement('button');
   close.type='button';
   close.className='button outline';
   close.textContent='Close photo';
   close.addEventListener('click',()=>dialog.close());
   const fullImage=document.createElement('img');
   fullImage.alt=caption;
   fullImage.decoding='async';fullImage.loading='eager';fullImage.fetchPriority='high';fullImage.src=url;
   dialog.append(close,fullImage);
   dialog.addEventListener('close',()=>{dialog.remove();link.focus();},{once:true});
   document.body.append(dialog);
   dialog.showModal();
   close.focus();
  });
  return link;
 }
 window.HotelCatalogUI=Object.freeze({currency,validCatalog,money,photoUrl,room,photoPreview,loadPhoto,clearPhoto,photoSource,conserveData});
})();


// Licensed reference media is intentionally scoped to Samuel's generic Hotel OS
// showcase at its existing hostname. It never enters the property catalog or checkout.
(()=>{
 const base='/reference-media/';
 const genericHost='hotel-os-livid.vercel.app';
 function enabled(data,hostname=window.location?.hostname){
  if(hostname!==genericHost||data?.referenceMediaEnabled!==true||!window.HotelCatalogUI.validCatalog(data))return false;
  if(data.publicProfile===null||data.publicProfile===undefined)return true;
  const profile=window.HotelPropertyUI?.profile(data);
  return !!profile&&/^hotel\.?$/i.test(profile.name);
 }
 const sets=Object.freeze({
  bungalow:Object.freeze([['bungalow-bedroom-1','Bedroom'],['bungalow-bedroom-2','Bedroom from another angle'],['bungalow-bathroom','Bathroom'],['bungalow-balcony','Balcony']]),
  standard:Object.freeze([['california-room-a-2','Bedroom'],['california-room-a-1','Seating and window']]),
  deluxe:Object.freeze([['deluxe-suite-bedroom','Example bedroom'],['deluxe-suite-lounge-1','Example sitting room'],['deluxe-suite-lounge-2','Example sitting room, another view']]),
  suite:Object.freeze([['suite-living-room-2','Bedroom and seating'],['suite-living-room-1','Suite lounge']])
 });
 function roomSet(data,name,hostname){
  if(!enabled(data,hostname)||typeof name!=='string')return [];
  const n=name.toLowerCase().trim();
  const key=/\bbungalow\b/.test(n)?'bungalow':/\b(?:presidential|suite|executive|royal)\b/.test(n)?'suite':/\b(?:deluxe|superior|premium)\b/.test(n)?'deluxe':/\bstandard\b/.test(n)?'standard':null;
  return key?sets[key].map(([id,caption])=>Object.freeze({id,caption,url:base+id+'.webp'})):[];
 }
 function dish(data,name,hostname){
  if(!enabled(data,hostname)||typeof name!=='string')return null;
  const n=name.toLowerCase().trim();let id=null;
  if(/\bjollof\b/.test(n)&&/\bchicken\b/.test(n))id='nigerian-jollof-chicken';
  else if(/\bfried rice\b/.test(n)&&/\bchicken\b/.test(n))id='fried-rice-and-chicken';
  else if(/\bgrilled fish\b/.test(n))id='grilled-fish';
  else if(/\bgrilled chicken\b/.test(n))id='grilled-chicken';
  else if(/\b(?:english|continental|american) breakfast\b/.test(n))id='breakfast';
  else if(/\b(?:nigerian|goat meat) pepper soup\b/.test(n))id='pepper-soup';
  else if(/\bsuya\b/.test(n))id='suya-platter';
  else if(/\bbeef steak\b/.test(n))id='beef-steak';
  else if(/\b(?:local soup and swallow|egusi soup)\b/.test(n))id='egusi-swallow';
  else if(/\btomato pasta\b/.test(n))id='tomato-pasta';
  else if(/\bcheesecake\b/.test(n))id='cheesecake';
  else if(/\bfrench toast\b/.test(n))id='french-toast';
  else if(/\b(?:chocolate )?brownies?\b/.test(n))id='chocolate-brownie';
  else if(/\bnigerian breakfast\b/.test(n))id='nigerian-breakfast';
  else if(/\b(?:sweets|confections|confectionery)\b/.test(n))id='assorted-sweets';
  else if(/\bchocolate cake\b/.test(n))id='chocolate-cake';
  else if(/\borange juice\b/.test(n))id='orange-juice';
  return id?Object.freeze({id,url:base+id+'.webp',caption:name}):null;
 }
 function figure(photo,enlarge=false,priority=false){
  const fig=document.createElement('figure');fig.className='reference-photo';
  const caption='Reference photo: '+photo.caption;
  if(enlarge)fig.append(window.HotelCatalogUI.photoPreview(photo.url,caption,{priority}));
  else{
   const img=document.createElement('img');img.alt=caption;
   img.addEventListener('error',()=>{const p=document.createElement('p');p.className='room-detail-no-photo';p.textContent='Photo unavailable';img.replaceWith(p);},{once:true});fig.append(img);window.HotelCatalogUI.loadPhoto(img,photo.url,{priority});
  }
  return fig;
 }
 window.HotelReferenceMedia=Object.freeze({enabled,roomSet,dish,figure});
 if(window.HotelGuest?.catalog){
  const credits=document.getElementById('referenceMediaCredits');
  if(credits){
   const update=data=>{credits.hidden=!enabled(data);};
   window.addEventListener('hotel:property-updated',event=>update(event.detail));
   window.addEventListener('hotel:property-unavailable',()=>update(null));
   window.HotelGuest.catalog.then(update).catch(()=>update(null));
  }
 }
})();
