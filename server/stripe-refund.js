import {stripeLiveVerification,stripeAdjustmentList} from './stripe-audit.js';
import {stripeRequest} from './stripe-payments.js';
import {auditPayment,validAuditReference} from './payment-audit.js';
import {readTerminalAction,claimTerminalAction,recordRefundOutcome,wasRedeemed,validRefundReason} from './payment-terminal-action.js';
const positive=n=>Number.isSafeInteger(n)&&n>0;
const INTENT=/^pi_[A-Za-z0-9]+$/,REFUND=/^re_[A-Za-z0-9]+$/;
const states=new Set(['pending','requires_action','succeeded','failed','canceled']);
const reply=(status,body)=>({status,body});
const result=(event,state,extra={})=>({reference:event.details.reference,refundRequestId:event.id,amountMinor:event.details.amountMinor,currency:'NGN',paymentProvider:'stripe',state,...extra});
const uncertain=event=>result(event,'review',{instruction:'Check the existing Stripe refund request before attempting any further action.'});
export function stripeRefundExecutionEnabled(env){
 return env.HOTEL_REFUND_EXECUTION_ENABLED==='true'&&env.HOTEL_STRIPE_REFUND_EXECUTION_ENABLED==='true'&&stripeLiveVerification(env);
}
function match(row,event){
 if(row?.object!=='refund'||!REFUND.test(row.id||'')||row.payment_intent!==event.details.providerTransactionId||
    row.amount!==event.details.amountMinor||row.currency?.toUpperCase()!=='NGN'||
    row.metadata?.hotel_refund_claim!==event.id||!states.has(row.status))return null;
 return {providerRefundId:row.id,providerStatus:row.status};
}
function sameClaim(event,input){
 return event.action==='payment.refund.dispatch_claimed'&&event.details.provider==='stripe'&&event.details.amountMinor===input.amountMinor&&
  event.details.reason===input.reason&&event.details.approvalId===input.approvalId;
}
// Called only after the owner route has independently checked executed cancellation
// approval. One immutable dispatch claim per original payment is preserved.
export async function executeStripeRefund(ctx,input,staff){
 if(staff?.role!=='owner')return reply(403,{error:'Only the property owner can authorize refunds'});
 if(!validAuditReference(input?.reference)||!input.reference.startsWith('hotel-')||!positive(input.amountMinor)||
    !validRefundReason(input.reason)||input.reason!=='booking_cancelled'||typeof input.approvalId!=='string'||
    !/^[0-9a-f-]{36}$/.test(input.approvalId)||input.confirm!=='REFUND '+input.reference+' '+input.amountMinor)return reply(422,{error:'Confirm the approved refund amount'});
 if(!stripeRefundExecutionEnabled(ctx.env))return reply(503,{error:'Stripe refund execution is not enabled'});
 const existing=await readTerminalAction(ctx,input.reference);
 if(existing)return sameClaim(existing,input)?reply(202,uncertain(existing)):reply(409,{error:'A conflicting terminal payment action already exists'});
 if(await wasRedeemed(ctx,input.reference))return reply(409,{error:'Receipt already redeemed. Manual refund review required'});
 const audit=await auditPayment({...ctx,reference:input.reference});
 if(!audit)return reply(404,{error:'Payment not found for this property'});
 if(audit.paymentProvider!=='stripe'||audit.state!=='verified_current'||audit.ledgerState!=='matched'||
    audit.providerState!=='success'||audit.adjustmentsComplete!==true||audit.refunds?.count!==0||audit.disputes?.count!==0||
    audit.unadjustedPaymentMinor!==audit.amountMinor||input.amountMinor>audit.amountMinor||
    !INTENT.test(audit.providerTransactionId||''))return reply(409,{error:'Current Stripe financial evidence is insufficient for automatic refund'});
 const {event,claimed}=await claimTerminalAction(ctx,{reference:input.reference,actor:staff.userId,kind:'refund',
  amountMinor:input.amountMinor,reason:input.reason,providerTransactionId:audit.providerTransactionId,approvalId:input.approvalId,provider:'stripe'});
 if(!claimed)return sameClaim(event,input)?reply(202,uncertain(event)):reply(409,{error:'A conflicting terminal payment action already exists'});
 try{
  const form=new URLSearchParams({payment_intent:event.details.providerTransactionId,amount:String(input.amountMinor),'metadata[hotel_refund_claim]':event.id});
  const row=await stripeRequest('refunds',ctx.env.STRIPE_SECRET_KEY,ctx.request,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'hotel-refund-'+event.id},body:form});
  const outcome=match(row,event);
  if(!outcome)return reply(202,uncertain(event));
  await recordRefundOutcome(ctx,event,outcome);
  return reply(202,result(event,'provider_recorded',outcome));
 }catch{return reply(202,uncertain(event))}
}
export async function readStripeRefundClaim(ctx,event){
 if(!stripeLiveVerification(ctx.env))return reply(200,uncertain(event));
 try{
  const rows=await stripeAdjustmentList('refunds',event.details.providerTransactionId,ctx.env.STRIPE_SECRET_KEY,ctx.request);
  const matches=rows.filter(row=>row?.metadata?.hotel_refund_claim===event.id),outcome=matches.length===1?match(matches[0],event):null;
  return reply(200,outcome?result(event,'provider_recorded',outcome):uncertain(event));
 }catch{return reply(200,uncertain(event))}
}
