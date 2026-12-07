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
 function photoPreview(url,caption){
  const link=document.createElement('a');
  link.href=url;
  link.className='catalog-photo-preview';
  link.setAttribute('aria-label','Enlarge photo: '+caption);
  const image=document.createElement('img');
  image.src=url;
  image.alt=caption;
  image.loading='lazy';
  image.decoding='async';
  image.addEventListener('error',()=>{
   const message=document.createElement('p');
   message.className='room-detail-no-photo';
   message.textContent='Photo unavailable';
   link.replaceWith(message);
  },{once:true});
  link.append(image);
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
   fullImage.src=url;
   dialog.append(close,fullImage);
   dialog.addEventListener('close',()=>{dialog.remove();link.focus();},{once:true});
   document.body.append(dialog);
   dialog.showModal();
   close.focus();
  });
  return link;
 }
 window.HotelCatalogUI=Object.freeze({currency,validCatalog,money,photoUrl,room,photoPreview});
})();
