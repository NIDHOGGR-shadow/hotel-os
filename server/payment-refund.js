import {paymentMode,isNonProduction,transactionId} from './payment-integrity.js';
import {auditPayment,validAuditReference} from './payment-audit.js';
import {readTerminalAction,claimTerminalAction,recordRefundOutcome,wasRedeemed,validRefundReason} from './payment-terminal-action.js';
import {readStripeRefundClaim} from './stripe-refund.js';

const positive=n=>Number.isSafeInteger(n)&&n>0;
const STATUSES=new Set(['pending','processing','processed','needs-attention','failed']);
const financeRoles=new Set(['owner','manager','accountant']);
const message=(status,body)=>({status,body});
export function refundExecutionEnabled(env){
 return env?.HOTEL_REFUND_EXECUTION_ENABLED==='true'&&!isNonProduction(env)&&
  (env.VERCEL_ENV==='production'||env.HOTEL_REFUND_OPERATOR_ENV==='production')&&paymentMode(env.PAYSTACK_SECRET_KEY)==='live';
}
export function validRefundRequest(input){
 return !!input&&typeof input==='object'&&!Array.isArray(input)&&validAuditReference(input.reference)&&
  positive(input.amountMinor)&&input.amountMinor<=100000000000&&validRefundReason(input.reason)&&
  input.confirm==='REFUND '+input.reference+' '+input.amountMinor;
}
function merchantNote(event){return 'hotel-os refund '+event.id;}
function resultFor(event,state,extra={}){
 return {reference:event.details.reference,refundRequestId:event.id,amountMinor:event.details.amountMinor,currency:event.details.currency,state,...extra};
}
async function providerJson(response){
 return JSON.parse(await response.text(),(key,value,context)=>{
  if((key==='id'||key==='transaction')&&typeof value==='number'&&!Number.isSafeInteger(value)&&/^\d+$/.test(context?.source||''))return context.source;
  return value;
 });
}
function matchRefund(row,event){
 const id=transactionId(row?.id),transaction=row?.transaction,details=event.details;
 if(!id||row.domain!=='live'||row.currency!==details.currency||row.amount!==details.amountMinor||
    transactionId(transaction?.id??transaction)!==details.providerTransactionId||
    (transaction&&typeof transaction==='object'&&(transaction.domain!=='live'||transaction.currency!==details.currency||transaction.reference!==details.reference))||
    row.merchant_note!==merchantNote(event)||!STATUSES.has(row.status))return null;
 return {providerRefundId:id,providerStatus:row.status};
}
function eligible(audit,amount){
 return audit?.state==='verified_current'&&audit.providerState==='success'&&audit.ledgerState==='matched'&&
  audit.adjustmentsComplete===true&&audit.refunds?.count===0&&audit.disputes?.count===0&&
  positive(audit.amountMinor)&&audit.unadjustedPaymentMinor===audit.amountMinor&&amount<=audit.amountMinor&&
  !!transactionId(audit.providerTransactionId)&&transactionId(audit.providerTransactionId)===audit.providerTransactionId;
}
const unknown=event=>resultFor(event,'review',{instruction:'Refund dispatch may have occurred. Check the existing request and Paystack before any further action.'});

