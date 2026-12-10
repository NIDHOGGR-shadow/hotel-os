'use strict';
// Published profile and hotel-local calendar. No client-side publication or payment authority.
(()=>{
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 const services=Object.freeze({dining:'Dining',event:'Meetings & events',housekeeping:'Housekeeping',laundry:'Laundry',room_service:'Room service',transport:'Transport',concierge:'Concierge assistance',facility_appointment:'Facility appointments'});
 const date=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value?value:null;
 const shift=(value,days)=>new Date(Date.parse(value+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
 function localDate(timeZone,now=new Date()){
  try{if(typeof timeZone!=='string'||!timeZone||timeZone.length>100)return null;const parts=new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);const get=k=>parts.find(p=>p.type===k)?.value;return date(get('year')+'-'+get('month')+'-'+get('day'));}catch{return null;}
 }
 function clock(data,now=new Date()){
  const authoritative=date(data?.today),local=localDate(data?.timeZone,now);
  if(!UUID.test(data?.propertyId||'')||!authoritative||!local)return null;
  return Object.freeze({timeZone:data.timeZone,serverDay:authoritative,clientDay:local});
 }
 function day(clockValue,now=new Date()){
  if(!clockValue)return null;
  const local=localDate(clockValue.timeZone,now);if(!local)return null;
  const elapsed=(Date.parse(local+'T00:00:00Z')-Date.parse(clockValue.clientDay+'T00:00:00Z'))/86400000;
  return shift(clockValue.serverDay,elapsed);
 }
 function media(property,value){
  if(value===null)return null;if(!UUID.test(property||'')||typeof value!=='string')return null;
  try{const u=new URL(value),prefix='/storage/v1/object/public/hotel-media/'+property+'/property-media/';const file=u.pathname.slice(prefix.length),parts=file.split('.');if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!(/^[a-z0-9-]+\.supabase\.co$/.test(u.hostname))||!u.pathname.startsWith(prefix)||parts.length!==2||!UUID.test(parts[0])||!['jpg','jpeg','png','webp'].includes(parts[1]))return null;return u.href;}catch{return null;}
 }
 function videoMedia(property,value){
  if(value===null)return null;
  if(!UUID.test(property||'')||typeof value!=='string')return null;
  try{const u=new URL(value),prefix='/storage/v1/object/public/hotel-promo-video/'+property+'/property-video/';const parts=u.pathname.slice(prefix.length).split('.');
   if(u.protocol!=='https:'||u.username||u.password||u.port||u.search||u.hash||!(/^[a-z0-9-]+\.supabase\.co$/.test(u.hostname))||!u.pathname.startsWith(prefix)||parts.length!==2||!UUID.test(parts[0])||!['mp4','webm'].includes(parts[1]))return null;
   return u.href;
  }catch{return null;}
 }
 function profile(data){
  const p=data?.publicProfile;if(!UUID.test(data?.propertyId||'')||!p||typeof p!=='object'||!Number.isSafeInteger(p.version)||p.version<1)return null;
  const limits={name:140,description:1600,address:300,email:254,phone:25};
  if(Object.entries(limits).some(([key,max])=>typeof p[key]!=='string'||p[key].length>max||p[key]!==p[key].trim()||/[\u0000-\u001f\u007f]/u.test(p[key]))||p.name.length<2)return null;
  if(p.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)||p.phone&&!/^[+0-9 ()-]{7,25}$/.test(p.phone))return null;
  if(!Array.isArray(p.listedServices)||new Set(p.listedServices).size!==p.listedServices.length||p.listedServices.some(s=>!Object.hasOwn(services,s)))return null;
  const logoUrl=media(data.propertyId,p.logoUrl),heroUrl=media(data.propertyId,p.heroUrl);
  if(p.logoUrl!==null&&!logoUrl||p.heroUrl!==null&&!heroUrl)return null;
  const heroVideoUrl=videoMedia(data.propertyId,p.heroVideoUrl);
  if(Object.hasOwn(p,'heroVideoUrl')&&p.heroVideoUrl!==null&&!heroVideoUrl)return null;
  return Object.freeze({version:p.version,name:p.name,description:p.description,address:p.address,email:p.email,phone:p.phone,logoUrl,heroUrl,...(Object.hasOwn(p,'heroVideoUrl')?{heroVideoUrl}:{}),listedServices:Object.freeze([...p.listedServices])});
 }
 let hotelClock=null,currentProfile=null,currentCatalog=null,bookingMetadata=null,inFlight=null,changingMarket=false;
 const marketKey='hotel-room-market';
 const validMarket=key=>typeof key==='string'&&(key==='INTL'||/^[A-Z]{2}$/.test(key));
 function savedMarket(){
  try{const key=window.sessionStorage.getItem(marketKey);return validMarket(key)?key:null;}catch{return null;}
 }
 function rememberMarket(key){
  try{if(validMarket(key))window.sessionStorage.setItem(marketKey,key);else window.sessionStorage.removeItem(marketKey);}catch{}
 }
 const validCurrency=value=>typeof value==='string'&&Intl.supportedValuesOf('currency').includes(value);
 const bookingContext=()=>!changingMarket&&bookingMetadata&&hotelClock?Object.freeze({...bookingMetadata,today:day(hotelClock)}):null;
 const today=()=>day(hotelClock)||shift(new Date().toISOString().slice(0,10),-1); // earliest possible date, server decides when unconfigured
 const all=selector=>Array.from(document.querySelectorAll(selector));
 const originals=new WeakMap();
 const retain=element=>{if(!originals.has(element))originals.set(element,element.textContent);return originals.get(element);};
 function menuVisible(data,hostname=window.location?.hostname){
  const p=profile(data);
  if(p)return p.listedServices.includes('dining');
  return hostname==='hotel-os-livid.vercel.app'&&UUID.test(data?.propertyId||'')&&data.publicProfile===null&&data.referenceMediaEnabled===true&&data.referenceMenuEnabled===true&&Array.isArray(data.menu)&&data.menu.length>0;
 }
 function render(p){
  currentProfile=p;
  const listed=new Set(p?.listedServices||[]);
  const root=document.documentElement,menuAvailable=menuVisible(currentCatalog);
  for(const s of Object.keys(services))root.setAttribute('data-hotel-'+s.replaceAll('_','-'),String(s==='dining'?menuAvailable:listed.has(s)));
  for(const node of all('[data-catalog-menu]'))node.hidden=!menuAvailable;
  for(const node of all('[data-published-dining-action]'))node.hidden=!listed.has('dining');
  for(const node of all('[data-catalog-menu-action]'))node.hidden=!menuAvailable;
  const anyGuest=[...listed].some(s=>!['dining','event'].includes(s));
  root.setAttribute('data-hotel-services',String(anyGuest));
  root.setAttribute('data-hotel-experiences',String(listed.has('facility_appointment')||listed.has('transport')||listed.has('concierge')));
  for(const node of all('.brand')){
   const previous=retain(node);node.replaceChildren();
   if(p?.logoUrl){const img=document.createElement('img');img.className='hotel-property-logo';img.alt='';img.hidden=true;img.addEventListener('load',()=>{img.hidden=false;},{once:true});img.addEventListener('error',()=>img.remove(),{once:true});img.src=p.logoUrl;node.append(img);}
   const label=document.createElement('span');label.className='hotel-property-brand-name';label.textContent=p?.name||previous;node.append(label);if(node.tagName==='A')node.setAttribute('aria-label',(p?.name||'Hotel')+' home');
  }
  for(const node of all('[data-property-name]')){const old=retain(node);node.textContent=p?.name||old;}
  for(const node of all('[data-property-description]')){const old=retain(node);node.textContent=p?.description||old;}
  for(const node of all('[data-property-contact]')){
   const old=retain(node);node.replaceChildren();
   if(p?.address){const address=document.createElement('p');address.textContent=p.address;node.append(address);}
   for(const [value,scheme] of [[p?.email,'mailto:'],[p?.phone,'tel:']])if(value){const line=document.createElement('p'),a=document.createElement('a');a.textContent=value;a.href=scheme+(scheme==='tel:'?value.replace(/[^+0-9]/g,''):encodeURIComponent(value));line.append(a);node.append(line);}
   if(!node.childNodes.length)node.textContent=old;
  }
  for(const node of all('[data-property-listing]')){
   const values=node.dataset.propertyListing.split(' ');node.dataset.listed=String(values.some(s=>listed.has(s)));
  }
  for(const node of all('[data-property-required]')){
   const keys=node.dataset.propertyRequired.split(' ');const visible=keys.some(s=>listed.has(s));node.hidden=!visible;
   const status=document.querySelector('[data-property-unavailable]');if(status){const menuOnly=keys.includes('dining')&&menuAvailable&&!!document.querySelector('[data-catalog-menu]');status.hidden=visible||menuOnly;status.querySelector('[data-property-status]').textContent=visible||menuOnly?'':p?'Service not currently offered.':'Service information unavailable. Contact the hotel.';}
  }
  for(const node of all('[data-property-services-list]')){
   node.replaceChildren();for(const s of listed){const item=document.createElement('li');const a=document.createElement('a');a.textContent=services[s];a.href=s==='dining'?'/dining.html':s==='event'?'/events.html':'/services.html?topic='+encodeURIComponent(s)+'#request-service';item.append(a);node.append(item);}node.hidden=listed.size===0;
  }
  for(const select of all('#service-topic,#c-topic')){
   for(const option of Array.from(select.options)){
    const key=option.value==='events'?'event':option.value;const allowed=key==='services'?anyGuest:Object.hasOwn(services,key)?listed.has(key):true;
    option.disabled=!allowed;option.hidden=!allowed;
   }
   if(select.selectedOptions[0]?.disabled)select.value=select.id==='c-topic'?'general':'';
  }
  // A valid published property profile may replace generic title text, not the room name.
  const meta=document.querySelector('meta[name="description"]');if(meta){if(!originals.has(meta))originals.set(meta,meta.getAttribute('content')||'');meta.setAttribute('content',p?.description?p.description.slice(0,300):originals.get(meta));}const baseTitle=document.querySelector('title');if(baseTitle){const old=retain(baseTitle);document.title=p?old.replace(/\| Hotel$/, '| '+p.name):old;}
 }
 function marketOptions(data){
  if(!data.roomMarket)return null;
  const market=data.roomMarket,seen=new Set();
  if(!validMarket(market.key)||!Array.isArray(market.options)||market.options.length>678)return null;
  for(const option of market.options){
   if(!option||!validMarket(option.market)||!['NGN','USD'].includes(option.currency)||seen.has(option.market))return null;
   seen.add(option.market);
  }
  return market.options.find(option=>option.market===market.key&&option.currency===data.roomCurrency)?market.options:null;
 }
 function renderMarketControl(data,options){
  const root=document.querySelector('#roomCatalogStatus,#availabilityForm h2');
  if(!root||typeof root.before!=='function')return;
  let control=document.getElementById('room-market-control');
  if(!options||options.length<2){if(control)control.hidden=true;return;}
  if(!control){
   control=document.createElement('div');control.id='room-market-control';control.className='field room-market-control';
   const label=document.createElement('label');label.htmlFor='room-market-country';label.textContent='Room pricing country or region';
   const select=document.createElement('select');select.id='room-market-country';
   const status=document.createElement('span');status.setAttribute('role','status');status.className='muted';
   control.append(label,select,status);root.before(control);
   select.addEventListener('change',async()=>{
    if(changingMarket||select.disabled)return;
    changingMarket=true;select.disabled=true;status.textContent='Updating room prices…';
    window.dispatchEvent(new CustomEvent('hotel:market-changing'));
    try{await loadCatalog(select.value);status.textContent='Room prices updated.';}
    catch{status.textContent='Room prices could not be updated. Choose a market to try again.';select.selectedIndex=-1;}
    finally{changingMarket=false;select.disabled=false;}
   });
  }
  const select=control.querySelector('select');
  const regionNames=new Intl.DisplayNames(['en'],{type:'region'});
  select.replaceChildren(...options.map(option=>{
   const element=document.createElement('option');element.value=option.market;
   const label=option.market==='INTL'?'International':regionNames.of(option.market);
   element.textContent=label+' ('+option.currency+')';return element;
  }));
  select.value=data.roomMarket.key;control.hidden=false;
 }
 function loadCatalog(requestedMarket=savedMarket()){
  if(inFlight)return inFlight;
  inFlight=(async()=>{
   try{
    const url='/api/public-catalog'+(validMarket(requestedMarket)?'?'+new URLSearchParams({market:requestedMarket}):'');
    const response=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(12000)});if(!response.ok)throw Error('Catalog unavailable');const data=await response.json();const nextClock=clock(data);if(!nextClock||!validCurrency(data.currency)||(data.roomCurrency!==undefined&&!validCurrency(data.roomCurrency))||!Array.isArray(data.roomTypes))throw Error('Invalid catalog configuration');
    const options=marketOptions(data);
    if(data.roomMarket&&!options)throw Error('Invalid country pricing');
    if(requestedMarket)rememberMarket(data.roomMarket?.key);
    currentCatalog=data;hotelClock=nextClock;bookingMetadata=Object.freeze({
     propertyId:data.propertyId,currency:data.roomCurrency??data.currency,timeZone:data.timeZone,
     ...(data.roomMarket?{market:data.roomMarket.key}:{})
    });
    changingMarket=false;render(profile(data));renderMarketControl(data,options);window.dispatchEvent(new CustomEvent('hotel:property-updated',{detail:data}));return data;
   }catch(error){currentCatalog=null;hotelClock=null;bookingMetadata=null;render(null);window.dispatchEvent(new CustomEvent('hotel:property-unavailable'));throw error;}
   finally{inFlight=null;}
  })();return inFlight;
 }

 const api={profile,menuVisible,media,videoMedia,clock,day,localDate,date,shift,today,bookingContext,get current(){return currentProfile;},get catalogData(){return currentCatalog;}};
 window.HotelPropertyUI=Object.freeze(api);
 // Pure helpers are also exercised independently by regression tests.
 if(typeof document==='undefined'||!document.documentElement)return;
 const catalog=loadCatalog();catalog.catch(()=>{});
 window.HotelGuest={catalog,loadCatalog};
})();
