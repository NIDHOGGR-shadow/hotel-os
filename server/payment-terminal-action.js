import {createHash} from 'node:crypto';
import {validAuditReference} from './payment-audit.js';
import {transactionId} from './payment-integrity.js';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const ACTIONS=new Set(['payment.refund.dispatch_claimed','payment.fulfillment.claimed']);
const FIELDS='id,property_id,actor_user_id,action,entity_type,details,created_at';
const REASONS=new Set(['booking_cancelled','service_not_delivered','duplicate_charge','pricing_error','customer_request','other_reviewed']);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const refundCurrency=(currency,reference,provider)=>currency==='NGN'||
 (currency==='USD'&&reference.startsWith('hotel-')&&provider!=='stripe');
const stripeIntent=x=>typeof x==='string'&&/^pi_[A-Za-z0-9]+$/.test(x);
const providerIdentity=(value,provider)=>provider==='stripe'?stripeIntent(value):(provider===undefined||provider==='paystack')&&!!transactionId(value)&&transactionId(value)===value;
function deterministicId(value){
 const h=createHash('sha256').update(value).digest('hex').slice(0,32);
 return h.slice(0,8)+'-'+h.slice(8,12)+'-8'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20);
}
function validScope(property,reference){
 return typeof property==='string'&&UUID.test(property)&&validAuditReference(reference);
}
export function terminalActionId(property,reference){
 if(!validScope(property,reference))throw Error('Invalid terminal action scope');
 return deterministicId('hotel-os:paystack:terminal-action:v1:'+property.toLowerCase()+':'+reference);
}
export function validRefundReason(value){return REASONS.has(value);}
function validEvent(event,id,property,reference){
 if(!event||event.id!==id||event.property_id!==property||!UUID.test(event.actor_user_id||'')||
    !ACTIONS.has(event.action)||event.entity_type!=='payment'||event.details?.reference!==reference)return false;
 if(event.action==='payment.fulfillment.claimed')return true;
 return positive(event.details.amountMinor)&&refundCurrency(event.details.currency,reference,event.details.provider)&&
   providerIdentity(event.details.providerTransactionId,event.details.provider)&&validRefundReason(event.details.reason)&&
   (event.details.approvalId===undefined||UUID.test(event.details.approvalId));
}
async function readRows(ctx,path,options={}){
 const response=await ctx.request(ctx.base+'/rest/v1/'+path,{
  method:'GET',...options,headers:{...ctx.headers,...options.headers},signal:AbortSignal.timeout(10000),redirect:'error'
 });
 if(!response.ok)throw Error('Terminal action storage unavailable');
 const rows=await response.json();
 if(!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Invalid terminal action storage result');
 return rows;
}
export async function readTerminalAction(ctx,reference){
 const id=terminalActionId(ctx.property,reference);
 const rows=await readRows(ctx,'audit_events?id=eq.'+id+'&property_id=eq.'+encodeURIComponent(ctx.property)+'&select='+FIELDS+'&limit=2');
 const event=rows[0]??null;
 if(event&&!validEvent(event,id,ctx.property,reference))throw Error('Conflicting terminal action record');
 return event;
}
// Both refund dispatch and fulfillment use the SAME immutable claim ID.
// An uncertain insert is never authority to send a refund or release goods.
export async function claimTerminalAction(ctx,{reference,actor,kind,amountMinor,reason,providerTransactionId,approvalId,provider,currency='NGN'}){
 if(!validScope(ctx.property,reference)||typeof actor!=='string'||!UUID.test(actor)||!['refund','fulfillment'].includes(kind))throw Error('Invalid terminal action');
 if(kind==='refund'&&(!positive(amountMinor)||!refundCurrency(currency,reference,provider)||!validRefundReason(reason)||!providerIdentity(providerTransactionId,provider)||(approvalId!==undefined&&!UUID.test(approvalId))))throw Error('Invalid refund claim');
 const id=terminalActionId(ctx.property,reference),action=kind==='refund'?'payment.refund.dispatch_claimed':'payment.fulfillment.claimed';
 const body={id,property_id:ctx.property,actor_user_id:actor,action,entity_type:'payment',
  details:kind==='refund'?{reference,amountMinor,currency,reason,providerTransactionId,...(provider==='stripe'?{provider}:{}),...(approvalId?{approvalId}:{})}:{reference}};
 const rows=await readRows(ctx,'audit_events?on_conflict=id&select='+FIELDS,{
  method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(body)
 });
 if(rows.length){
  const event=rows[0];
  if(!validEvent(event,id,ctx.property,reference)||event.action!==action||event.actor_user_id!==actor||
     (kind==='refund'&&(event.details.amountMinor!==amountMinor||event.details.currency!==currency||event.details.reason!==reason||event.details.providerTransactionId!==providerTransactionId||(event.details.provider??'paystack')!==(provider??'paystack')||event.details.approvalId!==approvalId)))throw Error('Terminal action claim not acknowledged');
  return {claimed:true,event};
 }
 const event=await readTerminalAction(ctx,reference);
 if(!event)throw Error('Existing terminal action could not be recovered');
 return {claimed:false,event};
}
export async function recordRefundOutcome(ctx,event,outcome){
 const id=deterministicId('hotel-os:paystack:refund-observation:v1:'+event.id);
 const body={id,property_id:ctx.property,actor_user_id:event.actor_user_id,action:'payment.refund.provider_observed',entity_type:'payment',
  details:{reference:event.details.reference,claimId:event.id,providerRefundId:outcome.providerRefundId,providerStatus:outcome.providerStatus,amountMinor:event.details.amountMinor,currency:event.details.currency,...(event.details.provider==='stripe'?{provider:'stripe'}:{})}};
 const rows=await readRows(ctx,'audit_events?on_conflict=id&select='+FIELDS,{
  method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify(body)
 });
 const observed=rows[0];
 if(!observed||observed.id!==id||observed.property_id!==ctx.property||observed.action!==body.action||observed.details?.claimId!==event.id||
    observed.details.providerRefundId!==outcome.providerRefundId||observed.details.providerStatus!==outcome.providerStatus||
    observed.details.amountMinor!==event.details.amountMinor||observed.details.currency!==event.details.currency||(observed.details.provider??'paystack')!==(event.details.provider??'paystack'))throw Error('Refund outcome not durably acknowledged');
}
export async function wasRedeemed(ctx,reference){
 const rows=await readRows(ctx,'hotel_receipt_redemptions?property_id=eq.'+encodeURIComponent(ctx.property)+'&reference=eq.'+encodeURIComponent(reference)+'&select=reference,property_id&limit=2');
 if(rows.length&&(rows[0].reference!==reference||rows[0].property_id!==ctx.property))throw Error('Conflicting redemption scope');
 return rows.length===1;
}
