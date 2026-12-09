import {createHash} from 'node:crypto';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {consumePublicRoomRateLimit} from './public-rate-limits.js';
import {hotelPaymentCallback} from './public-booking.js';
import {isNonProduction,paymentMode} from './payment-integrity.js';
import {observePayment} from './payment-observation.js';
import {readTerminalAction,wasRedeemed} from './payment-terminal-action.js';
import {readFoodOrder,settleFoodCharge} from './food-settlement.js';
import {receiptQrFields} from './receipt-qr.js';
import {receiptIdentityFields} from './worthkind-identity.js';
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const REF=/^food-[a-f0-9-]{36}$/;
const ATTEMPT=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function foodReference(property,attempt){
 const hash=createHash('sha256').update('hotel-os:food-checkout:v1:'+property+':'+attempt.toLowerCase()).digest('hex');
 return 'food-'+hash.slice(0,8)+'-'+hash.slice(8,12)+'-8'+hash.slice(13,16)+'-a'+hash.slice(17,20)+'-'+hash.slice(20,32);
}
function foodRecovery(reference){
 return {reference,recoveryRequired:true,receiptUrl:'/food-receipt.html?reference='+encodeURIComponent(reference),
  error:'A payment attempt may already exist. Check its status before starting another order.'};
}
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
export async function recordFoodPayment(db,charge,request){
 return settleFoodCharge(db.url,supabaseAdminHeaders(db),db.property,charge,request);
}
export async function handleFood(req,res,env=process.env,request=fetch){
 const db=foodConfig(env),enabled=foodReady(env);
 if(req.method==='GET')return reply(res,200,{checkoutAvailable:enabled});
 if(req.method!=='POST')return reply(res,405,{error:'Method not allowed'});
 if(!enabled)return reply(res,503,{error:'Online ordering is temporarily unavailable.'});
 const b=req.body;if(!b||typeof b!=='object'||Array.isArray(b)||JSON.stringify(b).length>4096||!UUID.test(b.itemId||'')||!Number.isInteger(b.quantity)||b.quantity<1||b.quantity>20||!['room','table'].includes(b.deliveryKind)||typeof b.deliveryLabel!=='string'||! /^[A-Za-z0-9 .-]{1,40}$/.test(b.deliveryLabel.trim())||typeof b.email!=='string'||b.email.length>254||!EMAIL.test(b.email))return reply(res,422,{error:'Check item, quantity, email and delivery location.'});
 if(typeof b.checkoutAttemptId!=='string'||!ATTEMPT.test(b.checkoutAttemptId))return reply(res,422,{error:'Refresh the menu to start a secure checkout.'});
 try{
  const quota=await consumePublicRoomRateLimit(db,req,'checkout',env,request);
  if(quota.limited){res.setHeader('Retry-After',String(quota.retryAfter));return reply(res,429,{error:'Too many checkout requests. Please try again later.'});}
  if(!quota.allowed)return reply(res,503,{error:'Secure checkout is temporarily unavailable. No charge has been made by this request.'});
 }catch{return reply(res,503,{error:'Secure checkout is temporarily unavailable. No charge has been made by this request.'});}
 const reference=foodReference(db.property,b.checkoutAttemptId);
 let stage='menu_lookup',providerStatus=null,providerResult=null;
 try{
 const p=encodeURIComponent(db.property),id=encodeURIComponent(b.itemId);
 const rows=await rest(db,'menu_items?property_id=eq.'+p+'&id=eq.'+id+'&active=eq.true&select=id,name,price_minor&limit=1',request);const item=rows?.[0];
 if(!item||!Number.isSafeInteger(item.price_minor)||item.price_minor<10000)return reply(res,409,{error:'This item is unavailable.'});
 const amount=item.price_minor*b.quantity;if(!Number.isSafeInteger(amount)||amount>100000000)return reply(res,422,{error:'Order total exceeds the online limit.'});
 if(b.quotedAmount!==amount)return reply(res,409,{error:'The price changed. Refresh the menu before paying.'});
 const row={reference,property_id:db.property,menu_item_id:item.id,item_name:item.name,quantity:b.quantity,unit_minor:item.price_minor,guest_email:b.email.trim().toLowerCase(),delivery_kind:b.deliveryKind,delivery_label:b.deliveryLabel.trim()};
 stage='order_storage';
 // A unique reference makes the insert the sole authority to initialize payment.
 const saved=await request(db.url+'/rest/v1/hotel_food_purchases',{
  method:'POST',headers:{...supabaseAdminHeaders(db),Prefer:'return=minimal'},
  body:JSON.stringify(row),signal:AbortSignal.timeout(12000)
 });
 if(saved.status===409)return reply(res,409,foodRecovery(reference));
 if(![201,204].includes(saved.status))throw Error('Order storage unavailable');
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
  return reply(res,503,stage==='menu_lookup'?{error:'The menu is temporarily unavailable. Please retry.'}:foodRecovery(reference));
 }
}
export async function handleFoodReceipt(req,res,env=process.env,request=fetch,renderQr){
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
  const qrFields=await receiptQrFields(ref,renderQr);
  Object.assign(qrFields,await receiptIdentityFields({env,tenantId:db.property?.toLowerCase(),type:'food',recordId:row.reference?.slice(5)},request));
  return reply(res,200,{paymentStatus:'verified',receipt:{reference:ref,itemLabel:row.item_name,quantity:row.quantity,amountMinor:row.amount_minor,currency:'NGN',paidAt:row.paid_at,...qrFields}});
 }catch(error){console.error('food_verify_failed',JSON.stringify({timeout:error?.name==='TimeoutError',network:error instanceof TypeError}));return reply(res,503,{error:'Receipt verification unavailable'})}
}


export async function handleFoodProgress(req,res,env=process.env,request=fetch){
 if(req.method!=='GET')return reply(res,405,{error:'Method not allowed'});
 const reference=req.query?.reference,db=foodConfig(env);
 if(typeof reference!=='string'||!REF.test(reference))return reply(res,422,{error:'Invalid reference'});
 if(!db)return reply(res,503,{error:'Order progress temporarily unavailable.'});
 try{
  const q=new URLSearchParams({property_id:'eq.'+db.property,reference:'eq.'+reference,
   paid_at:'not.is.null',select:'property_id,reference,preparation_status,handoff_status,delivery_kind',limit:'2'});
  const rows=await rest(db,'hotel_food_purchases?'+q,request);
  if(!Array.isArray(rows)||rows.length>1)throw Error('Invalid order progress');
  if(!rows.length)return reply(res,404,{error:'Order progress is not available.'});
  const row=rows[0];
  if(row.property_id!==db.property||row.reference!==reference||!['received','preparing','exception','ready'].includes(row.preparation_status)||!['waiting','in_progress','exception','delivered'].includes(row.handoff_status)||!['room','table'].includes(row.delivery_kind))
   throw Error('Invalid order scope');
  const ctx={base:db.url,headers:supabaseAdminHeaders(db),property:db.property,request};
  const terminal=await readTerminalAction(ctx,reference);
  if(terminal?.action==='payment.refund.dispatch_claimed')return reply(res,200,{status:'review'});
  const delivered=await wasRedeemed(ctx,reference);
  const status=delivered?'delivered':row.handoff_status==='delivered'?'review':row.preparation_status==='exception'?'preparation_issue':row.handoff_status==='exception'?'delivery_issue':row.handoff_status==='in_progress'?(row.delivery_kind==='room'?'on_the_way':'being_served'):row.preparation_status;
  return reply(res,200,{status});
 }catch{return reply(res,503,{error:'Order progress temporarily unavailable.'});}
}
