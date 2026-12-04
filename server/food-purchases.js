import {randomUUID} from 'node:crypto';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {hotelPaymentCallback} from './public-booking.js';
import {isNonProduction,paymentMode} from './payment-integrity.js';
import {observePayment} from './payment-observation.js';
import {readFoodOrder,settleFoodCharge} from './food-settlement.js';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const REF=/^food-[a-f0-9-]{36}$/;
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const reply=(res,status,body)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');return res.status(status).json(body)};
export function foodConfig(env){const db=supabaseAdminConfig(env);return db&&UUID.test(env.HOTEL_PROPERTY_ID||'')?{...db,property:env.HOTEL_PROPERTY_ID.toLowerCase()}:null}
export function foodReady(env){return !!(!isNonProduction(env)&&foodConfig(env)&&env.HOTEL_PAYMENTS_ENABLED==='true'&&(env.VERCEL_ENV!=='production'||env.HOTEL_REAL_PROPERTY_VERIFIED==='true')&&/^sk_live_[A-Za-z0-9]+$/.test(env.PAYSTACK_SECRET_KEY||'')&&hotelPaymentCallback(env))}
async function rest(db,path,request,options={}){const r=await request(db.url+'/rest/v1/'+path,{...options,headers:{...supabaseAdminHeaders(db),...options.headers},signal:AbortSignal.timeout(12000)});if(!r.ok)throw Error('Storage unavailable');
 // PostgREST returns an empty 201 for successful POSTs with return=minimal.
 // Do not attempt JSON parsing for writes that explicitly request no body.
 if(r.status===204||(['POST','PATCH','DELETE'].includes(options.method)&&/\breturn=minimal\b/.test(options.headers?.Prefer||'')))return null;
 return r.json()}
