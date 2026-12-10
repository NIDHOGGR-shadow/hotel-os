import {createHash} from 'node:crypto';
import {supabaseAdminHeaders} from './supabase-admin.js';

const UUID4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_AMOUNT=100000000000;
const STATES=new Set(['pending','initialized','verified','failed','expired','manual_review']);

// One stable, property-scoped reference per high-entropy client attempt ID.
// Neither mutable guest details nor rotating provider credentials affect it.
// An existing checkout is never reinitialized, even with changed input.
export function checkoutAttempt(body,property,nights){
 if(body.checkoutAttemptId===undefined&&body.quotedRateMinor===undefined)return {legacy:true};
 const id=body.checkoutAttemptId,rate=body.quotedRateMinor;
 if(typeof id!=='string'||!UUID4.test(id)||!Number.isSafeInteger(rate)||rate<=0||
    !Number.isInteger(nights)||nights<1||nights>30||rate*nights>MAX_AMOUNT)return null;
 return {legacy:false,reference:checkoutReference(property,id),quotedRateMinor:rate,amountMinor:rate*nights};
}

export function checkoutReference(property,id){
 if(typeof id!=='string'||!UUID4.test(id))return null;
 const h=createHash('sha256').update('hotel-os:checkout:v1:'+property.toLowerCase()+':'+id.toLowerCase()).digest('hex').slice(0,32);
 const uuid=h.slice(0,8)+'-'+h.slice(8,12)+'-8'+h.slice(13,16)+'-a'+h.slice(17,20)+'-'+h.slice(20,32);
 return 'hotel-'+uuid;
}

export async function findCheckoutAttempt(db,reference,request){
 const query=new URLSearchParams({reference:'eq.'+reference,property_id:'eq.'+db.property,select:'reference,status,expires_at,payment_provider',limit:'2'});
 const response=await request(db.url+'/rest/v1/hotel_checkout_sessions?'+query,{
  method:'GET',headers:supabaseAdminHeaders(db),signal:AbortSignal.timeout(10000)
 });
 if(!response.ok)throw Error('Checkout lookup unavailable');
 const rows=await response.json();
 if(!Array.isArray(rows)||rows.length>1)throw Error('Ambiguous checkout record');
 if(rows.length===0)return null;
 const row=rows[0];
 if(row?.reference!==reference||!STATES.has(row.status))throw Error('Invalid checkout record');
 return row;
}

export function recoveryResponse(reference,state='unknown',provider=null){
 const status=STATES.has(state)?state:'unknown';
 const assigned=['paystack','stripe'].includes(provider)?provider:null;
 const providerQuery=assigned?'&provider='+assigned:'';
 return {reference,checkoutState:status,recoveryRequired:true,
  ...(assigned?{provider:assigned}:{}),
  paymentStatusUrl:'/payment-callback.html?reference='+encodeURIComponent(reference)+providerQuery,
  error:'A payment attempt may already exist. Check its status before starting another payment.'};
}

// The quoted RPC creates a new hold inside one database transaction. Its
// unique reference is the durable arbiter even when two workers race.
// Never initialize Paystack after a lookup/RPC response whose outcome is unknown.
export async function allocateCheckoutAttempt(db,attempt,params,request,rpc,quoteFunction='hotel_create_quoted_checkout'){
 try{
  const existing=await findCheckoutAttempt(db,attempt.reference,request);
  if(existing)return {status:409,body:recoveryResponse(attempt.reference,existing.status,existing.payment_provider)};
  const rows=await rpc(db,quoteFunction,{
   ...params,p_reference:attempt.reference,p_quoted_rate_minor:attempt.quotedRateMinor
  },request);
  return {status:200,rows};
 }catch(error){
  try{
   const existing=await findCheckoutAttempt(db,attempt.reference,request);
   if(existing)return {status:409,body:recoveryResponse(attempt.reference,existing.status,existing.payment_provider)};
   if(error?.code===422)return {status:422,body:{error:error.message}};
  }catch{}
  if(error?.code===409)return {status:409,body:{error:error.message}};
  return {status:503,body:recoveryResponse(attempt.reference)};
 }
}
