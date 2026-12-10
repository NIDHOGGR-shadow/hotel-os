import {randomUUID} from 'node:crypto';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {consumePublicRoomRateLimit} from './public-rate-limits.js';
import {checkoutAttempt,allocateCheckoutAttempt,findCheckoutAttempt,recoveryResponse} from './checkout-attempt.js';
import {isNonProduction} from './payment-integrity.js';
import {detectedRoomCountry,marketPricingEnabled,marketQuoteParams,validRoomMarket} from './room-market.js';
import {roomCurrency,supportsRoomCurrency} from './room-currency.js';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ISO_DAY=86400000;
const MAX_CHECKOUT_BYTES=8192;
const MAX_ROOM_CHARGE_MINOR=100000000000; // Match hotel_create_checkout.
function reply(res,status,body){res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');return res.status(status).json(body);}
function baseConfig(env){
 const admin=supabaseAdminConfig(env);
 const property=env.HOTEL_PROPERTY_ID;
 if(!admin||!UUID.test(property||''))return null;
 return {...admin,property};
}
const headers=admin=>supabaseAdminHeaders(admin);
async function rpc(db,name,params,request){
 const response=await request(db.url+'/rest/v1/rpc/'+name,{
 method:'POST',headers:headers(db),body:JSON.stringify(params),signal:AbortSignal.timeout(12000)});
 if(!response.ok){
  const body=await response.json().catch(()=>({}));
  const unavailable=body?.message==='No available room for these dates',changed=body?.message==='Room price changed',invalidDate=body?.code==='22023'&&body?.message==='Invalid hotel-local stay dates',unsupportedCurrency=body?.code==='22023'&&body?.message==='Unsupported property currency';
  const e=new Error(unavailable?'This room is no longer available for the selected dates.':changed?'Room price changed. Check availability again.':invalidDate?'Arrival is before today at the hotel. Choose new dates.':unsupportedCurrency?'Online booking is not available in this hotel currency. Contact the hotel.':"The hotel booking records are temporarily unavailable.");
  e.code=unavailable||changed?409:invalidDate||unsupportedCurrency?422:503;throw e;
 }
 return response.json();
}
function parsedDate(s){if(typeof s!=='string'||!DATE.test(s))return NaN;const n=Date.parse(s+'T00:00:00Z');return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===s?n:NaN;}
function stay(body,now=Date.now()){
 const a=parsedDate(body?.checkIn),b=parsedDate(body?.checkOut);
 // Reject only dates already past in every time zone (UTC-12 is the earliest).
 const earliestToday=Date.parse(new Date(now-12*3600000).toISOString().slice(0,10)+'T00:00:00Z');
 const rawGuests=body?.guests;
 const guests=typeof rawGuests==='number'?rawGuests:
  typeof rawGuests==='string'&&/^[1-8]$/.test(rawGuests)?Number(rawGuests):NaN;
 if(!Number.isFinite(a)||!Number.isFinite(b)||a<earliestToday||b<=a||(b-a)>30*ISO_DAY||!Number.isInteger(guests)||guests<1||guests>8)return null;
 return {checkIn:body.checkIn,checkOut:body.checkOut,guests};
}
function checkoutData(body,now){
 const span=stay(body,now),roomTypeId=body?.roomTypeId,guestName=body?.guestName,guestEmail=body?.guestEmail,guestPhone=body?.guestPhone??'';
 if(!span||typeof roomTypeId!=='string'||!UUID.test(roomTypeId)||typeof guestName!=='string'||guestName.trim().length<2||guestName.trim().length>140||
 typeof guestEmail!=='string'||guestEmail.length>254||!EMAIL.test(guestEmail)||typeof guestPhone!=='string'||guestPhone.length>25||!/^[+\d\s()\-]*$/.test(guestPhone))return null;
 return {...span,roomTypeId,guestName:guestName.trim(),guestEmail:guestEmail.trim().toLowerCase(),guestPhone:guestPhone.trim()};
}
function checkoutObject(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('BAD_BODY');
 return value;
}
function checkoutJson(raw){
 const bytes=Buffer.isBuffer(raw)?raw:Buffer.from(raw,'utf8');
 if(bytes.length>MAX_CHECKOUT_BYTES)throw new Error('BAD_BODY');
 return checkoutObject(JSON.parse(bytes.toString('utf8')));
}
async function bodyOf(req){
 if(Buffer.isBuffer(req.body)||typeof req.body==='string')return checkoutJson(req.body);
 if(req.body!==undefined){
  const value=checkoutObject(req.body);
  if(Buffer.byteLength(JSON.stringify(value),'utf8')>MAX_CHECKOUT_BYTES)throw new Error('BAD_BODY');
  return value;
 }
 const chunks=[];let size=0;
 for await(const chunk of req){
  const bytes=Buffer.from(chunk);size+=bytes.length;
  if(size>MAX_CHECKOUT_BYTES)throw new Error('BAD_BODY');chunks.push(bytes);
 }
 return checkoutJson(Buffer.concat(chunks));
}
function checkoutAmount(value){
 if(typeof value!=='number'&&!(typeof value==='string'&&/^[1-9]\d*$/.test(value)))return null;
 const amount=Number(value);
 return Number.isSafeInteger(amount)&&amount>0&&amount<=MAX_ROOM_CHARGE_MINOR?amount:null;
}
function paystackKey(env){return /^sk_(test|live)_[A-Za-z0-9]+$/.test(env.PAYSTACK_SECRET_KEY||'')?env.PAYSTACK_SECRET_KEY:null;}
/** The callback is display-only: only verified server-side webhooks confirm reservations.
 * Keep the legacy production URL for compatibility, but never use it for non-production.
 * Never derive it from request Host/Origin headers or client checkout fields.
 */
export function hotelPaymentCallback(env){
 const base=env.HOTEL_PUBLIC_BASE_URL;
 if(base===undefined||base==='')return isNonProduction(env)?null:'https://hotel-os-livid.vercel.app/payment-callback.html';
 if(typeof base!=='string'||base!==base.trim())return null;
 try{
  const url=new URL(base);
  if(url.protocol!=='https:'||url.username||url.password||url.port||url.pathname!=='/'||url.search||url.hash||
     !/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(url.hostname)||!url.hostname.includes('.'))return null;
  const productionHost=String(env.VERCEL_PROJECT_PRODUCTION_URL||'').trim().toLowerCase().replace(/\.$/,'');
  const callbackHost=url.hostname.toLowerCase().replace(/\.$/,'');
  if(isNonProduction(env)&&(callbackHost==='hotel-os-livid.vercel.app'||callbackHost===productionHost))return null;
  return url.origin+'/payment-callback.html';
 }catch{return null;}
}

export async function handlePublicAvailability(req,res,env=process.env,request=fetch,now=Date.now()){
 if(req.method!=='GET'){res.setHeader('Allow','GET');return reply(res,405,{error:'Method not allowed'});}
 const db=baseConfig(env);if(!db)return reply(res,503,{error:'Hotel availability is not connected to a property yet.'});
 const span=stay(req.query,now);
 if(!span)return reply(res,422,{error:'Choose valid dates and guest count.'});
 try{
  const quota=await consumePublicRoomRateLimit(db,req,'availability',env,request);
  if(quota.limited){res.setHeader('Retry-After',String(quota.retryAfter));return reply(res,429,{error:'Too many availability requests. Please try again later.'});}
  if(!quota.allowed)return reply(res,503,{error:'Unable to check live room availability at the moment.'});
  const dateParams={p_property:db.property,p_check_in:span.checkIn,p_check_out:span.checkOut,p_guests:span.guests};
  if(marketPricingEnabled(env)){
   const market=req.query?.market;
   if(market!==undefined&&!validRoomMarket(market))return reply(res,422,{error:'Choose an available country or region.'});
   const quote=await rpc(db,'hotel_public_room_market_availability',{
    ...dateParams,p_market:market??null,p_country:detectedRoomCountry(req,env)
   },request);
   const rooms=validatedPublicRooms(quote?.rooms);
   if(!rooms||!validRoomMarket(quote?.market)||!supportsRoomCurrency(quote?.currency)||(market!==undefined&&quote.market!==market))
    return reply(res,503,{error:'Hotel inventory unavailable.'});
   return reply(res,200,{rooms,currency:quote.currency,market:quote.market});
  }
  const currency=roomCurrency(env);
  if(!supportsRoomCurrency(currency))return reply(res,503,{error:'Room pricing is temporarily unavailable.'});
  const availability=currency==='USD'?'hotel_public_usd_availability':'hotel_public_availability';
  const rows=await rpc(db,availability,dateParams,request);
  const rooms=validatedPublicRooms(rows);
  if(!rooms)return reply(res,503,{error:'Hotel inventory unavailable.'});
  return reply(res,200,{rooms,...(currency==='USD'?{currency}:{})});
 }catch(error){return reply(res,[409,422].includes(error?.code)?error.code:503,{error:[409,422].includes(error?.code)?error.message:'Unable to check live room availability at the moment.'});}
}
function validatedPublicRooms(rows){
 if(!Array.isArray(rows)||rows.length>100)return null;
 const ids=new Set(),clean=[];
 for(const room of rows){
  if(!room||typeof room!=='object'||Array.isArray(room)||
    typeof room.id!=='string'||!UUID.test(room.id)||
    typeof room.name!=='string'||room.name.trim().length<1||room.name.trim().length>140||
    !Number.isSafeInteger(room.capacity)||room.capacity<1||room.capacity>30||
    !Number.isSafeInteger(room.nightly_rate_minor)||room.nightly_rate_minor<=0||
    !Number.isSafeInteger(room.available_rooms)||room.available_rooms<0||
    ids.has(room.id.toLowerCase()))return null;
  ids.add(room.id.toLowerCase());
  clean.push({id:room.id,name:room.name.trim(),capacity:room.capacity,
   nightlyRateMinor:room.nightly_rate_minor,availableRooms:room.available_rooms});
 }
 return clean;
}
function checkoutAttribution(body){
 const incoming=body?.attribution;
 if(!incoming||incoming.consent!==true||typeof incoming!=='object'||Array.isArray(incoming))return null;
 const fields={source:100,medium:100,campaign:160,campaign_id:80,content:160,term:160};
 const result={};
 for(const [key,max] of Object.entries(fields)){
  const value=incoming[key];
  if(typeof value!=='string'||value.includes('@'))continue;
  const clean=value.trim().replace(/[^A-Za-z0-9 _.-]/g,'').slice(0,max);
  if(clean)result[key]=clean;
 }
 return Object.keys(result).length?result:null;
}
function checkoutReadiness(env){
 const db=baseConfig(env),key=paystackKey(env),callback=hotelPaymentCallback(env);
 if(!db||!key||!callback||env.HOTEL_PAYMENTS_ENABLED!=='true')
  return {ready:false,reason:'not_configured'};
 if(isNonProduction(env)&&key.startsWith('sk_live_'))return {ready:false,reason:'live_key_outside_production'};
 // Never accept test money as payment for real inventory on production.
 if(env.VERCEL_ENV==='production'&&!key.startsWith('sk_live_'))
  return {ready:false,reason:'requires_live_key'};
 // The generic HOTEL demo property cannot accept live money unless a human
 // explicitly verifies its identity, rates, operating policy and inventory.
 if(env.VERCEL_ENV==='production'&&env.HOTEL_REAL_PROPERTY_VERIFIED!=='true')
  return {ready:false,reason:'property_not_verified'};
 return {ready:true,db,key,callback};
}
export async function handlePaystackCheckout(req,res,env=process.env,request=fetch,now=Date.now()){
 if(req.method!=='POST'&&req.method!=='GET'){res.setHeader('Allow','GET, POST');return reply(res,405,{error:'Method not allowed'});}
 const usesMarkets=marketPricingEnabled(env);
 const defaultCurrency=roomCurrency(env);
 const marketCurrencies=env.HOTEL_PAYSTACK_USD_ENABLED==='true'?['NGN','USD']:['NGN'];
 const readiness=checkoutReadiness(env);
 if(!usesMarkets&&!supportsRoomCurrency(defaultCurrency))return reply(res,503,{error:'Room pricing is temporarily unavailable.'});
 if(req.method==='GET')
  return reply(res,200,{checkoutAvailable:readiness.ready,...(usesMarkets?{currencies:readiness.ready?marketCurrencies:[]}:defaultCurrency==='USD'?{currency:defaultCurrency}:{}),
   message:readiness.ready?
    'Secure checkout is configured for this property. Payment remains subject to Paystack verification.':
    'Room browsing is available. Online payment checkout is not enabled for this property yet.'});
 if(!readiness.ready){
  const error=readiness.reason==='requires_live_key'?
   'Real room checkout is unavailable until live payment processing is configured. No charge has been made.':
   'Online payments are not ready for this property yet. No charge has been made.';
  return reply(res,503,{error});
 }
 const {db,key,callback}=readiness;
 let body;
 try{body=await bodyOf(req);}catch{return reply(res,400,{error:'Invalid checkout request.'});}
 const market=usesMarkets?marketQuoteParams(body):null;
 if((usesMarkets&&!market)||(!usesMarkets&&body.quotedMarket!==undefined))
  return reply(res,422,{error:'Check room availability again before paying.'});
 const currency=market?.p_quoted_currency??defaultCurrency;
 if(usesMarkets&&!marketCurrencies.includes(currency))return reply(res,503,{error:'Online payment is unavailable in this currency.'});
 const input=checkoutData(body,now);
 const attribution=checkoutAttribution(body);
 if(!input)return reply(res,422,{error:'Please check your stay dates, room and contact details.'});
 const attempt=checkoutAttempt(body,db.property,(parsedDate(input.checkOut)-parsedDate(input.checkIn))/ISO_DAY);
 if(!attempt||(currency==='USD'&&body.quotedCurrency!=='USD')||
    (body.quotedCurrency!==undefined&&body.quotedCurrency!==currency))return reply(res,422,{error:'Invalid checkout attempt or room quote.'});
 // Real money must always use the durable, quoted attempt contract. Legacy
 // callers may not create a fresh financial reference on a blind retry.
 if(attempt.legacy&&(usesMarkets||currency==='USD'||key.startsWith('sk_live_')))return reply(res,422,{error:'Refresh the booking page and check availability again before paying.'});
 try{
  const quota=await consumePublicRoomRateLimit(db,req,'checkout',env,request);
  if(quota.limited){res.setHeader('Retry-After',String(quota.retryAfter));return reply(res,429,{error:'Too many checkout requests. Please try again later.'});}
  if(!quota.allowed)return reply(res,503,{error:'Secure checkout is temporarily unavailable. No charge has been made by this request.'});
 }catch{return reply(res,503,{error:'Secure checkout is temporarily unavailable. No charge has been made by this request.'});}
 const ref=attempt.legacy?'hotel-'+randomUUID():attempt.reference;
 let allocated;
 try{
  const params={
   p_property:db.property,p_room_type:input.roomTypeId,p_check_in:input.checkIn,
   p_check_out:input.checkOut,p_guests:input.guests,p_name:input.guestName,
   p_email:input.guestEmail,p_phone:input.guestPhone,p_reference:ref
  };
  let rows;
  if(attempt.legacy)rows=await rpc(db,'hotel_create_checkout',params,request);
  else{
   const quoteFunction=market?'hotel_create_market_quoted_checkout':currency==='USD'?'hotel_create_usd_quoted_checkout':undefined;
   const reservation=await allocateCheckoutAttempt(db,attempt,{...params,...market},request,rpc,quoteFunction);
   if(reservation.status!==200)return reply(res,reservation.status,reservation.body);
   rows=reservation.rows;
  }
  allocated=Array.isArray(rows)&&rows.length===1?rows[0]:null;
  const amount=checkoutAmount(allocated?.amount_minor);
  if(!allocated||allocated.reference!==ref||amount===null||allocated.currency!==currency||(!attempt.legacy&&amount!==attempt.amountMinor))
   throw new Error('Invalid authoritative room quote');
  const charge=await request('https://api.paystack.co/transaction/initialize',{
   method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/json'},
   body:JSON.stringify({email:input.guestEmail,amount:String(amount),currency,reference:ref,callback_url:callback}),
   signal:AbortSignal.timeout(12000)
  });
  if(!charge.ok)throw new Error('Paystack checkout unavailable');
  const data=await charge.json();
  const url=data?.data?.authorization_url;
  if(data?.status!==true||data?.data?.reference!==ref||typeof url!=='string'||!/^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9]+\/?$/.test(url))
   throw new Error('Untrusted Paystack checkout response');
  const recorded=await request(db.url+'/rest/v1/hotel_checkout_sessions?reference=eq.'+encodeURIComponent(ref)+
   '&property_id=eq.'+encodeURIComponent(db.property)+'&status=eq.pending&expires_at=gt.now&select=reference,status',{
   method:'PATCH',headers:{...headers(db),Prefer:'return=representation'},body:JSON.stringify({status:'initialized'}),signal:AbortSignal.timeout(10000)
  });
  if(!recorded.ok)throw new Error('Could not save payment initiation');
  const initialized=await recorded.json();
  if(!Array.isArray(initialized)||initialized.length!==1||initialized[0]?.reference!==ref||initialized[0]?.status!=='initialized')
   throw new Error('Checkout state changed before initialization was recorded');
  // Save approved campaign metadata against a server-generated checkout reference.
  // A marketing DB error must never interrupt an otherwise valid customer payment.
  if(attribution){
   try{
    await request(db.url+'/rest/v1/hotel_booking_attribution?on_conflict=reference',{
     method:'POST',
     headers:{...headers(db),Prefer:'resolution=ignore-duplicates,return=minimal'},
     body:JSON.stringify({reference:ref,property_id:db.property,...attribution}),
     signal:AbortSignal.timeout(2500)
    });
   }catch{}
  }
  return reply(res,200,{authorizationUrl:url,reference:ref,...(currency==='USD'||market?{currency,amountMinor:amount}:{}),...(market?{market:market.p_market}:{})});
 }catch(error){
  // Holds expire automatically after 60 minutes. Never attempt to release a hold after an
  // ambiguous network failure: Paystack might still complete the payment.
  if(!attempt.legacy){
   try{
    const existing=await findCheckoutAttempt(db,ref,request);
    if(existing)return reply(res,409,recoveryResponse(ref,existing.status,existing.payment_provider));
   }catch{/* The outcome remains unknown if storage is unavailable. */}
   return reply(res,503,recoveryResponse(ref));
  }
  return reply(res,[409,422].includes(error.code)?error.code:503,{error:[409,422].includes(error.code)?error.message:'Unable to start secure checkout. No new checkout link has been issued.'});
 }
}
