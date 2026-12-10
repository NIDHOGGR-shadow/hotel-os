import {supportsRoomCurrency} from './room-currency.js';
import {paymentMode,readProviderJson,verifiedCharge,sameCharge} from './payment-integrity.js';

const PROPERTY=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const PENDING=new Set(['pending','ongoing','processing','queued']);
const FAILED=new Set(['failed','abandoned','timeout']);
const ROOM_STATES=new Set(['pending','initialized','verified','expired','failed','manual_review']);

// API success is not payment success. Do not turn unknown gateway outcomes into
// authorization to pay again or deliver value.
export async function observePayment(response,reference,key){
 const mode=paymentMode(key);
 if(!mode)throw Error('Invalid payment environment');
 if(response.status===404)return {state:'pending'};
 if(!response.ok){
  const body=await readProviderJson(response).catch(()=>null);
  if(response.status===400&&body?.status===false&&typeof body.message==='string'&&
     /^(transaction reference not found|transaction not found)[.!]?$/i.test(body.message.trim()))return {state:'pending'};
  throw Error('Provider unavailable');
 }
 const body=await readProviderJson(response),tx=body?.data;
 if(body?.status!==true||!tx||tx.reference!==reference||tx.domain!==mode)throw Error('Invalid provider response');
 if(PENDING.has(tx.status))return {state:'pending'};
 if(FAILED.has(tx.status))return {state:'failed'};
 if(tx.status==='reversed')return {state:'reversed'};
 const charge=verifiedCharge(tx,reference,key);
 if(!charge)throw Error('Invalid payment verification');
 return {state:'verified',transaction:tx,charge};
}

async function readOne(base,headers,path,request){
 const response=await request(base+'/rest/v1/'+path,{method:'GET',headers,signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('Payment storage unavailable');
 const rows=await response.json();
 if(!Array.isArray(rows)||rows.length>1)throw Error('Ambiguous payment record');
 return rows[0]??null;
}
// A verified checkout is historical payment evidence, not current room authority.
export async function readCurrentStay(base,headers,property,session,request){
 if(!session||session.property_id!==property||!PROPERTY.test(session.reservation_id||'')||!supportsRoomCurrency(session.currency)||
    !Number.isSafeInteger(session.amount_minor)||session.amount_minor<=0)return null;
 const stay=await readOne(base,headers,'reservations?property_id=eq.'+encodeURIComponent(property)+'&id=eq.'+encodeURIComponent(session.reservation_id)+'&select=id,property_id,status,currency,total_minor&limit=2',request);
 if(!stay||stay.id!==session.reservation_id||stay.property_id!==property||stay.currency!==session.currency||stay.total_minor!==session.amount_minor||
    !['confirmed','checked_in','checked_out','cancelled','no_show'].includes(stay.status))return null;
 return stay;
}
export async function readLedgerMatch(base,headers,charge,request){
 const row=await readOne(base,headers,'paystack_verified_charges?reference=eq.'+encodeURIComponent(charge.reference)+'&select=reference,paystack_transaction_id,amount_minor,currency,environment&limit=2',request);
 return row===null?'missing':sameCharge(row,charge)?'matched':'conflict';
}

// Scope the booking before reading the shared payment ledger. This read-only
// path cannot confirm reservations, allocate rooms or create another charge.
export async function roomPaymentEvidence(base,headers,property,charge,request){
 const pending={paymentStatus:'verified',bookingConfirmed:false};
 const review={paymentStatus:'review',bookingConfirmed:false};
 if(typeof property!=='string'||!PROPERTY.test(property))throw Error('Invalid property configuration');
 const row=await readOne(base,headers,'hotel_checkout_sessions?reference=eq.'+encodeURIComponent(charge.reference)+'&property_id=eq.'+encodeURIComponent(property)+'&select=reference,property_id,status,amount_minor,currency,reservation_id&limit=2',request);
 if(!row)return pending;
 if(row.reference!==charge.reference||row.property_id!==property||!supportsRoomCurrency(row.currency)||charge.currency!==row.currency||row.amount_minor!==charge.amount_minor||!ROOM_STATES.has(row.status))return review;
 const ledger=await readLedgerMatch(base,headers,charge,request);
 if(ledger==='conflict')return review;
 if(['expired','failed','manual_review'].includes(row.status))return review;
 if(ledger==='missing')return pending;
 const stay=row.status==='verified'?await readCurrentStay(base,headers,property,row,request):null;
 if(row.status==='verified'&&!stay)return review;
 const confirmed=!!stay&&['confirmed','checked_in'].includes(stay.status);
 const receipt={reference:charge.reference,amountMinor:charge.amount_minor,currency:row.currency,paidAt:charge.paid_at,
  ...(stay?{reservationId:stay.id}:{})};
 return {...pending,bookingConfirmed:confirmed,...(stay&&!confirmed?{bookingStatus:stay.status}:{}),receipt};
}
