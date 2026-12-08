import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {stripeMode,retrieveStripeSession,stripeChargeEvidence} from './stripe-payments.js';
import {preserveStripeReviewEvidence,stripeCaptureIsUnadjusted,flagStripeCaptureForReview} from './stripe-settlement-evidence.js';
import {readCurrentStay} from './payment-observation.js';

import {receiptQrFields} from './receipt-qr.js';
import {receiptIdentityFields} from './worthkind-identity.js';
const REF=/^hotel-[a-f0-9-]{36}$/i,UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function reply(res,status,body){res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');return res.status(status).json(body);}

export async function handleStripePaymentStatus(req,res,env=process.env,request=fetch,renderQr){
 if(req.method!=='GET'){res.setHeader('Allow','GET');return reply(res,405,{error:'Method not allowed'});}
 const reference=req.query?.reference;
 if(typeof reference!=='string'||!REF.test(reference))return reply(res,422,{error:'Invalid payment reference'});
 const db=supabaseAdminConfig(env),mode=stripeMode(env.STRIPE_SECRET_KEY),property=typeof env.HOTEL_PROPERTY_ID==='string'?env.HOTEL_PROPERTY_ID.toLowerCase():null;
 if(!db||!mode||!UUID.test(property||'')||env.HOTEL_STRIPE_CHECKOUT_ENABLED!=='true'||env.HOTEL_PAYMENTS_ENABLED!=='true'||
   (env.VERCEL_ENV!=='production'&&mode==='live')||(env.VERCEL_ENV==='production'&&(mode!=='live'||env.HOTEL_REAL_PROPERTY_VERIFIED!=='true')))
  return reply(res,503,{error:'Stripe payment verification is not configured.'});
 const headers=supabaseAdminHeaders(db);
 try{
  const query=new URLSearchParams({reference:'eq.'+reference,property_id:'eq.'+property,payment_provider:'eq.stripe',
   select:'reference,property_id,payment_provider,status,amount_minor,currency,provider_session_id,paid_at,reservation_id',limit:'2'});
  const lookup=await request(db.url+'/rest/v1/hotel_checkout_sessions?'+query,{headers,signal:AbortSignal.timeout(10000)});
  if(!lookup.ok)throw Error('Checkout lookup unavailable');
  const sessions=await lookup.json();
  if(!Array.isArray(sessions)||sessions.length>1)throw Error('Ambiguous checkout record');
  if(!sessions.length)return reply(res,404,{paymentStatus:'unknown',bookingConfirmed:false});
  const session=sessions[0];
  if(session.reference!==reference||session.property_id!==property||session.payment_provider!=='stripe')throw Error('Invalid checkout scope');
  if(!session.provider_session_id||!/^cs_(test|live)_[A-Za-z0-9]+$/.test(session.provider_session_id))
   return reply(res,200,{paymentStatus:session.status==='manual_review'?'manual_review':'unknown',bookingConfirmed:false});
  const checkout=await retrieveStripeSession(session.provider_session_id,env.STRIPE_SECRET_KEY,request);
  if(checkout.id!==session.provider_session_id||checkout.client_reference_id!==reference||checkout.metadata?.hotel_reference!==reference||
    checkout.object!=='checkout.session'||checkout.mode!=='payment'||checkout.amount_total!==session.amount_minor||
    typeof checkout.currency!=='string'||checkout.currency.toUpperCase()!==session.currency||
    checkout.livemode!==(mode==='live')){
   return reply(res,200,{paymentStatus:'review',bookingConfirmed:false});
  }
  if(checkout.payment_status!=='paid'){
   return reply(res,200,{paymentStatus:checkout.status==='expired'?'failed':'pending',bookingConfirmed:false});
  }
  const evidence=stripeChargeEvidence(checkout,{reference,amountMinor:session.amount_minor,currency:session.currency,environment:mode});
  if(!evidence)return reply(res,200,{paymentStatus:'review',bookingConfirmed:false});
  if(!stripeCaptureIsUnadjusted(checkout)){
   await flagStripeCaptureForReview({base:db.url,headers,property,stored:session,evidence,request});
   return reply(res,200,{paymentStatus:'review',bookingConfirmed:false,bookingStatus:'manual_review'});
  }
  const paymentIntent=evidence.stripe_payment_intent_id,paidAt=evidence.paid_at;
  const settled=await request(db.url+'/rest/v1/rpc/hotel_complete_stripe_checkout',{
   method:'POST',headers,body:JSON.stringify({p_property:property,p_reference:reference,p_session_id:checkout.id,
    p_payment_intent_id:paymentIntent,p_amount_minor:checkout.amount_total,p_currency:checkout.currency.toUpperCase(),
    p_environment:mode,p_paid_at:paidAt,p_event_id:null,p_event_type:null}),signal:AbortSignal.timeout(12000)
  });
  if(!settled.ok)throw Error('Payment settlement unavailable');
  const bookingStatus=await settled.json();
  if(!['confirmed','unknown','manual_review','duplicate'].includes(bookingStatus))throw Error('Invalid settlement state');
  if(bookingStatus==='manual_review')await preserveStripeReviewEvidence({base:db.url,headers,property,stored:session,evidence,request});
  const settledBooking=bookingStatus==='confirmed'||bookingStatus==='duplicate';
  const stay=settledBooking?await readCurrentStay(db.url,headers,property,session,request):null;
  if(settledBooking&&!stay)return reply(res,200,{paymentStatus:'review',bookingConfirmed:false,bookingStatus:'manual_review'});
  const confirmed=!!stay&&['confirmed','checked_in'].includes(stay.status);
  const body={paymentStatus:settledBooking?'verified':bookingStatus==='unknown'?'unknown':'review',bookingConfirmed:confirmed,bookingStatus:settledBooking&&!confirmed?stay.status:bookingStatus};
  if(settledBooking){
   // Previously issued receipt timestamps remain immutable.
   const originalPaidAt=session.status==='verified'&&typeof session.paid_at==='string'&&Number.isFinite(Date.parse(session.paid_at))?session.paid_at:paidAt;
   body.receipt={reference,amountMinor:checkout.amount_total,currency:session.currency,paidAt:originalPaidAt};
   if(confirmed&&req.query?.qr==='1'){
    Object.assign(body.receipt,await receiptQrFields(reference,renderQr),await receiptIdentityFields({env,tenantId:env.HOTEL_PROPERTY_ID?.toLowerCase(),type:'stay',recordId:session.reservation_id},request));
   }
  }
  return reply(res,200,body);
 }catch{return reply(res,503,{error:'Unable to verify Stripe payment right now.'});}
}
