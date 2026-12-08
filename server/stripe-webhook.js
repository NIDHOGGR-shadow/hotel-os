import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {stripeMode,validateStripeSignature,retrieveStripeSession,stripeChargeEvidence} from './stripe-payments.js';
import {preserveStripeReviewEvidence,stripeCaptureIsUnadjusted,flagStripeCaptureForReview} from './stripe-settlement-evidence.js';
import {queueBookingReceipt} from './notification-outbox.js';
import {handleFolioStripeEvent,handleFolioStripeAdjustmentEvent,FOLIO_REF} from './folio-payments.js';

const REF=/^hotel-[a-f0-9-]{36}$/i;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_BODY=1024*1024;
function reply(res,status,body){res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');return res.status(status).json(body);}
function header(req,name){const value=req.headers?.[name]??req.headers?.[name.toLowerCase()];return Array.isArray(value)?null:value;}
async function rawBody(req){
 if(Buffer.isBuffer(req.body))return req.body.length<=MAX_BODY?req.body:null;
 if(typeof req.body==='string'){const b=Buffer.from(req.body);return b.length<=MAX_BODY?b:null;}
 if(req.body!==undefined)return null;
 const chunks=[];let size=0;
 for await(const chunk of req){const b=Buffer.from(chunk);size+=b.length;if(size>MAX_BODY)return null;chunks.push(b);}
 return Buffer.concat(chunks);
}

export async function handleStripeWebhook(req,res,env=process.env,request=fetch,now=Date.now()){
 if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(res,405,{error:'Method not allowed'});}
 const mode=stripeMode(env.STRIPE_SECRET_KEY),signing=env.STRIPE_WEBHOOK_SECRET;
 const db=supabaseAdminConfig(env),property=typeof env.HOTEL_PROPERTY_ID==='string'?env.HOTEL_PROPERTY_ID.toLowerCase():null;
 if(!mode||!/^whsec_[A-Za-z0-9]+$/.test(signing||'')||!db||!UUID.test(property||'')||
   (env.VERCEL_ENV!=='production'&&mode==='live')||(env.VERCEL_ENV==='production'&&(mode!=='live'||env.HOTEL_REAL_PROPERTY_VERIFIED!=='true')))
  return reply(res,503,{error:'Stripe webhook is not configured.'});
 const raw=await rawBody(req);
 if(!raw)return reply(res,413,{error:'Invalid or oversized webhook body.'});
 if(!validateStripeSignature(raw,header(req,'stripe-signature'),signing,now))return reply(res,401,{error:'Invalid webhook signature.'});
 let event;
 try{event=JSON.parse(raw.toString('utf8'));}catch{return reply(res,400,{error:'Invalid webhook JSON.'});}
 if(!event||typeof event!=='object'||Array.isArray(event)||!/^evt_[A-Za-z0-9]+$/.test(event.id||'')||typeof event.type!=='string')
  return reply(res,400,{error:'Invalid webhook event.'});
 const candidate=event.data?.object,reference=candidate?.client_reference_id;
 if(['refund.created','refund.updated','refund.failed','charge.refunded','charge.dispute.created','charge.dispute.updated','charge.dispute.closed','charge.dispute.funds_withdrawn','charge.dispute.funds_reinstated'].includes(event.type)){
  if(event.livemode!==(mode==='live'))return reply(res,422,{error:'Invalid Stripe event environment'});
  try{return reply(res,200,await handleFolioStripeAdjustmentEvent({db,property,mode,candidate,eventType:event.type,env,request}))}
  catch{return reply(res,503,{error:'Unable to reconcile Stripe folio adjustment.'})}
 }
 if(FOLIO_REF.test(reference||'')&&['checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired'].includes(event.type)){
  try{return reply(res,200,await handleFolioStripeEvent({db,property,mode,candidate,eventType:event.type,env,request}))}
  catch{return reply(res,503,{error:'Unable to reconcile Stripe folio payment.'})}
 }
 if(!['checkout.session.completed','checkout.session.async_payment_succeeded'].includes(event.type))
  return reply(res,200,{received:true,processed:false});
 if(candidate?.object!=='checkout.session'||!REF.test(reference||'')||candidate.metadata?.hotel_reference!==reference||
   typeof candidate.id!=='string'||!/^cs_(test|live)_[A-Za-z0-9]+$/.test(candidate.id))
  return reply(res,422,{error:'Invalid checkout session identity.'});
 try{
  const headers=supabaseAdminHeaders(db);
  const query=new URLSearchParams({reference:'eq.'+reference,property_id:'eq.'+property,payment_provider:'eq.stripe',
   select:'reference,property_id,payment_provider,status,amount_minor,currency,provider_session_id',limit:'2'});
  const lookup=await request(db.url+'/rest/v1/hotel_checkout_sessions?'+query,{headers,signal:AbortSignal.timeout(10000)});
  if(!lookup.ok)throw Error('Checkout lookup unavailable');
  const rows=await lookup.json();
  if(!Array.isArray(rows)||rows.length>1)throw Error('Ambiguous checkout record');
  if(!rows.length)return reply(res,200,{received:true,processed:false,bookingStatus:'unknown'});
  let stored=rows[0];
  if(stored.reference!==reference||stored.property_id!==property||stored.payment_provider!=='stripe'||
     (stored.provider_session_id!==null&&stored.provider_session_id!==candidate.id)||
     candidate.livemode!==(mode==='live')||!candidate.id.startsWith('cs_'+mode+'_'))throw Error('Invalid Stripe checkout scope');
  const session=await retrieveStripeSession(candidate.id,env.STRIPE_SECRET_KEY,request);
  // An unpaid completion can legitimately precede an asynchronous success.
  if(session.payment_status!=='paid')return reply(res,200,{received:true,processed:false,bookingStatus:'pending'});
  const evidence=stripeChargeEvidence(session,{reference,amountMinor:stored.amount_minor,currency:stored.currency,environment:mode});
  // Never acknowledge a paid event whose capture cannot be independently matched.
  if(!evidence)throw Error('Paid event requires reconciliation');
  // A signed, independently verified paid event can arrive after the provider
  // created a session but before its identity was durably attached. Never
  // acknowledge a known scoped paid checkout as unknown. Attach only once;
  // uncertain initialization must remain manual review, never auto-confirm.
  if(stored.provider_session_id===null){
   if(!['pending','initialized','failed','expired','manual_review'].includes(stored.status))
    throw Error('Unbound Stripe checkout requires staff review');
   const bindQuery=new URLSearchParams({reference:'eq.'+reference,property_id:'eq.'+property,
    payment_provider:'eq.stripe',provider_session_id:'is.null',status:'in.(pending,initialized,failed,expired,manual_review)',
    select:'reference,property_id,payment_provider,status,amount_minor,currency,provider_session_id'});
   const binding=await request(db.url+'/rest/v1/hotel_checkout_sessions?'+bindQuery,{
    method:'PATCH',headers:{...headers,Prefer:'return=representation'},
    body:JSON.stringify({provider_session_id:session.id,status:'manual_review'}),signal:AbortSignal.timeout(10000),redirect:'error'});
   if(!binding.ok)throw Error('Stripe recovery binding unavailable');
   const bound=await binding.json(),row=Array.isArray(bound)&&bound.length===1?bound[0]:null;
   if(!row||row.reference!==reference||row.property_id!==property||row.payment_provider!=='stripe'||
      row.provider_session_id!==session.id||row.status!=='manual_review'||row.amount_minor!==stored.amount_minor||row.currency!==stored.currency)
    throw Error('Stripe recovery binding changed; retry event');
   stored=row;
   // Persist exact independently verified evidence before returning a response.
   await preserveStripeReviewEvidence({base:db.url,headers,property,stored,evidence,request});
   return reply(res,200,{received:true,processed:false,bookingStatus:'manual_review'});
  }
  if(!stripeCaptureIsUnadjusted(session)){
   await flagStripeCaptureForReview({base:db.url,headers,property,stored,evidence,request});
   return reply(res,200,{received:true,processed:false,bookingStatus:'manual_review'});
  }
  const intent=evidence.stripe_payment_intent_id,paidAt=evidence.paid_at;
  const settled=await request(db.url+'/rest/v1/rpc/hotel_complete_stripe_checkout',{
   method:'POST',headers,body:JSON.stringify({p_property:property,p_reference:reference,p_session_id:session.id,
    p_payment_intent_id:intent,p_amount_minor:session.amount_total,p_currency:session.currency.toUpperCase(),
    p_environment:mode,p_paid_at:paidAt,p_event_id:event.id,p_event_type:event.type}),signal:AbortSignal.timeout(12000)});
  if(!settled.ok)throw Error('Settlement unavailable');
  const bookingStatus=await settled.json();
  if(!['confirmed','unknown','manual_review','duplicate'].includes(bookingStatus))throw Error('Unexpected settlement response');
  if(bookingStatus==='manual_review')await preserveStripeReviewEvidence({base:db.url,headers,property,stored,evidence,request});
  if(bookingStatus==='unknown')throw Error('Checkout disappeared before settlement');
  let emailStatus='not_applicable';
  if(mode==='live'&&['confirmed','duplicate'].includes(bookingStatus)){
   // Settlement already queued the receipt. Opportunistic delivery is safe to
   // retry through the durable outbox even when the original response was lost.
   try{emailStatus=await queueBookingReceipt({base:db.url,headers,env,request},{reference,isDemo:false});}
   catch{emailStatus='queued_or_review';}
  }
  return reply(res,200,{received:true,processed:bookingStatus==='confirmed',bookingStatus,emailStatus});
 }catch{return reply(res,503,{error:'Unable to process Stripe webhook.'});}
}
