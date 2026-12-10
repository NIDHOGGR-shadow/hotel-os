import {detectedRoomCountry,marketPricingEnabled,validMarketCatalog,validRoomMarket} from './room-market.js';
import {roomCurrency,supportsRoomCurrency} from './room-currency.js';
import {projectPublicProfile} from './public-property-profile.js';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
// Public, read-only room catalog. Uses the same authoritative room_types rates as checkout.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function reply(res,code,data){res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');return res.status(code).json(data);}
function catalogImageUrl(base,property,kind,id,path){
  if(typeof path!=='string'||!UUID.test(id))return null;
  const prefix=property+'/'+kind+'/'+id+'/';
  const filename=path.slice(prefix.length);
  if(!path.startsWith(prefix)||!/^[-0-9a-f]{36}\.(?:jpg|jpeg|png|webp)$/i.test(filename))return null;
  return base+'/storage/v1/object/public/hotel-media/'+path.split('/').map(encodeURIComponent).join('/');
}
export async function handlePublicCatalog(req,res,env=process.env,request=fetch){
  if(req.method!=='GET'){res.setHeader('Allow','GET');return reply(res,405,{error:'Method not allowed'});}
  const admin=supabaseAdminConfig(env),base=admin?.url,key=admin?.key;
  const property=env.HOTEL_PROPERTY_ID;
  if(!base||!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base)||!key||key.length<20||!UUID.test(property||''))
    return reply(res,503,{error:'Hotel inventory has not been connected to a property. Rooms cannot be booked yet.'});
  const headers=supabaseAdminHeaders(admin);
  async function loadPublishedProfile(){
    const url=base+'/rest/v1/hotel_public_profiles?property_id=eq.'+encodeURIComponent(property)+'&published=eq.true&limit=2&select=property_id,content,published,version';
    const options={headers,signal:AbortSignal.timeout(10000)};
    try{
      const response=await request(url+',amenity_details',options);
      if(response.ok)return await response.json();
      if(response.status!==400)return null;
      const error=await response.json().catch(()=>null);
      if(error?.code!=='42703')return null;
      const legacy=await request(url,options);
      return legacy.ok?await legacy.json():null;
    }catch{return null;}
  }
  try{
    const usesMarkets=marketPricingEnabled(env);
    const requestedMarket=req.query?.market;
    if(usesMarkets&&requestedMarket!==undefined&&!validRoomMarket(requestedMarket))
      return reply(res,422,{error:'Choose an available country or region.'});
    const onlineCurrency=usesMarkets?'NGN':roomCurrency(env);
    if(!supportsRoomCurrency(onlineCurrency))return reply(res,503,{error:'Room pricing is temporarily unavailable.'});
    const rateColumn=onlineCurrency==='USD'?'nightly_rate_usd_minor':'nightly_rate_minor';
    const url=base+'/rest/v1/room_types?property_id=eq.'+encodeURIComponent(property)+'&active=eq.true&select=id,name,capacity,'+rateColumn+',image_path,rooms(count)&rooms.active=eq.true&order='+rateColumn+'.asc,name.asc&limit=100';
    const [response,propertyResult,menuResult,photoResult,profileResult,featureResult,reviewResult,marketResult]=await Promise.all([
      request(url,{headers,signal:AbortSignal.timeout(10000)}),
      request(base+'/rest/v1/properties?id=eq.'+encodeURIComponent(property)+'&select=id,timezone,currency&limit=2',{headers,signal:AbortSignal.timeout(10000)}).then(async response=>response.ok?response.json():[]).catch(()=>[]),
      request(base+'/rest/v1/menu_items?property_id=eq.'+encodeURIComponent(property)+'&active=eq.true&select=id,name,category,description,price_minor,image_path&order=category.asc,name.asc&limit=200',{headers,signal:AbortSignal.timeout(10000)}).then(async response=>response.ok?response.json():null).catch(()=>null),
      request(base+'/rest/v1/catalog_photos?property_id=eq.'+encodeURIComponent(property)+'&select=kind,entity_id,path,caption,position&order=position.asc&limit=1000',{headers,signal:AbortSignal.timeout(10000)}).then(async response=>response.ok?response.json():[]).catch(()=>[]),
      loadPublishedProfile(),
      request(base+'/rest/v1/property_features?property_id=eq.'+encodeURIComponent(property)+'&feature=in.(restaurant,housekeeping)&select=property_id,feature,enabled&limit=2',{headers,signal:AbortSignal.timeout(10000)}).then(async response=>response.ok?response.json():null).catch(()=>null),
      request(base+'/rest/v1/rpc/hotel_list_public_reviews',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({p_property:property}),signal:AbortSignal.timeout(10000)}).then(async response=>response.ok?response.json():null).catch(()=>null),
      usesMarkets?request(base+'/rest/v1/rpc/hotel_public_room_market',{
       method:'POST',headers:{...headers,'Content-Type':'application/json'},
       body:JSON.stringify({p_property:property,p_requested:requestedMarket??null,p_country:detectedRoomCountry(req,env)}),
       signal:AbortSignal.timeout(10000)
      }).then(async result=>result.ok?result.json():null):null
    ]);
    if(usesMarkets&&!validMarketCatalog(marketResult))return reply(res,503,{error:'Room pricing is temporarily unavailable.'});
    if(!response.ok)return reply(res,503,{error:'Hotel room catalog temporarily unavailable.'});
    const rooms=await response.json();
    if(!Array.isArray(rooms))return reply(res,503,{error:'Unexpected catalog data.'});
    const metadata=Array.isArray(propertyResult)&&propertyResult.length===1?propertyResult[0]:null;
    if(metadata?.id!==property||typeof metadata.timezone!=='string'||!Intl.supportedValuesOf('currency').includes(metadata.currency))return reply(res,503,{error:'Hotel currency or time zone configuration is unavailable.'});
    const {timezone:timeZone,currency}=metadata;
    let today;
    try{
      const parts=new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
      const part=type=>parts.find(value=>value.type===type)?.value;
      today=part('year')+'-'+part('month')+'-'+part('day');
    }catch{return reply(res,503,{error:'Hotel time zone configuration is invalid.'});}
    const verifiedPhotos=Array.isArray(photoResult)?photoResult.filter(row=>
      row&&['room-types','menu-items'].includes(row.kind)&&UUID.test(row.entity_id||'')&&
      typeof row.path==='string'&&typeof row.caption==='string'&&row.caption.length<=120&&
      Number.isInteger(row.position)&&row.position>0
    ): [];
    const galleryFor=(kind,id)=>verifiedPhotos
      .filter(row=>row.kind===kind&&row.entity_id===id)
      .sort((a,b)=>a.position-b.position)
      .slice(0,7)
      .map(row=>({url:catalogImageUrl(base,property,kind,id,row.path),caption:row.caption}))
      .filter(photo=>photo.url!==null);
    const menu=Array.isArray(menuResult)?menuResult.filter(item=>UUID.test(item.id||'')&&typeof item.name==='string'&&item.name.length<=140&&typeof item.category==='string'&&item.category.length<=60&&typeof item.description==='string'&&item.description.length<=360&&Number.isSafeInteger(item.price_minor)&&item.price_minor>0).map(item=>({id:item.id,name:item.name,category:item.category,description:item.description,priceMinor:item.price_minor,imageUrl:catalogImageUrl(base,property,'menu-items',item.id,item.image_path),gallery:galleryFor('menu-items',item.id)})):null;
    const reviews=Array.isArray(reviewResult)&&reviewResult.length<=20&&reviewResult.every(r=>r&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5&&typeof r.comment==='string'&&r.comment.length>=10&&r.comment.length<=1500&&/^\d{4}-\d{2}-\d{2}$/.test(r.publishedOn||''))?reviewResult.map(({rating,comment,publishedOn})=>({rating,comment,publishedOn})):null;
    const referenceMenuEnabled=env.HOTEL_REFERENCE_MEDIA_ENABLED==='true'&&Array.isArray(profileResult)&&profileResult.length===0&&Array.isArray(featureResult)&&featureResult.filter(f=>f?.feature==='restaurant'&&f.property_id===property).length===1&&featureResult.some(f=>f?.property_id===property&&f.feature==='restaurant'&&f.enabled===true)&&Array.isArray(menu)&&menu.length>0;
    const roomPrice=room=>usesMarkets?marketResult.rates[room.id]:room[rateColumn];
    const roomMarket=usesMarkets?{key:marketResult.market,options:marketResult.options}:null;
    const roomTypes=rooms.filter(r=>UUID.test(r.id||'')&&typeof r.name==='string'&&r.name.length<=140
      &&Number.isSafeInteger(roomPrice(r))&&roomPrice(r)>0&&Number.isInteger(r.capacity)&&r.capacity>=1)
      .map(r=>({id:r.id,name:r.name,capacity:r.capacity,nightlyRateMinor:roomPrice(r),
        roomCount:Number.isSafeInteger(r.rooms?.[0]?.count)?r.rooms[0].count:0,
        imageUrl:catalogImageUrl(base,property,'room-types',r.id,r.image_path),gallery:galleryFor('room-types',r.id)}))
      .filter(r=>r.roomCount>0);
    if(usesMarkets)roomTypes.sort((a,b)=>a.nightlyRateMinor-b.nightlyRateMinor||a.name.localeCompare(b.name));
    const publicProfile=projectPublicProfile(profileResult,base,property,featureResult,new Set(roomTypes.map(room=>room.id)));
    return reply(res,200,{propertyId:property,reviews,referenceMenuEnabled,publicProfile,
      referenceMediaEnabled:env.HOTEL_REFERENCE_MEDIA_ENABLED==='true'&&Array.isArray(profileResult),currency,
      ...(roomMarket?{roomCurrency:marketResult.currency,roomMarket}:onlineCurrency==='USD'?{roomCurrency:onlineCurrency}:{}),
      today,timeZone,menu,roomTypes});
  }catch{return reply(res,503,{error:'Could not reach the hotel database.'});}
}