export async function findFood(db,ref,request){
 if(typeof ref!=='string'||!REF.test(ref))return null;
 return readFoodOrder(db.url,supabaseAdminHeaders(db),db.property,ref,request);
}
export function matchesFood(row,tx){return !!(row&&tx?.reference===row.reference&&tx.status==='success'&&tx.domain==='live'&&tx.currency==='NGN'&&Number.isSafeInteger(tx.amount)&&tx.amount>0&&tx.amount===row.amount_minor)}
export async function recordFoodPayment(db,charge,request,options={}){
 return settleFoodCharge(db.url,supabaseAdminHeaders(db),db.property,charge,request,options);
}
export async function handleFood(req,res,env=process.env,request=fetch){
 const db=foodConfig(env),enabled=foodReady(env);
 if(req.method==='GET')return reply(res,200,{checkoutAvailable:enabled});
 if(req.method!=='POST')return reply(res,405,{error:'Method not allowed'});
 if(!enabled)return reply(res,503,{error:'Online ordering is temporarily unavailable.'});
 const b=req.body;if(!b||typeof b!=='object'||Array.isArray(b)||JSON.stringify(b).length>4096||!UUID.test(b.itemId||'')||!Number.isInteger(b.quantity)||b.quantity<1||b.quantity>20||!['room','table'].includes(b.deliveryKind)||typeof b.deliveryLabel!=='string'||! /^[A-Za-z0-9 .-]{1,40}$/.test(b.deliveryLabel.trim())||typeof b.email!=='string'||b.email.length>254||!EMAIL.test(b.email))return reply(res,422,{error:'Check item, quantity, email and delivery location.'});
 let stage='menu_lookup',providerStatus=null,providerResult=null;
 try{
 const p=encodeURIComponent(db.property),id=encodeURIComponent(b.itemId);
 const rows=await rest(db,'menu_items?property_id=eq.'+p+'&id=eq.'+id+'&active=eq.true&select=id,name,price_minor&limit=1',request);const item=rows?.[0];
 if(!item||!Number.isSafeInteger(item.price_minor)||item.price_minor<10000)return reply(res,409,{error:'This item is unavailable.'});
 const amount=item.price_minor*b.quantity;if(!Number.isSafeInteger(amount)||amount>100000000)return reply(res,422,{error:'Order total exceeds the online limit.'});
 if(b.quotedAmount!==amount)return reply(res,409,{error:'The price changed. Refresh the menu before paying.'});
 const reference='food-'+randomUUID();
 const row={reference,property_id:db.property,menu_item_id:item.id,item_name:item.name,quantity:b.quantity,unit_minor:item.price_minor,guest_email:b.email.trim().toLowerCase(),delivery_kind:b.deliveryKind,delivery_label:b.deliveryLabel.trim()};
 stage='order_storage';
 await rest(db,'hotel_food_purchases',request,{method:'POST',headers:{Prefer:'return=minimal'},body:JSON.stringify(row)});
 const callback=new URL(hotelPaymentCallback(env));callback.pathname='/food-receipt.html';
 stage='provider_request';
 const upstream=await request('https://api.paystack.co/transaction/initialize',{method:'POST',headers:{Authorization:'Bearer '+env.PAYSTACK_SECRET_KEY,'Content-Type':'application/json'},body:JSON.stringify({email:row.guest_email,amount:String(amount),currency:'NGN',reference,callback_url:callback.href}),signal:AbortSignal.timeout(12000)});
 providerStatus=upstream.status;
 stage='provider_response';
 const data=await upstream.json();
 if(!upstream.ok||data?.status!==true){
  providerResult='rejected';
  // Do not log provider messages: they can include customer data or credentials.
  throw Error('Invalid checkout');
 }
 if(data.data?.reference!==reference){providerResult='reference_mismatch';throw Error('Invalid checkout');}
 if(!/^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9]+\/?$/.test(data.data?.authorization_url||'')){providerResult='invalid_authorization_url';throw Error('Invalid checkout');}
 return reply(res,200,{reference,authorizationUrl:data.data.authorization_url});
 }catch(error){
  console.error('food_checkout_failed',JSON.stringify({stage,providerStatus,providerResult,timeout:error?.name==='TimeoutError'}));
  return reply(res,503,{error:'Could not start checkout. Please try again.'});
 }
}
export async function handleFoodReceipt(req,res,env=process.env,request=fetch){
 if(req.method!=='GET')return reply(res,405,{error:'Method not allowed'});
 const ref=req.query?.reference,db=foodConfig(env);
 if(typeof ref!=='string'||!REF.test(ref))return reply(res,422,{error:'Invalid reference'});
 if(!db||isNonProduction(env)||paymentMode(env.PAYSTACK_SECRET_KEY)!=='live')return reply(res,503,{error:'Payment verification unavailable'});
 try{
  const order=await findFood(db,ref,request);if(!order)return reply(res,404,{error:'Receipt not found'});
  const verified=await request('https://api.paystack.co/transaction/verify/'+encodeURIComponent(ref),{method:'GET',headers:{Authorization:'Bearer '+env.PAYSTACK_SECRET_KEY,Accept:'application/json'},signal:AbortSignal.timeout(10000)});
  const observed=await observePayment(verified,ref,env.PAYSTACK_SECRET_KEY);
  if(observed.state!=='verified')return reply(res,200,{paymentStatus:observed.state});
  const settlement=await recordFoodPayment(db,observed.charge,request);
  if(settlement.state!=='settled')return reply(res,200,{paymentStatus:'review'});
  const row=settlement.order;
  const {default:QRCode}=await import('qrcode');
  const qr=await QRCode.toDataURL(ref,{width:240,margin:2,errorCorrectionLevel:'M'});
  return reply(res,200,{paymentStatus:'verified',receipt:{reference:ref,itemLabel:row.item_name,quantity:row.quantity,amountMinor:row.amount_minor,currency:'NGN',paidAt:row.paid_at,qr}});
 }catch(error){console.error('food_verify_failed',JSON.stringify({timeout:error?.name==='TimeoutError',network:error instanceof TypeError}));return reply(res,503,{error:'Receipt verification unavailable'})}
}
