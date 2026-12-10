import {randomUUID} from 'node:crypto';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {consumePublicRoomRateLimit} from './public-rate-limits.js';
import {checkoutAttempt,allocateCheckoutAttempt,recoveryResponse} from './checkout-attempt.js';
import {marketPricingEnabled,marketQuoteParams} from './room-market.js';
import {hotelPaymentCallback} from './public-booking.js';
import {stripeMode,stripeRequest,stripeCheckoutForm,validStripeCheckoutResponse} from './stripe-payments.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY=86400000,MAX_AMOUNT=100000000000,MAX_BODY=8192;
const reply=(res,status,body)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');return res.status(status).json(body)};
const dbHeaders=db=>supabaseAdminHeaders(db);
const stripeRecovery=(reference,state)=>({...recoveryResponse(reference,state),paymentStatusUrl:'/payment-callback.html?reference='+encodeURIComponent(reference)+'&provider=stripe'});

function config(env){
 const db=supabaseAdminConfig(env),mode=stripeMode(env.STRIPE_SECRET_KEY),callback=hotelPaymentCallback(env);
 if(!db||!UUID.test(env.HOTEL_PROPERTY_ID||'')||!mode||!env.HOTEL_PUBLIC_BASE_URL||!callback||
   !/^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET||'')||
   env.HOTEL_STRIPE_CHECKOUT_ENABLED!=='true'||env.HOTEL_PAYMENTS_ENABLED!=='true')return null;
 if(env.VERCEL_ENV!=='production'&&mode==='live')return null;
 if(env.VERCEL_ENV==='production'&&mode!=='live')return null;
 if(new URL(callback).hostname==='hotel-os-livid.vercel.app')return null;
 if(env.VERCEL_ENV==='production'&&env.HOTEL_REAL_PROPERTY_VERIFIED!=='true')return null;
 return {...db,property:env.HOTEL_PROPERTY_ID,mode,key:env.STRIPE_SECRET_KEY,callback};
}

function jsonObject(value){if(!value||typeof value!=='object'||Array.isArray(value))throw Error('bad request');return value;}
async function bodyOf(req){
 let value=req.body;
 if(Buffer.isBuffer(value)||typeof value==='string'){
  const bytes=Buffer.isBuffer(value)?value:Buffer.from(value,'utf8');
  if(bytes.length>MAX_BODY)throw Error('large request');value=JSON.parse(bytes.toString('utf8'));
 }else if(value===undefined){
  const chunks=[];let length=0;
  for await(const chunk of req){const bytes=Buffer.from(chunk);length+=bytes.length;if(length>MAX_BODY)throw Error('large request');chunks.push(bytes);}
  value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 }
 value=jsonObject(value);
 if(Buffer.byteLength(JSON.stringify(value),'utf8')>MAX_BODY)throw Error('large request');
 return value;
}
function day(value){if(typeof value!=='string'||!DATE.test(value))return NaN;const t=Date.parse(value+'T00:00:00Z');return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===value?t:NaN;}
function validate(body,now){
 const start=day(body.checkIn),end=day(body.checkOut),earliestToday=Date.parse(new Date(now-12*3600000).toISOString().slice(0,10)+'T00:00:00Z');
 const guests=typeof body.guests==='number'?body.guests:typeof body.guests==='string'&&/^[1-8]$/.test(body.guests)?Number(body.guests):NaN;
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<earliestToday||end<=start||end-start>30*DAY||!Number.isInteger(guests)||guests<1||guests>8||
  !UUID.test(body.roomTypeId||'')||typeof body.guestName!=='string'||body.guestName.trim().length<2||body.guestName.trim().length>140||
  typeof body.guestEmail!=='string'||body.guestEmail.length>254||!EMAIL.test(body.guestEmail)||typeof(body.guestPhone??'')!=='string'||
  (body.guestPhone??'').length>25||! /^[+\d\s()\-]*$/.test(body.guestPhone??''))return null;
 return {checkIn:body.checkIn,checkOut:body.checkOut,guests,roomTypeId:body.roomTypeId,
  guestName:body.guestName.trim(),guestEmail:body.guestEmail.trim().toLowerCase(),guestPhone:(body.guestPhone??'').trim()};
}
function validAmount(value){if(typeof value!=='number'&&!(typeof value==='string'&&/^[1-9]\d*$/.test(value)))return null;const n=Number(value);return Number.isSafeInteger(n)&&n>0&&n<=MAX_AMOUNT?n:null;}
async function rpc(db,name,params,request){
 const r=await request(db.url+'/rest/v1/rpc/'+name,{method:'POST',headers:dbHeaders(db),body:JSON.stringify(params),signal:AbortSignal.timeout(12000)});
 if(!r.ok){const error=await r.json().catch(()=>({}));const priceChanged=error?.message==='Room price changed';const invalidDate=error?.code==='22023'&&error?.message==='Invalid hotel-local stay dates';throw Object.assign(Error(invalidDate?'Arrival is before today at the hotel. Choose new dates.':priceChanged?'Room price changed. Check availability again.':'Checkout allocation unavailable'),{code:invalidDate?422:priceChanged||error?.message==='No available room for these dates'?409:503});}
 return r.json();
}

