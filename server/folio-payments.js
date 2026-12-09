import {createHash} from 'node:crypto';
import {checkoutReference} from './checkout-attempt.js';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {consumePublicRoomRateLimit} from './public-rate-limits.js';
import {hotelPaymentCallback} from './public-booking.js';
import {stripeMode,stripeRequest,retrieveStripeSession,stripeChargeEvidence} from './stripe-payments.js';
import {stripeAdjustmentList,summarizeStripeAdjustments,stripeLiveVerification} from './stripe-audit.js';
import {stripeCaptureIsUnadjusted} from './stripe-settlement-evidence.js';
import {config,resolveStaff} from './staff-reconciliation.js';

const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const UUID4=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
export const FOLIO_REF=/^folio-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const STATES=new Set(['pending','initialized','verified','expired','manual_review']);
const CATEGORIES=new Set(['laundry','spa','retail','cosmetics','transport','event','recreation','facility_appointment','other_service']);
const FINANCE=new Set(['owner','manager','accountant']);
const amount=x=>Number.isSafeInteger(x)&&x>0&&x<=100000000000;
const reply=(res,status,body)=>{res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');return res.status(status).json(body)};
function object(value){return value&&typeof value==='object'&&!Array.isArray(value)}
function readBody(req){
 let b=req.body;if(typeof b==='string'){if(b.length>4096)return null;try{b=JSON.parse(b)}catch{return null}}
 return object(b)&&Buffer.byteLength(JSON.stringify(b),'utf8')<=4096?b:null;
}
export function folioPaymentReference(property,booking,attempt){
 if(!UUID.test(property||'')||!/^hotel-[a-f0-9-]{36}$/.test(booking||'')||typeof attempt!=='string'||!UUID4.test(attempt))return null;
 const h=createHash('sha256').update('hotel-os:folio-payment:v1:'+property.toLowerCase()+':'+booking+':'+attempt.toLowerCase()).digest('hex').slice(0,32);
 return 'folio-'+h.slice(0,8)+'-'+h.slice(8,12)+'-8'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20);
}
function dbConfig(env){
 const db=supabaseAdminConfig(env),property=typeof env.HOTEL_PROPERTY_ID==='string'?env.HOTEL_PROPERTY_ID.toLowerCase():null;
 return db&&UUID.test(property||'')?{...db,property}:null;
}
function providerMode(env){
 const mode=stripeMode(env.STRIPE_SECRET_KEY);
 if(!mode||env.VERCEL_ENV==='production'&&(mode!=='live'||env.HOTEL_REAL_PROPERTY_VERIFIED!=='true')||
    env.VERCEL_ENV!=='production'&&mode==='live')return null;
 return mode;
}
function initiationEnabled(env){
 const mode=providerMode(env),callback=hotelPaymentCallback(env);
 return !!(mode&&callback&&env.HOTEL_PUBLIC_BASE_URL&&new URL(callback).hostname!=='hotel-os-livid.vercel.app'&&
  env.HOTEL_PAYMENTS_ENABLED==='true'&&env.HOTEL_STRIPE_CHECKOUT_ENABLED==='true'&&env.HOTEL_STRIPE_FOLIO_ENABLED==='true'&&
  /^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET||''));
}
async function rpc(db,name,params,request,headers=supabaseAdminHeaders(db)){
 const r=await request(db.url+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(params),redirect:'error',signal:AbortSignal.timeout(12000)});
 const data=await r.json().catch(()=>null);
 if(!r.ok)throw Object.assign(Error('Folio operation unavailable'),{dbCode:data?.code});
 return data;
}
async function rows(db,table,filters,request){
 const response=await request(db.url+'/rest/v1/'+table+'?'+new URLSearchParams(filters),{method:'GET',headers:supabaseAdminHeaders(db),redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('Folio records unavailable');
 const result=await response.json();if(!Array.isArray(result)||result.some(x=>!object(x)))throw Error('Invalid folio records');return result;
}
function validAttempt(a,property,reference,mode){
 return object(a)&&a.property_id===property&&a.reference===reference&&FOLIO_REF.test(reference)&&UUID.test(a.folio_id||'')&&
  amount(a.amount_minor)&&a.currency==='NGN'&&['live','test'].includes(a.environment)&&(!mode||a.environment===mode)&&
  STATES.has(a.status)&&typeof a.expires_at==='string'&&Number.isFinite(Date.parse(a.expires_at))&&
  (a.stripe_session_id==null?a.status==='pending':typeof a.stripe_session_id==='string'&&new RegExp('^cs_'+a.environment+'_[A-Za-z0-9]+$').test(a.stripe_session_id));
}
function project(a,status=a.status){return {reference:a.reference,amountMinor:a.amount_minor,currency:a.currency,status,paymentProvider:'stripe',recoveryRequired:['pending','initialized','manual_review'].includes(status)}}
function sessionMatches(session,a){
 return object(session)&&session.object==='checkout.session'&&session.mode==='payment'&&
  typeof session.id==='string'&&new RegExp('^cs_'+a.environment+'_[A-Za-z0-9]+$').test(session.id)&&
  (!a.stripe_session_id||a.stripe_session_id===session.id)&&session.client_reference_id===a.reference&&
  session.metadata?.hotel_reference===a.reference&&session.metadata?.hotel_payment_kind==='folio'&&session.metadata?.hotel_property_id===a.property_id&&
  session.amount_total===a.amount_minor&&session.currency?.toUpperCase()===a.currency&&session.livemode===(a.environment==='live')&&
  Number.isSafeInteger(session.expires_at)&&session.expires_at===Math.floor(Date.parse(a.expires_at)/1000);
}
export function folioStripeForm(a,callback){
 if(!validAttempt(a,a?.property_id,a?.reference)||typeof callback!=='string')throw Error('Invalid folio checkout');
 const success=new URL(callback);success.pathname='/stay.html';success.search='';success.hash='';
 success.searchParams.set('folio_payment',a.reference);
 const cancel=new URL(success);cancel.searchParams.set('cancelled','1');
 return new URLSearchParams({'mode':'payment','payment_method_types[0]':'card',
  'line_items[0][price_data][currency]':a.currency.toLowerCase(),'line_items[0][price_data][unit_amount]':String(a.amount_minor),
  'line_items[0][price_data][product_data][name]':'Hotel folio balance','line_items[0][quantity]':'1',
  client_reference_id:a.reference,'metadata[hotel_reference]':a.reference,'metadata[hotel_payment_kind]':'folio',
  'metadata[hotel_property_id]':a.property_id,'payment_intent_data[metadata][hotel_reference]':a.reference,
  'payment_intent_data[metadata][hotel_payment_kind]':'folio','payment_intent_data[metadata][hotel_property_id]':a.property_id,
  'payment_intent_data[capture_method]':'automatic',success_url:success.href,cancel_url:cancel.href,
  expires_at:String(Math.floor(Date.parse(a.expires_at)/1000))});
}
function checkoutUrl(session){
 try{const url=new URL(session.url);return session.status==='open'&&url.origin==='https://checkout.stripe.com'&&!url.username&&!url.password&&
  /^\/c\/pay\/[A-Za-z0-9_-]+$/.test(url.pathname)&&url.search.length<2048&&url.hash.length<4096?url.href:null}catch{return null}
}
async function bind(db,a,session,request){
 if(!sessionMatches(session,a))throw Error('Provider session conflicts with folio');
 const bound=await rpc(db,'hotel_bind_folio_stripe_session',{p_property:db.property,p_reference:a.reference,p_session:session.id},request);
 if(!validAttempt(bound,db.property,a.reference,a.environment)||bound.stripe_session_id!==session.id||bound.amount_minor!==a.amount_minor||bound.folio_id!==a.folio_id)throw Error('Stripe session not durably bound');
 return bound;
}
async function currentCapture(session,a,env,request){
 if(!sessionMatches(session,a))throw Error('Provider session conflicts with folio');
 const evidence=stripeChargeEvidence(session,{reference:a.reference,amountMinor:a.amount_minor,currency:a.currency,environment:a.environment});
 if(!evidence||session.payment_intent?.metadata?.hotel_payment_kind!=='folio'||session.payment_intent?.metadata?.hotel_property_id!==dbProperty(a))return null;
 const charge=session.payment_intent.latest_charge,live=a.environment==='live';
 let adjustments=null,unadjusted=false,refundRows=null,disputeRows=null;
 try{
  const [refunds,disputes]=await Promise.all([stripeAdjustmentList('refunds',evidence.stripe_payment_intent_id,env.STRIPE_SECRET_KEY,request),stripeAdjustmentList('disputes',evidence.stripe_payment_intent_id,env.STRIPE_SECRET_KEY,request)]);
  const summary=summarizeStripeAdjustments(refunds,disputes,{intent:evidence.stripe_payment_intent_id,charge:charge.id,currency:a.currency,amountMinor:a.amount_minor,live});
  if(!Number.isSafeInteger(charge.amount_refunded)||charge.amount_refunded!==summary.refunds.processedMinor||
    charge.refunded!==(charge.amount_refunded===a.amount_minor)||typeof charge.disputed!=='boolean'||(charge.disputed&&summary.disputes.count===0))throw Error('Adjustment history mismatch');
  adjustments=summary;
  refundRows=refunds;disputeRows=disputes;
  unadjusted=stripeCaptureIsUnadjusted(session)&&summary.refunds.count===0&&summary.disputes.count===0;
 }catch{}
 return {evidence,chargeId:charge.id,adjustments,unadjusted,refundRows,disputeRows};
}
function dbProperty(a){return a.property_id}
const PI=/^pi_[A-Za-z0-9]+$/,REFUND=/^re_[A-Za-z0-9]+$/;
const OWNER=new Set(['owner']);
const providerId=value=>typeof value==='string'?value:value?.id;
const refundExecutionEnabled=env=>stripeLiveVerification(env)&&env.HOTEL_REFUND_EXECUTION_ENABLED==='true'&&
 env.HOTEL_STRIPE_REFUND_EXECUTION_ENABLED==='true'&&env.HOTEL_FOLIO_REFUND_EXECUTION_ENABLED==='true';
async function syncFolioAdjustments(db,a,capture,request){
 if(a.environment!=='live'||!capture.adjustments||!Array.isArray(capture.refundRows)||!Array.isArray(capture.disputeRows))return null;
 const projectRows=rows=>rows.map(row=>({id:row.id,status:row.status,amountMinor:row.amount})).sort((x,y)=>x.id<y.id?-1:x.id>y.id?1:0);
 const result=await rpc(db,'hotel_sync_folio_adjustments',{p_property:db.property,p_reference:a.reference,
  p_intent:capture.evidence.stripe_payment_intent_id,p_charge:capture.chargeId,p_refunds:projectRows(capture.refundRows),
  p_disputes:projectRows(capture.disputeRows),p_refunded_minor:capture.adjustments.refunds.processedMinor},request);
 if(!object(result)||!['review','unchanged'].includes(result.state)||result.refundedMinor!==capture.adjustments.refunds.processedMinor)
  throw Error('Adjustment accounting not acknowledged');
 return result;
}
async function refundClaim(db,a,request){
 const list=await rows(db,'hotel_folio_refund_claims',{property_id:'eq.'+db.property,reference:'eq.'+a.reference,limit:'2'},request);
 if(list.length>1)throw Error('Conflicting refund claims');
 const claim=list[0]??null;
 if(claim&&(!UUID.test(claim.id||'')||claim.reference!==a.reference||claim.property_id!==db.property||claim.folio_id!==a.folio_id||
    !amount(claim.amount_minor)||claim.amount_minor>a.amount_minor||claim.currency!==a.currency||!UUID.test(claim.owner_id||'')||
    typeof claim.reason!=='string'))throw Error('Invalid refund approval record');
 return claim;
}
function claimOutcome(claim,capture){
 const result={reference:claim.reference,refundRequestId:claim.id,amountMinor:claim.amount_minor,currency:claim.currency,paymentProvider:'stripe',state:'review'};
 if(!capture?.adjustments||!Array.isArray(capture.refundRows))return result;
 const matches=capture.refundRows.filter(r=>r?.metadata?.hotel_folio_refund_claim===claim.id);
 const row=matches.length===1?matches[0]:null;
 if(!row||!REFUND.test(row.id||'')||row.amount!==claim.amount_minor)return result;
 return {...result,state:'provider_recorded',providerRefundId:row.id,providerStatus:row.status};
}
async function matchedFolioCapture(db,a,env,request){
 if(!stripeLiveVerification(env)||a.environment!=='live'||!a.stripe_session_id)return null;
 const records=await rows(db,'hotel_folio_stripe_captures',{reference:'eq.'+a.reference,limit:'2'},request);
 const ledger=records.length===1?records[0]:null;
 if(!ledger||ledger.reference!==a.reference||ledger.stripe_session_id!==a.stripe_session_id||
    ledger.amount_minor!==a.amount_minor||ledger.currency!==a.currency||ledger.environment!=='live')return null;
 const session=await retrieveStripeSession(a.stripe_session_id,env.STRIPE_SECRET_KEY,request);
 const capture=await currentCapture(session,a,env,request);
 if(!capture||ledger.stripe_intent_id!==capture.evidence.stripe_payment_intent_id||
    ledger.stripe_charge_id!==capture.chargeId||Date.parse(ledger.captured_at)!==Date.parse(capture.evidence.paid_at))return null;
 return capture;
}
async function handleFolioRefund(req,res,db,staff,b,env,request){
 const keys=['action','reference','refundRequestId','amountMinor','reason','confirm'];
 if(b.action==='refund-status'){
  if(Object.keys(b).some(k=>!['action','reference'].includes(k))||typeof b.reference!=='string'||!FOLIO_REF.test(b.reference))
   return reply(res,422,{error:'Invalid refund status request'});
 }else if(Object.keys(b).some(k=>!keys.includes(k))||typeof b.reference!=='string'||!FOLIO_REF.test(b.reference)||
   !UUID4.test(b.refundRequestId||'')||!amount(b.amountMinor)||typeof b.reason!=='string'||b.reason.trim().length<10||b.reason.trim().length>500||
   b.confirm!=='REFUND '+b.reference+' '+b.amountMinor)return reply(res,422,{error:'Confirm the exact refund reference, reason and amount'});
 if(b.action==='refund'&&staff.role!=='owner')return reply(res,403,{error:'Only the property owner can authorize a refund'});
 const list=await rows(db,'hotel_folio_payment_attempts',{property_id:'eq.'+db.property,reference:'eq.'+b.reference,limit:'2'},request);
 if(list.length!==1||!validAttempt(list[0],db.property,b.reference,'live'))return reply(res,list.length?503:404,{error:'Folio payment unavailable'});
 const a=list[0],existing=await refundClaim(db,a,request);
 if(existing){
  if(b.action==='refund'&&(existing.id!==b.refundRequestId.toLowerCase()||existing.owner_id!==staff.userId||
     existing.amount_minor!==b.amountMinor||existing.reason!==b.reason.trim()))return reply(res,409,{error:'A refund claim already exists; check its status'});
  let capture=null,accounting=null;
  try{capture=await matchedFolioCapture(db,a,env,request);
   if(capture)accounting=await syncFolioAdjustments(db,a,capture,request);
  }catch{}
  return reply(res,200,{...claimOutcome(existing,capture),accounting});
 }
 if(b.action==='refund-status')return reply(res,404,{error:'No refund claim exists'});
 if(!refundExecutionEnabled(env))return reply(res,503,{error:'Folio refund execution is not enabled'});
 if(a.status!=='verified'||b.amountMinor>a.amount_minor)return reply(res,409,{error:'The original posted payment must be verified'});
 const capture=await matchedFolioCapture(db,a,env,request);
 if(!capture?.adjustments||!capture.unadjusted||capture.adjustments.refunds.count!==0||capture.adjustments.disputes.count!==0){
  if(capture?.adjustments)await syncFolioAdjustments(db,a,capture,request);
  return reply(res,409,{error:'Existing adjustments require review before any new refund'});
 }
 const confirmed=await resolveStaff(req,db,request,OWNER);
 if(!confirmed||confirmed.userId!==staff.userId)return reply(res,403,{error:'Owner authorization changed'});
 const claim=await rpc(db,'hotel_claim_folio_refund',{p_property:db.property,p_reference:a.reference,p_request:b.refundRequestId.toLowerCase(),
  p_owner:staff.userId,p_amount:b.amountMinor,p_reason:b.reason.trim()},request);
 if(!claim||claim.state!=='claimed'||claim.claimId!==b.refundRequestId.toLowerCase()){
  if(claim?.state==='existing')return reply(res,202,{reference:a.reference,refundRequestId:claim.claimId,state:'review',instruction:'Check existing refund status; no repeat dispatch'});
  return reply(res,409,{error:'Refund approval conflicts with the recorded ledger'});
 }
 // The immutable claim is acquired before contacting Stripe. No retries of an
 // ambiguous POST, even after Stripe's idempotency retention window expires.
 const result={reference:a.reference,refundRequestId:claim.claimId,amountMinor:b.amountMinor,currency:a.currency,paymentProvider:'stripe',state:'review'};
 try{
  const form=new URLSearchParams({payment_intent:capture.evidence.stripe_payment_intent_id,amount:String(b.amountMinor),
   'metadata[hotel_folio_refund_claim]':claim.claimId});
  const row=await stripeRequest('refunds',env.STRIPE_SECRET_KEY,request,{method:'POST',
   headers:{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'hotel-folio-refund-'+claim.claimId},body:form});
  if(row?.object!=='refund'||!REFUND.test(row.id||'')||providerId(row.payment_intent)!==capture.evidence.stripe_payment_intent_id||
     providerId(row.charge)!==capture.chargeId||row.amount!==b.amountMinor||row.currency?.toUpperCase()!==a.currency||
     row.metadata?.hotel_folio_refund_claim!==claim.claimId||!['succeeded','pending','requires_action','failed','canceled'].includes(row.status))
   return reply(res,202,result);
  // A create response alone is not authoritative journal evidence.
  let accounting=null;
  try{const fresh=await matchedFolioCapture(db,a,env,request);
   if(fresh)accounting=await syncFolioAdjustments(db,a,fresh,request);
  }catch{}
  return reply(res,202,{...result,state:'provider_recorded',providerRefundId:row.id,providerStatus:row.status,accounting});
 }catch{return reply(res,202,result)}
}
// Signed adjustment events are notifications only: independently retrieve the
// complete provider capture and adjustment lists before writing financial data.
export async function handleFolioStripeAdjustmentEvent({db,property,mode,candidate,eventType,env,request=fetch}){
 if(mode!=='live')return {received:true,processed:false};
 const expected=eventType.startsWith('refund.')?'refund':eventType.startsWith('charge.dispute.')?'dispute':eventType==='charge.refunded'?'charge':null;
 const intent=providerId(candidate?.payment_intent);
 if(!expected||candidate?.object!==expected||!PI.test(intent||''))return {received:true,processed:false};
 const ledgers=await rows(db,'hotel_folio_stripe_captures',{stripe_intent_id:'eq.'+intent,limit:'2'},request);
 if(ledgers.length===0)return {received:true,processed:false};
 if(ledgers.length!==1||ledgers[0].stripe_intent_id!==intent||!FOLIO_REF.test(ledgers[0].reference||''))throw Error('Ambiguous folio adjustment identity');
 const reference=ledgers[0].reference;
 const list=await rows(db,'hotel_folio_payment_attempts',{property_id:'eq.'+property,reference:'eq.'+reference,limit:'2'},request);
 if(list.length===0)return {received:true,processed:false};
 if(list.length!==1||!validAttempt(list[0],property,reference,'live'))throw Error('Invalid adjustment property scope');
 const a=list[0],capture=await matchedFolioCapture({...db,property},a,env,request);
 if(!capture?.adjustments)throw Error('Complete Stripe adjustments unavailable');
 const accounting=await syncFolioAdjustments({...db,property},a,capture,request);
 if(!accounting)throw Error('Adjustment accounting unavailable');
 return {received:true,processed:true,folioAdjustmentStatus:accounting.state};
}
async function settle(db,a,session,env,request){
 if(!sessionMatches(session,a))throw Error('Invalid provider response');
 if(session.payment_status!=='paid'){
  if(session.status==='expired'&&session.payment_status==='unpaid'){
   const status=await rpc(db,'hotel_expire_folio_payment',{p_property:db.property,p_reference:a.reference,p_session:session.id},request);
   if(!STATES.has(status))throw Error('Expiry not acknowledged');
   return project(a,status);
  }
  return project(a,a.status==='verified'?'manual_review':a.status);
 }
 const capture=await currentCapture(session,a,env,request);
 if(!capture)throw Error('Paid folio capture not independently verified');
 const {evidence,chargeId,unadjusted}=capture;
 const status=await rpc(db,'hotel_settle_folio_stripe',{p_property:db.property,p_reference:a.reference,p_session:session.id,
  p_intent:evidence.stripe_payment_intent_id,p_charge:chargeId,p_amount:a.amount_minor,p_currency:a.currency,p_environment:a.environment,
  p_captured:evidence.paid_at,p_unadjusted:unadjusted},request);
 if(!['verified','manual_review'].includes(status))throw Error('Folio settlement not acknowledged');
 const accounting=await syncFolioAdjustments(db,a,capture,request);
 return project(a,accounting?.state==='review'?'manual_review':status);
}
// POST only: original accountless checkout attempt is the existing guest
// credential; a transfer code or payment reference alone is not sufficient.
export async function handleFolioPayment(req,res,env=process.env,request=fetch,now=Date.now()){
 if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(res,405,{error:'Method not allowed'})}
 if(req.headers?.['sec-fetch-site']==='cross-site')return reply(res,403,{error:'Use the hotel website'});
 const origin=req.headers?.origin;
 if(origin){try{if(origin!==new URL(env.HOTEL_PUBLIC_BASE_URL).origin)return reply(res,403,{error:'Use the hotel website'})}catch{return reply(res,403,{error:'Use the hotel website'})}}
 if(typeof req.headers?.['content-type']!=='string'||req.headers['content-type'].split(';')[0].trim().toLowerCase()!=='application/json')return reply(res,415,{error:'JSON required'});
 const b=readBody(req),db=dbConfig(env);
 if(!db)return reply(res,503,{error:'Folio payments unavailable'});
 if(!b||!['quote','start','status'].includes(b.action)||!checkoutReference(db.property,b.checkoutAttemptId))return reply(res,422,{error:'Invalid folio request'});
 const booking=checkoutReference(db.property,b.checkoutAttemptId),mode=providerMode(env);
 const keys=b.action==='quote'?['action','checkoutAttemptId']:b.action==='start'?['action','checkoutAttemptId','paymentAttemptId','amountMinor']:['action','checkoutAttemptId','reference'];
 if(Object.keys(b).some(k=>!keys.includes(k)))return reply(res,422,{error:'Send one folio request'});
 try{
  if(b.action==='quote'){
   if(env.HOTEL_STRIPE_FOLIO_ENABLED!=='true')return reply(res,503,{error:'Online folio payment is not enabled'});
   const q=await rpc(db,'hotel_quote_folio_payment',{p_property:db.property,p_booking:booking},request);
   if(q===null)return reply(res,404,{error:'Folio unavailable'});
   if(!object(q)||q.currency!=='NGN'||typeof q.reviewRequired!=='boolean'||(q.amountMinor===null?!q.reviewRequired:!Number.isSafeInteger(q.amountMinor)||q.amountMinor<0||q.amountMinor>100000000000||q.reviewRequired)||
      (q.activeReference===null?q.activeStatus!==null:!FOLIO_REF.test(q.activeReference||'')||!['pending','initialized','manual_review'].includes(q.activeStatus)))throw Error('Invalid folio quote');
   return reply(res,200,{...q,checkoutAvailable:!q.reviewRequired&&q.amountMinor>0&&!q.activeReference&&initiationEnabled(env)});
  }
  if(!mode)return reply(res,503,{error:'Stripe payment verification unavailable'});
  if(b.action==='status'){
   if(typeof b.reference!=='string'||!FOLIO_REF.test(b.reference))return reply(res,422,{error:'Invalid payment reference'});
   const a=await rpc(db,'hotel_get_folio_payment',{p_property:db.property,p_booking:booking,p_reference:b.reference},request);
   if(a===null)return reply(res,404,{error:'Folio payment unavailable'});
   if(!validAttempt(a,db.property,b.reference,mode))throw Error('Invalid folio payment record');
   if(!a.stripe_session_id)return reply(res,200,project(a));
   const session=await retrieveStripeSession(a.stripe_session_id,env.STRIPE_SECRET_KEY,request);
   return reply(res,200,await settle(db,a,session,env,request));
  }
  const reference=folioPaymentReference(db.property,booking,b.paymentAttemptId);
  if(!reference||!amount(b.amountMinor))return reply(res,422,{error:'Confirm the quoted balance'});
  if(!initiationEnabled(env))return reply(res,503,{error:'Online folio payment is not enabled'});
  try{
   const quota=await consumePublicRoomRateLimit(db,req,'checkout',env,request);
   if(quota.limited){res.setHeader('Retry-After',String(quota.retryAfter));return reply(res,429,{error:'Too many checkout requests. Please try again later.'});}
   if(!quota.allowed)return reply(res,503,{error:'Secure checkout is temporarily unavailable. No new payment was initiated.'});
  }catch{return reply(res,503,{error:'Secure checkout is temporarily unavailable. No new payment was initiated.'});}
  let a=await rpc(db,'hotel_open_folio_payment',{p_property:db.property,p_booking:booking,p_reference:reference,p_amount:b.amountMinor,p_environment:mode},request);
  if(a===null)return reply(res,404,{error:'Folio unavailable'});
  if(['conflict','quote_changed','active_payment'].includes(a?.state))return reply(res,409,{error:'Balance or payment attempt changed. Check your folio before paying.',state:a.state});
  if(!validAttempt(a,db.property,reference,mode)||a.amount_minor!==b.amountMinor)throw Error('Invalid payment allocation');
  if(!['pending','initialized'].includes(a.status))return reply(res,409,project(a));
  let session;
  if(a.stripe_session_id)session=await retrieveStripeSession(a.stripe_session_id,env.STRIPE_SECRET_KEY,request);
  else{
   // Reuse exact parameters and key only while the original Stripe session can
   // still be created. Do not blindly retry an uncertain expired initialization.
   if(Date.parse(a.expires_at)-now<31*60000)return reply(res,409,project(a));
   session=await stripeRequest('checkout/sessions',env.STRIPE_SECRET_KEY,request,{method:'POST',
    headers:{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'hotel-folio-'+reference},
    body:folioStripeForm(a,hotelPaymentCallback(env))});
   a=await bind(db,a,session,request);
  }
  if(!sessionMatches(session,a))throw Error('Invalid session identity');
  const url=checkoutUrl(session);
  if(a.status!=='initialized'||!url||session.payment_status!=='unpaid'){
   return reply(res,409,await settle(db,a,session,env,request));
  }
  return reply(res,200,{...project(a),authorizationUrl:url});
 }catch{return reply(res,503,{error:'Folio payment may already exist. Check its status before retrying.',recoveryRequired:true})}
}
// Called only after the shared webhook validates its raw Stripe signature.
export async function handleFolioStripeEvent({db,property,mode,candidate,eventType,env,request=fetch}){
 if(!FOLIO_REF.test(candidate?.client_reference_id||'')||candidate.object!=='checkout.session'||
    candidate.metadata?.hotel_reference!==candidate.client_reference_id||candidate.metadata?.hotel_payment_kind!=='folio'||
    typeof candidate.metadata.hotel_property_id!=='string'||!UUID.test(candidate.metadata.hotel_property_id)||
    candidate.livemode!==(mode==='live'))throw Error('Invalid signed folio event');
 if(candidate.metadata.hotel_property_id!==property)return {received:true,processed:false};
 const reference=candidate.client_reference_id;
 const list=await rows(db,'hotel_folio_payment_attempts',{property_id:'eq.'+property,reference:'eq.'+reference,limit:'2'},request);
 if(list.length!==1||!validAttempt(list[0],property,reference,mode))throw Error('Scoped folio payment not found');
 let a=list[0];
 const session=await retrieveStripeSession(candidate.id,env.STRIPE_SECRET_KEY,request);
 if(!sessionMatches(session,a))throw Error('Signed provider session conflicts with folio');
 if(!a.stripe_session_id)a=await bind({...db,property},a,session,request);
 const result=await settle({...db,property},a,session,env,request);
 return {received:true,processed:result.status==='verified',folioPaymentStatus:result.status};
}
export async function handleStaffFolioPayment(req,res,env=process.env,request=fetch){
 if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return reply(res,405,{error:'Method not allowed'})}
 const db=config(env);
 if(!db)return reply(res,503,{error:'Finance access unavailable'});
 try{
  const staff=await resolveStaff(req,db,request,FINANCE);
  if(!staff)return reply(res,403,{error:'Finance access required'});
  if(req.method==='POST'){
   const b=readBody(req);
   if(b?.action==='refund'||b?.action==='refund-status')return await handleFolioRefund(req,res,db,staff,b,env,request);
   // Recover a lost initialization using an independently retrieved provider
   // session ID from finance, not a guessed payment amount or client claim.
   if(b?.action==='recover'){
    if(Object.keys(b).some(k=>!['action','reference','stripeSessionId'].includes(k))||typeof b.reference!=='string'||!FOLIO_REF.test(b.reference)||
       (b.stripeSessionId!==undefined&&(typeof b.stripeSessionId!=='string'||!/^cs_live_[A-Za-z0-9]+$/.test(b.stripeSessionId))))return reply(res,422,{error:'Invalid recovery request'});
    if(!stripeLiveVerification(env))return reply(res,503,{error:'Stripe verification unavailable'});
    const list=await rows(db,'hotel_folio_payment_attempts',{property_id:'eq.'+db.property,reference:'eq.'+b.reference,limit:'2'},request);
    if(list.length!==1||!validAttempt(list[0],db.property,b.reference,'live'))return reply(res,list.length?503:404,{error:'Folio payment unavailable'});
    let a=list[0];
    if(a.stripe_session_id&&b.stripeSessionId&&a.stripe_session_id!==b.stripeSessionId)return reply(res,409,{error:'Existing payment session cannot be replaced'});
    const id=a.stripe_session_id||b.stripeSessionId;
    if(!id)return reply(res,409,{error:'Find the exact Stripe session before attempting recovery'});
    const session=await retrieveStripeSession(id,env.STRIPE_SECRET_KEY,request);
    if(!sessionMatches(session,a))return reply(res,409,{error:'Stripe session does not belong to this payment'});
    // Recheck active staff membership after the network operation.
    const confirmed=await resolveStaff(req,db,request,FINANCE);
    if(!confirmed||confirmed.userId!==staff.userId)return reply(res,403,{error:'Finance access changed'});
    if(!a.stripe_session_id)a=await bind(db,a,session,request);
    return reply(res,200,await settle(db,a,session,env,request));
   }
   if(env.HOTEL_FOLIO_SERVICE_CHARGES_ENABLED!=='true')return reply(res,503,{error:'Service charging is not enabled'});
   if(!b||Object.keys(b).length!==5||!UUID.test(b.reservationId||'')||!UUID4.test(b.serviceOrderId||'')||
      !CATEGORIES.has(b.category)||!amount(b.amountMinor)||typeof b.approvalNote!=='string'||b.approvalNote.trim().length<10||b.approvalNote.trim().length>500)
    return reply(res,422,{error:'A real approved service order, stay and exact amount are required'});
   const token=req.headers?.authorization||req.headers?.Authorization;
   const posted=await rpc(db,'hotel_post_approved_service_charge',{p_property:db.property,p_reservation:b.reservationId,p_order:b.serviceOrderId,
    p_category:b.category,p_amount:b.amountMinor,p_approval:b.approvalNote.trim()},request,
    {apikey:db.publicKey,Authorization:token,'Content-Type':'application/json',Accept:'application/json'});
   if(posted!==b.serviceOrderId.toLowerCase())throw Error('Service charge not acknowledged');
   return reply(res,200,{posted:true,serviceOrderId:posted,amountMinor:b.amountMinor,currency:'NGN'});
  }
  const ref=req.query?.reference;
  if(ref!==undefined&&(typeof ref!=='string'||!FOLIO_REF.test(ref)))return reply(res,422,{error:'Invalid folio payment reference'});
  const filters={property_id:'eq.'+db.property,order:'created_at.desc,reference',limit:ref?'2':'101'};
  if(ref)filters.reference='eq.'+ref;
  const list=await rows(db,'hotel_folio_payment_attempts',filters,request);
  if(list.some(a=>!validAttempt(a,db.property,a.reference)))throw Error('Invalid scoped folio data');
  if(!ref)return reply(res,200,{records:list.slice(0,100).map(a=>({...project(a),folioId:a.folio_id,createdAt:a.created_at})),hasMore:list.length>100,basis:'recorded_attempt_state'});
  if(list.length!==1)return reply(res,list.length?503:404,{error:'Folio payment unavailable'});
  const a=list[0],captureRows=await rows(db,'hotel_folio_stripe_captures',{reference:'eq.'+ref,limit:'2'},request);
  if(captureRows.length>1)throw Error('Conflicting capture records');
  const ledger=captureRows[0]??null;
  const historical=!!ledger&&ledger.reference===ref&&ledger.stripe_session_id===a.stripe_session_id&&ledger.amount_minor===a.amount_minor&&ledger.currency===a.currency&&ledger.environment===a.environment;
  const result={...project(a),folioId:a.folio_id,ledgerState:ledger?historical?'historical_match':'conflict':'missing',currentState:'unavailable',adjustments:null};
  if(a.environment!=='live'||!stripeLiveVerification(env)||!a.stripe_session_id||ledger&&!historical)return reply(res,200,result);
  const session=await retrieveStripeSession(a.stripe_session_id,env.STRIPE_SECRET_KEY,request);
  if(!sessionMatches(session,a))return reply(res,200,{...result,currentState:'manual_review'});
  if(session.payment_status!=='paid')return reply(res,200,{...result,currentState:a.status==='verified'?'manual_review':session.status==='expired'?'expired':'pending'});
  const capture=await currentCapture(session,a,env,request);
  if(!capture)return reply(res,200,{...result,currentState:'manual_review'});
  const match=historical&&ledger.stripe_intent_id===capture.evidence.stripe_payment_intent_id&&ledger.stripe_charge_id===capture.chargeId&&
    Date.parse(ledger.captured_at)===Date.parse(capture.evidence.paid_at);
  const transactions=await rows(db,'payment_transactions',{property_id:'eq.'+db.property,folio_id:'eq.'+a.folio_id,provider:'eq.stripe',provider_reference:'eq.'+ref,limit:'2'},request);
  const t=transactions.length===1?transactions[0]:null;
  const finance=t&&t.status==='verified'&&t.amount_minor===a.amount_minor&&t.currency===a.currency&&UUID.test(t.id||'')?
   await rows(db,'folio_entries',{property_id:'eq.'+db.property,folio_id:'eq.'+a.folio_id,kind:'eq.payment',source_id:'eq.'+t.id,limit:'2'},request):[];
  const posted=finance.length===1&&finance[0].amount_minor===a.amount_minor;
  return reply(res,200,{...result,ledgerState:match?'matched':ledger?'conflict':'missing',adjustments:capture.adjustments,
   currentState:match&&posted&&a.status==='verified'&&capture.unadjusted?'verified_current':'manual_review'});
 }catch(error){return reply(res,error?.dbCode==='42501'?403:error?.dbCode==='22023'||error?.dbCode==='23505'?409:503,{error:'Folio operation could not be verified'})}
}
