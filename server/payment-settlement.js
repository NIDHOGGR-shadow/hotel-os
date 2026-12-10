import {supportsRoomCurrency} from './room-currency.js';
import {isNonProduction,paymentMode,readProviderJson,verifiedCharge,persistVerifiedCharge} from './payment-integrity.js';

const PROPERTY=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const ROOM=/^hotel-[a-f0-9-]{36}$/;
const REFERENCE=/^[A-Za-z0-9.=-]{1,120}$/;
const fail=(status,error)=>({status,error});

// Verify independently before storing any provider charge. A repeated
// reference must match the already persisted transaction identity exactly.
export async function verifyWebhookCharge(payment,env,base,headers,request){
 const mode=paymentMode(env.PAYSTACK_SECRET_KEY);
 if(!mode||(isNonProduction(env)&&mode==='live'))return fail(503,'Payment verification unavailable in this environment');
 if(typeof payment?.reference!=='string'||!REFERENCE.test(payment.reference))return fail(422,'Invalid payment reference');
 const response=await request('https://api.paystack.co/transaction/verify/'+encodeURIComponent(payment.reference),{
  method:'GET',headers:{Authorization:'Bearer '+env.PAYSTACK_SECRET_KEY,Accept:'application/json'},signal:AbortSignal.timeout(10000)
 });
 if(!response.ok)return fail(503,'Payment verification temporarily unavailable');
 const verified=await readProviderJson(response);
 const tx=verified?.data,charge=verifiedCharge(tx,payment.reference,env.PAYSTACK_SECRET_KEY);
 if(verified?.status!==true||!charge||
    (payment.amount!==undefined&&(!Number.isSafeInteger(payment.amount)||payment.amount!==charge.amount_minor))||
    (payment.currency!==undefined&&payment.currency!==charge.currency))return fail(422,'Payment details did not match Paystack verification');
 // Food settlement owns its ledger insert in the same transaction as the order.
 if(!/^food-[a-f0-9-]{36}$/.test(charge.reference)&&!await persistVerifiedCharge(base,headers,charge,request))return fail(409,'Stored payment identity conflicts with provider verification');
 return {status:200,charge,transaction:tx};
}

// The existing database RPC owns the atomic reservation and folio settlement.
// Scope access to the configured hotel before invoking the privileged RPC.
export async function settleRoomCharge(charge,env,base,headers,request){
 if(!charge||!ROOM.test(charge.reference||''))return fail(422,'Invalid room payment');
 const mode=paymentMode(env.PAYSTACK_SECRET_KEY);
 if(!mode||charge.environment!==mode||(isNonProduction(env)&&mode==='live'))return fail(422,'Payment environment mismatch');
 if(env.VERCEL_ENV==='production'&&mode!=='live')return {status:200,bookingStatus:'sandbox_only_no_booking'};
 const property=env.HOTEL_PROPERTY_ID;
 if(typeof property!=='string'||!PROPERTY.test(property))return fail(503,'Hotel property is not configured');
 const lookup=await request(base+'/rest/v1/hotel_checkout_sessions?reference=eq.'+encodeURIComponent(charge.reference)+'&property_id=eq.'+encodeURIComponent(property)+'&select=reference,amount_minor,currency,status&limit=2',{
  method:'GET',headers,signal:AbortSignal.timeout(10000)
 });
 if(!lookup.ok)return fail(503,'Booking lookup temporarily unavailable');
 const sessions=await lookup.json();
 if(!Array.isArray(sessions)||sessions.length>1)return fail(503,'Ambiguous checkout records');
 if(!sessions.length)return {status:200,bookingStatus:'unknown'};
 const session=sessions[0];
 if(!session||session.reference!==charge.reference||session.amount_minor!==charge.amount_minor||session.currency!==charge.currency||!supportsRoomCurrency(charge.currency))return {status:200,bookingStatus:'manual_review'};
 const settled=await request(base+'/rest/v1/rpc/hotel_complete_checkout',{
  method:'POST',headers,body:JSON.stringify({p_reference:charge.reference,p_amount_minor:charge.amount_minor,p_currency:charge.currency}),signal:AbortSignal.timeout(12000)
 });
 if(!settled.ok)return fail(503,'Booking reconciliation temporarily unavailable');
 const bookingStatus=await settled.json();
 if(!['confirmed','unknown','manual_review'].includes(bookingStatus))return fail(503,'Unrecognized settlement result');
 return {status:200,bookingStatus};
}