export async function handleStripeCheckout(req,res,env=process.env,request=fetch,now=Date.now()){
 if(req.method!=='GET'&&req.method!=='POST'){res.setHeader('Allow','GET, POST');return reply(res,405,{error:'Method not allowed'});}
 const db=config(env);
 const usesMarkets=marketPricingEnabled(env);
 if(!usesMarkets&&env.HOTEL_ROOM_CURRENCY==='USD'){
  if(req.method==='GET')return reply(res,200,{checkoutAvailable:false});
  return reply(res,503,{error:'This payment method is unavailable for this room quote.'});
 }
 if(req.method==='GET')return reply(res,200,{checkoutAvailable:!!db,...(usesMarkets?{currencies:db?['NGN']:[]}:{}),
  message:db?'International card checkout is available through Stripe. The hotel price remains in NGN.':'Stripe checkout is not enabled; Paystack remains the Nigerian NGN route.'});
 if(!db)return reply(res,503,{error:'Stripe checkout is not enabled for this property. No charge has been made.'});
 let body;try{body=await bodyOf(req);}catch{return reply(res,400,{error:'Invalid checkout request.'});}
 const market=usesMarkets?marketQuoteParams(body):null;
 if((usesMarkets&&market?.p_quoted_currency!=='NGN')||(!usesMarkets&&body.quotedMarket!==undefined))
  return reply(res,422,{error:'This payment method is unavailable for this room quote.'});
 const input=validate(body,now);
 if(!input)return reply(res,422,{error:'Please check your stay dates, room and contact details.'});
 const attempt=checkoutAttempt(body,db.property,(day(input.checkOut)-day(input.checkIn))/DAY);
 if(!attempt||attempt.legacy)return reply(res,422,{error:'Refresh availability and start a secure checkout before paying.'});
 try{
  const quota=await consumePublicRoomRateLimit(db,req,'checkout',env,request);
  if(quota.limited){res.setHeader('Retry-After',String(quota.retryAfter));return reply(res,429,{error:'Too many checkout requests. Please try again later.'});}
  if(!quota.allowed)return reply(res,503,{error:'Secure checkout is temporarily unavailable. No charge has been made by this request.'});
 }catch{return reply(res,503,{error:'Secure checkout is temporarily unavailable. No charge has been made by this request.'});}
 const reference=attempt.reference;
 const params={p_property:db.property,p_room_type:input.roomTypeId,p_check_in:input.checkIn,p_check_out:input.checkOut,
  p_guests:input.guests,p_name:input.guestName,p_email:input.guestEmail,p_phone:input.guestPhone,p_reference:reference};
 try{
  const allocated=await allocateCheckoutAttempt(db,attempt,{...params,...market},request,rpc,market?'hotel_create_market_quoted_checkout':undefined);
  if(allocated.status!==200)return reply(res,allocated.status,allocated.body);
  const rows=allocated.rows,quote=Array.isArray(rows)&&rows.length===1?rows[0]:null,amount=validAmount(quote?.amount_minor);
  if(!quote||quote.reference!==reference||quote.currency!=='NGN'||amount!==attempt.amountMinor)throw Error('Invalid hotel quote');
  const claim=await request(db.url+'/rest/v1/hotel_checkout_sessions?reference=eq.'+encodeURIComponent(reference)+
   '&property_id=eq.'+encodeURIComponent(db.property)+'&status=eq.pending&payment_provider=is.null&select=reference,payment_provider',{
   method:'PATCH',headers:{...dbHeaders(db),Prefer:'return=representation'},body:JSON.stringify({payment_provider:'stripe'}),signal:AbortSignal.timeout(10000)
  });
  const claimed=claim.ok?await claim.json().catch(()=>null):null;
  if(!Array.isArray(claimed)||claimed.length!==1||claimed[0]?.reference!==reference||claimed[0]?.payment_provider!=='stripe')
   return reply(res,409,{error:'This checkout is already assigned to a payment provider. Check its status before continuing.'});
  const form=stripeCheckoutForm({reference,amountMinor:amount,email:input.guestEmail,callback:db.callback,expiresAt:Math.floor(now/1000)+55*60});
  const session=await stripeRequest('checkout/sessions',db.key,request,{method:'POST',headers:{
   'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'hotel-room-'+reference
  },body:form});
  if(!validStripeCheckoutResponse(session,reference,db.mode)||session.amount_total!==amount)throw Error('Invalid Stripe response');
  const saved=await request(db.url+'/rest/v1/hotel_checkout_sessions?reference=eq.'+encodeURIComponent(reference)+
   '&property_id=eq.'+encodeURIComponent(db.property)+'&status=eq.pending&payment_provider=eq.stripe&select=reference,status,provider_session_id',{
   method:'PATCH',headers:{...dbHeaders(db),Prefer:'return=representation'},body:JSON.stringify({status:'initialized',provider_session_id:session.id}),signal:AbortSignal.timeout(10000)
  });
  const persisted=saved.ok?await saved.json().catch(()=>null):null;
  if(!Array.isArray(persisted)||persisted.length!==1||persisted[0]?.reference!==reference||persisted[0]?.status!=='initialized'||persisted[0]?.provider_session_id!==session.id)
   throw Error('Stripe session not durably recorded');
  return reply(res,200,{authorizationUrl:session.url,reference,provider:'stripe',...(market?{market:market.p_market,currency:quote.currency,amountMinor:amount}:{})});
 }catch{
  try{await request(db.url+'/rest/v1/hotel_checkout_sessions?reference=eq.'+encodeURIComponent(reference)+
   '&property_id=eq.'+encodeURIComponent(db.property)+'&payment_provider=eq.stripe&status=in.(pending,initialized)',{
   method:'PATCH',headers:{...dbHeaders(db),Prefer:'return=minimal'},body:JSON.stringify({status:'manual_review'}),signal:AbortSignal.timeout(5000)
  });}catch{}
  return reply(res,503,stripeRecovery(reference,'manual_review'));
 }
}
