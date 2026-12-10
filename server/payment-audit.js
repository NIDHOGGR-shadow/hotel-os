import {supportsRoomCurrency} from './room-currency.js';
import {paymentMode,isNonProduction,transactionId,verifiedCharge,sameCharge} from './payment-integrity.js';
import {auditStripePayment} from './stripe-audit.js';

const REF=/^(hotel|food)-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const ROOM_STATES=new Set(['pending','initialized','verified','failed','expired','manual_review']);
const PENDING=new Set(['pending','ongoing','processing','queued']);
const FAILED=new Set(['failed','abandoned','timeout']);
const REFUND_PENDING=new Set(['pending','processing','needs-attention']);
const DISPUTE_OPEN=new Set(['awaiting-merchant-feedback','awaiting-bank-feedback','pending']);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const providerBase='https://api.paystack.co';
export function validAuditReference(reference){return typeof reference==='string'&&REF.test(reference);}

async function providerJson(response){
 return JSON.parse(await response.text(),(key,value,context)=>{
  if((key==='id'||key==='transaction')&&typeof value==='number'&&!Number.isSafeInteger(value)&&/^\d+$/.test(context?.source||''))return context.source;
  return value;
 });
}
async function get(url,headers,request){return request(url,{method:'GET',headers,signal:AbortSignal.timeout(5000)});}
async function readOne(base,headers,path,request){
 const response=await get(base+'/rest/v1/'+path,headers,request);
 if(!response.ok)throw Error('Audit storage unavailable');
 const rows=await response.json();
 if(!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Invalid audit storage response');
 return rows[0]??null;
}
function providerIdentity(row,id,mode,currency){
 return row&&row.domain===mode&&(row.currency===currency||(row.currency==null&&row.transaction?.currency===currency))&&transactionId(row.transaction?.id??row.transaction)===id&&
  (typeof row.transaction!=='object'||row.transaction?.domain===mode);
}
async function adjustmentList(path,charge,key,request){
 const query=new URLSearchParams({transaction:charge.paystack_transaction_id,perPage:'100',page:'1'});
 const response=await get(providerBase+'/'+path+'?'+query,{Authorization:'Bearer '+key,Accept:'application/json'},request);
 if(!response.ok)throw Error('Adjustment lookup unavailable');
 const result=await providerJson(response);
 // Never label a partial or ambiguous result as complete. A larger result set
 // requires a paginated reconciliation job rather than an unbounded HTTP call.
 if(result?.status!==true||!Array.isArray(result.data)||result.data.length>100||
    !Number.isSafeInteger(result.meta?.total)||result.meta.total!==result.data.length||
    (result.meta.page!==undefined&&result.meta.page!==1)||
    (result.meta.pageCount!==undefined&&(!Number.isSafeInteger(result.meta.pageCount)||result.meta.pageCount>1||result.meta.pageCount<0)))throw Error('Incomplete adjustment history');
 return result.data;
}
export function summarizeAdjustments(refunds,disputes,charge){
 const seen=new Set();let processedMinor=0,pendingMinor=0,failedCount=0,openCount=0;
 if(!Array.isArray(refunds)||!Array.isArray(disputes)||refunds.length>100||disputes.length>100)throw Error('Invalid adjustment lists');
 for(const row of refunds){
  const id=transactionId(row?.id);
  if(!id||seen.has('r:'+id)||!providerIdentity(row,charge.paystack_transaction_id,charge.environment,charge.currency)||!positive(row.amount)||row.amount>charge.amount_minor)throw Error('Invalid refund identity or amount');
  seen.add('r:'+id);
  if(row.status==='processed')processedMinor+=row.amount;
  else if(REFUND_PENDING.has(row.status))pendingMinor+=row.amount;
  else if(row.status==='failed')failedCount++;
  else throw Error('Unknown refund state');
  if(!Number.isSafeInteger(processedMinor+pendingMinor)||processedMinor+pendingMinor>charge.amount_minor)throw Error('Refund totals exceed original payment');
 }
 for(const row of disputes){
  const id=transactionId(row?.id);
  if(!id||seen.has('d:'+id)||!providerIdentity(row,charge.paystack_transaction_id,charge.environment,charge.currency)||
     (row.transaction_reference!=null&&row.transaction_reference!==charge.reference)||
     (row.transaction?.reference!==undefined&&row.transaction.reference!==charge.reference))throw Error('Invalid dispute identity');
  seen.add('d:'+id);
  if(DISPUTE_OPEN.has(row.status))openCount++;
  else if(!['resolved','archived'].includes(row.status))throw Error('Unknown dispute state');
 }
 return {refunds:{count:refunds.length,processedMinor,pendingMinor,failedCount},disputes:{count:disputes.length,openCount}};
}

// Staff authorization is enforced by the HTTP handler before calling this
// read-only audit. The reference must belong to the configured property.
export async function auditPayment({base,headers,property,reference,env,request=fetch}){
 if(!validAuditReference(reference)||typeof property!=='string'||!UUID.test(property))throw Error('Invalid audit scope');
 const kind=reference.startsWith('food-')?'food':'room';
 const fields=kind==='room'?'reference,property_id,amount_minor,currency,status,paid_at,payment_provider,provider_session_id':'reference,property_id,amount_minor,paid_at';
 const scope='property_id=eq.'+encodeURIComponent(property)+'&reference=eq.'+encodeURIComponent(reference);
 const local=await readOne(base,headers,(kind==='room'?'hotel_checkout_sessions':'hotel_food_purchases')+'?'+scope+'&select='+fields+'&limit=2',request);
 if(!local)return null;
 if(local.reference!==reference||local.property_id!==property||!positive(local.amount_minor)||
    (kind==='room'&&(!supportsRoomCurrency(local.currency)||!ROOM_STATES.has(local.status))))throw Error('Invalid scoped payment record');
 if(kind==='room'&&local.payment_provider==='stripe')return auditStripePayment({base,headers,property,reference,local,env,request});
 if(kind==='room'&&local.payment_provider!=null&&local.payment_provider!=='paystack')throw Error('Unsupported payment provider');
 const localPaid=kind==='room'?local.status==='verified':typeof local.paid_at==='string'&&Number.isFinite(Date.parse(local.paid_at));
 const currency=kind==='room'?local.currency:'NGN';
 const result={reference,kind,currency,amountMinor:local.amount_minor,localState:kind==='room'?local.status:localPaid?'paid':'unpaid',
  ledgerState:'missing',providerState:'unavailable',adjustmentsComplete:false,refunds:null,disputes:null,unadjustedPaymentMinor:null,remainingAfterRefundsMinor:null,issues:[]};
 const ledger=await readOne(base,headers,'paystack_verified_charges?reference=eq.'+encodeURIComponent(reference)+'&select=reference,paystack_transaction_id,amount_minor,currency,environment&limit=2',request);
 if(ledger){
  result.ledgerState=ledger.reference!==reference||ledger.currency!==currency||ledger.amount_minor!==local.amount_minor||!transactionId(ledger.paystack_transaction_id)||!['test','live'].includes(ledger.environment)?'conflict':ledger.environment==='test'?'sandbox':'historical_match';
 }
 const finish=(state,...issues)=>({...result,state,issues:[...new Set([...result.issues,...issues])]});
 if(result.ledgerState==='sandbox')return finish('sandbox_only','test_payment');
 if(result.ledgerState==='conflict')return finish('review','ledger_conflict');
 if(isNonProduction(env)||paymentMode(env.PAYSTACK_SECRET_KEY)!=='live')return finish('unavailable','live_verification_unavailable');
 const key=env.PAYSTACK_SECRET_KEY;
 try{
  const response=await get(providerBase+'/transaction/verify/'+encodeURIComponent(reference),{Authorization:'Bearer '+key,Accept:'application/json'},request);
  const body=await providerJson(response).catch(()=>null);
  if(response.status===404||(response.status===400&&body?.status===false&&/^(transaction reference not found|transaction not found)[.!]?$/i.test(String(body.message||'').trim()))){
   result.providerState='not_found';return ledger||localPaid?finish('review','missing_provider_payment'):finish('pending');
  }
  const tx=body?.data;
  if(!response.ok||body?.status!==true||tx?.reference!==reference||tx.domain!=='live')return finish('unavailable','invalid_provider_response');
  if(PENDING.has(tx.status)||FAILED.has(tx.status)){
   result.providerState=PENDING.has(tx.status)?'pending':'failed';
   return ledger||localPaid?finish('review','local_provider_state_conflict'):finish(result.providerState);
  }
  const status=typeof tx.status==='string'?tx.status.toLowerCase().replaceAll(' ','_'):'';
  if(!['success','reversed','reversal_pending'].includes(status))return finish('unavailable','unknown_provider_state');
  result.providerState=status;
  // Identity validation for reversals must not convert them into paid states.
  const charge=verifiedCharge({...tx,status:'success'},reference,key);
  if(!charge||charge.currency!==currency||charge.amount_minor!==local.amount_minor)return finish('review','provider_amount_or_identity_mismatch');
  if(ledger&&!sameCharge(ledger,charge))return finish('review','ledger_provider_identity_conflict');
  result.providerTransactionId=charge.paystack_transaction_id;
  result.ledgerState=ledger?'matched':'missing';
  if(!ledger)result.issues.push('unrecorded_provider_payment');
  if(!localPaid)result.issues.push('local_settlement_pending');
  try{
   const [refunds,disputes]=await Promise.all([adjustmentList('refund',charge,key,request),adjustmentList('dispute',charge,key,request)]);
   Object.assign(result,summarizeAdjustments(refunds,disputes,charge),{adjustmentsComplete:true});
  }catch{return finish('review','adjustment_history_unavailable');}
  if(result.disputes.count)return finish('disputed',result.disputes.openCount?'open_dispute':'resolved_dispute_requires_review');
  if(status==='reversal_pending'||result.refunds.pendingMinor>0)return finish('refund_pending','refund_in_progress');
  if(status==='reversed')return finish('reversed','provider_reversed');
  // Only a complete, currently successful, locally matched payment with no
  // adjustment uncertainty can contribute to the unadjusted payment measure.
  if(!ledger||!localPaid)return finish('review');
  result.remainingAfterRefundsMinor=charge.amount_minor-result.refunds.processedMinor;
  if(result.refunds.processedMinor>0)return finish('refunded','refund_recorded');
  result.unadjustedPaymentMinor=charge.amount_minor;
  return finish('verified_current');
 }catch{return finish('unavailable','provider_unavailable');}
}