// One in-app refund request (partial or full) per original payment. The shared
// terminal action claim also prevents refund-versus-redemption races between
// updated handlers. Additional refunds and already fulfilled orders require
// separate manual review. We never retry an ambiguous provider POST.
export async function executeRefund(ctx,input,staff){
 if(staff?.role!=='owner')return message(403,{error:'Only the property owner can authorize refunds'});
 if(!validRefundRequest(input))return message(422,{error:'Confirm the exact reference and refund amount'});
 if(!refundExecutionEnabled(ctx.env))return message(503,{error:'Refund execution is not enabled for this environment'});
 const {reference,amountMinor,reason,approvalId,currency='NGN'}=input;
 const existing=await readTerminalAction(ctx,reference);
 if(existing){
  if(existing.details?.provider==='stripe')return message(409,{error:'Use the original Stripe refund workflow'});
  if(existing.action!=='payment.refund.dispatch_claimed')return message(409,{error:'Fulfillment was claimed. Manual refund review required'});
  if(existing.details.amountMinor!==amountMinor||existing.details.currency!==currency||existing.details.reason!==reason||existing.details.approvalId!==approvalId)return message(409,{error:'An immutable refund request already exists for this payment'});
  return message(202,unknown(existing));
 }
 if(await wasRedeemed(ctx,reference))return message(409,{error:'Receipt already redeemed. Manual refund review required'});
 const audit=await auditPayment({...ctx,reference});
 if(!audit)return message(404,{error:'Payment not found for this property'});
 if(!eligible(audit,amountMinor)||audit.currency!==currency)return message(409,{error:'Current payment, refund or dispute evidence is insufficient for automatic refund'});
 const claim=await claimTerminalAction(ctx,{reference,actor:staff.userId,kind:'refund',amountMinor,reason,providerTransactionId:audit.providerTransactionId,approvalId,currency});
 const event=claim.event;
 if(!claim.claimed){
  if(event.action!=='payment.refund.dispatch_claimed'||event.details.amountMinor!==amountMinor||event.details.currency!==currency||event.details.reason!==reason||event.details.approvalId!==approvalId)return message(409,{error:'A conflicting terminal payment action already exists'});
  return message(202,unknown(event));
 }
 try{
  const response=await ctx.request('https://api.paystack.co/refund',{
   method:'POST',headers:{Authorization:'Bearer '+ctx.env.PAYSTACK_SECRET_KEY,'Content-Type':'application/json',Accept:'application/json'},
   body:JSON.stringify({transaction:event.details.providerTransactionId,amount:amountMinor,currency,merchant_note:merchantNote(event)}),
   signal:AbortSignal.timeout(12000),redirect:'error'
  });
  const payload=await providerJson(response).catch(()=>null);
  const outcome=response.ok&&payload?.status===true?matchRefund(payload.data,event):null;
  if(!outcome)return message(202,unknown(event));
  await recordRefundOutcome(ctx,event,outcome);
  return message(202,resultFor(event,'provider_recorded',outcome));
 }catch{return message(202,unknown(event));}
}
export async function readRefundStatus(ctx,reference,staff){
 if(!financeRoles.has(staff?.role))return message(403,{error:'Finance access required'});
 if(!validAuditReference(reference))return message(422,{error:'Invalid payment reference'});
 const event=await readTerminalAction(ctx,reference);
 if(!event)return message(200,{reference,state:'not_requested',executionEnabled:refundExecutionEnabled(ctx.env)});
 if(event.action==='payment.fulfillment.claimed')return message(200,{reference,state:'manual_review_required',executionEnabled:false});
 if(event.details?.provider==='stripe')return readStripeRefundClaim(ctx,event);
 if(isNonProduction(ctx.env)||paymentMode(ctx.env.PAYSTACK_SECRET_KEY)!=='live')return message(200,unknown(event));
 try{
  const query=new URLSearchParams({transaction:event.details.providerTransactionId,perPage:'100',page:'1'});
  const response=await ctx.request('https://api.paystack.co/refund?'+query,{
   method:'GET',headers:{Authorization:'Bearer '+ctx.env.PAYSTACK_SECRET_KEY,Accept:'application/json'},signal:AbortSignal.timeout(10000),redirect:'error'
  });
  const data=await providerJson(response);
  if(!response.ok||data?.status!==true||!Array.isArray(data.data)||data.data.length>100||
     !Number.isSafeInteger(data.meta?.total)||data.meta.total!==data.data.length||
     (data.meta.page!==undefined&&data.meta.page!==1)||
     (data.meta.pageCount!==undefined&&(!Number.isSafeInteger(data.meta.pageCount)||data.meta.pageCount>1||data.meta.pageCount<0)))return message(200,unknown(event));
  const matches=data.data.filter(row=>row?.merchant_note===merchantNote(event));
  const outcome=matches.length===1?matchRefund(matches[0],event):null;
  return message(200,outcome?resultFor(event,'provider_recorded',outcome):unknown(event));
 }catch{return message(200,unknown(event));}
}
