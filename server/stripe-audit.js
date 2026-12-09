import {stripeMode,retrieveStripeSession,stripeChargeEvidence,stripeRequest} from './stripe-payments.js';
const PI=/^pi_[A-Za-z0-9]+$/,CH=/^ch_[A-Za-z0-9]+$/,RE=/^re_[A-Za-z0-9]+$/,DU=/^du_[A-Za-z0-9]+$/;
const positive=n=>Number.isSafeInteger(n)&&n>0;
const id=x=>typeof x==='string'?x:x?.id;
const pending=new Set(['pending','requires_action']);
const closedDisputes=new Set(['won','lost','warning_closed','prevented']);
const openDisputes=new Set(['needs_response','under_review','warning_needs_response','warning_under_review']);
export function stripeLiveVerification(env){
 return env.VERCEL_ENV==='production'&&env.HOTEL_REAL_PROPERTY_VERIFIED==='true'&&stripeMode(env.STRIPE_SECRET_KEY)==='live';
}
export async function stripeAdjustmentList(resource,intent,key,request=fetch){
 if(!['refunds','disputes'].includes(resource)||!PI.test(intent||''))throw Error('Invalid Stripe adjustment scope');
 const result=await stripeRequest(resource+'?'+new URLSearchParams({payment_intent:intent,limit:'100'}),key,request);
 // Incomplete history must never authorize a financial action.
 if(result.object!=='list'||result.has_more!==false||!Array.isArray(result.data)||result.data.length>100)throw Error('Incomplete Stripe adjustment history');
 return result.data;
}
export function summarizeStripeAdjustments(refunds,disputes,{intent,charge,currency,amountMinor,live}){
 if(!Array.isArray(refunds)||!Array.isArray(disputes)||!PI.test(intent||'')||!CH.test(charge||'')||
    !positive(amountMinor)||refunds.length>100||disputes.length>100)throw Error('Invalid Stripe adjustment history');
 const seen=new Set();let processedMinor=0,pendingMinor=0,failedCount=0,openCount=0;
 for(const row of refunds){
  if(row?.object!=='refund'||!RE.test(row.id||'')||seen.has(row.id)||id(row.charge)!==charge||
     id(row.payment_intent)!==intent||row.currency?.toUpperCase()!==currency||!positive(row.amount)||row.amount>amountMinor)throw Error('Invalid Stripe refund identity');
  seen.add(row.id);
  if(row.status==='succeeded')processedMinor+=row.amount;
  else if(pending.has(row.status))pendingMinor+=row.amount;
  else if(['failed','canceled'].includes(row.status))failedCount++;
  else throw Error('Unknown Stripe refund state');
  if(!Number.isSafeInteger(processedMinor+pendingMinor)||processedMinor+pendingMinor>amountMinor)throw Error('Invalid Stripe refund total');
 }
 for(const row of disputes){
  if(row?.object!=='dispute'||!DU.test(row.id||'')||seen.has(row.id)||id(row.charge)!==charge||
     (row.payment_intent!=null&&id(row.payment_intent)!==intent)||row.currency?.toUpperCase()!==currency||
     row.livemode!==live||!positive(row.amount)||row.amount>amountMinor)throw Error('Invalid Stripe dispute identity');
  seen.add(row.id);
  if(openDisputes.has(row.status))openCount++;
  else if(!closedDisputes.has(row.status))throw Error('Unknown Stripe dispute state');
 }
 return {refunds:{count:refunds.length,processedMinor,pendingMinor,failedCount},disputes:{count:disputes.length,openCount}};
}
// Called after the property-scoped checkout has been read and validated.
export async function auditStripePayment({base,headers,property,reference,local,env,request=fetch}){
 if(local?.reference!==reference||local.property_id!==property||local.payment_provider!=='stripe')throw Error('Invalid Stripe audit scope');
 const result={reference,kind:'room',paymentProvider:'stripe',currency:local.currency,amountMinor:local.amount_minor,localState:local.status,
  ledgerState:'missing',providerState:'unavailable',adjustmentsComplete:false,refunds:null,disputes:null,
  unadjustedPaymentMinor:null,remainingAfterRefundsMinor:null,issues:[]};
 const finish=(state,...issues)=>({...result,state,issues:[...new Set([...result.issues,...issues])]});
 if(typeof local.provider_session_id!=='string'||!/^cs_(test|live)_[A-Za-z0-9]+$/.test(local.provider_session_id))return finish('review','missing_stripe_session');
 const response=await request(base+'/rest/v1/stripe_verified_charges?reference=eq.'+encodeURIComponent(reference)+'&select=reference,stripe_checkout_session_id,stripe_payment_intent_id,amount_minor,currency,environment,paid_at&limit=2',{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('Stripe ledger unavailable');
 const rows=await response.json();
 if(!Array.isArray(rows)||rows.length>1)throw Error('Ambiguous Stripe ledger');
 const ledger=rows[0]??null;
 if(ledger){
  if(ledger.reference!==reference||ledger.stripe_checkout_session_id!==local.provider_session_id||!PI.test(ledger.stripe_payment_intent_id||'')||
     ledger.amount_minor!==local.amount_minor||ledger.currency!==local.currency||!['test','live'].includes(ledger.environment)||
     typeof ledger.paid_at!=='string'||!Number.isFinite(Date.parse(ledger.paid_at)))return finish('review','ledger_conflict');
  result.ledgerState=ledger.environment==='test'?'sandbox':'historical_match';
 }
 if(local.provider_session_id.startsWith('cs_test_')||ledger?.environment==='test')return finish('sandbox_only','test_payment');
 if(!stripeLiveVerification(env))return finish('unavailable','live_verification_unavailable');
 const key=env.STRIPE_SECRET_KEY;
 try{
  const session=await retrieveStripeSession(local.provider_session_id,key,request);
  if(session.payment_status!=='paid'){
   result.providerState=session.status==='expired'?'failed':'pending';
   return ledger||local.status==='verified'?finish('review','local_provider_state_conflict'):finish(result.providerState);
  }
  const evidence=stripeChargeEvidence(session,{reference,amountMinor:local.amount_minor,currency:local.currency,environment:'live'});
  if(!evidence)return finish('review','provider_amount_or_identity_mismatch');
  const intent=evidence.stripe_payment_intent_id,charge=session.payment_intent.latest_charge;
  if(ledger&&ledger.stripe_payment_intent_id!==intent)return finish('review','ledger_provider_identity_conflict');
  result.providerTransactionId=intent;result.providerChargeId=charge.id;result.providerState='success';
  result.ledgerState=ledger?'matched':'missing';
  if(!ledger)result.issues.push('unrecorded_provider_payment');
  if(local.status!=='verified')result.issues.push('local_settlement_pending');
  try{
   const [refunds,disputes]=await Promise.all([stripeAdjustmentList('refunds',intent,key,request),stripeAdjustmentList('disputes',intent,key,request)]);
   const summary=summarizeStripeAdjustments(refunds,disputes,{intent,charge:charge.id,currency:local.currency,amountMinor:local.amount_minor,live:true});
   // Stripe charge flags are additional signals, not a replacement for full history.
   if(!Number.isSafeInteger(charge.amount_refunded)||charge.amount_refunded<0||charge.amount_refunded>local.amount_minor||
      typeof charge.disputed!=='boolean'||typeof charge.refunded!=='boolean'||
      charge.amount_refunded!==summary.refunds.processedMinor||charge.refunded!==(charge.amount_refunded===local.amount_minor)||
      (charge.disputed&&summary.disputes.count===0))throw Error('Stripe adjustment projection inconsistent');
   Object.assign(result,summary,{adjustmentsComplete:true});
  }catch{return finish('review','adjustment_history_unavailable')}
  if(result.disputes.count)return finish('disputed',result.disputes.openCount?'open_dispute':'resolved_dispute_requires_review');
  if(result.refunds.pendingMinor>0)return finish('refund_pending','refund_in_progress');
  if(!ledger||local.status!=='verified')return finish('review');
  result.remainingAfterRefundsMinor=local.amount_minor-result.refunds.processedMinor;
  if(result.refunds.processedMinor>0)return finish('refunded','refund_recorded');
  result.unadjustedPaymentMinor=local.amount_minor;
  return finish('verified_current');
 }catch{return finish('unavailable','provider_unavailable')}
}
