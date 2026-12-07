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
 window.HotelCatalogUI=Object.freeze({currency,validCatalog,money,photoUrl,room});
})();
