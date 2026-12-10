import {supportsRoomCurrency} from './room-currency.js';
import {transactionId,validPaidAt,sameCharge,verifiedCharge,isNonProduction} from './payment-integrity.js';

const FOOD=/^food-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const RECEIPT=/^(hotel|food)-[a-f0-9-]{36}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const orderFields='reference,property_id,amount_minor,item_name,quantity,delivery_kind,delivery_label,paid_at';
const scope=(property,reference)=>'property_id=eq.'+encodeURIComponent(property)+'&reference=eq.'+encodeURIComponent(reference);
const positive=n=>Number.isSafeInteger(n)&&n>0;
const sameTime=(a,b)=>!!validPaidAt(a)&&!!validPaidAt(b)&&Date.parse(a)===Date.parse(b);

async function rowsOf(base,headers,path,request,options={}){
 const result=await request(base+'/rest/v1/'+path,{method:'GET',...options,headers:{...headers,...options.headers},signal:AbortSignal.timeout(10000)});
 if(!result.ok)throw Error('Payment storage unavailable');
 const rows=await result.json();
 if(!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Ambiguous payment storage response');
 return rows;
}
export async function readFoodOrder(base,headers,property,reference,request){
 if(typeof property!=='string'||!UUID.test(property)||typeof reference!=='string'||!FOOD.test(reference))throw Error('Invalid food checkout scope');
 const rows=await rowsOf(base,headers,'hotel_food_purchases?'+scope(property,reference)+'&select='+orderFields+'&limit=2',request);
 const row=rows[0]??null;
 if(row&&(row.reference!==reference||row.property_id!==property||!positive(row.amount_minor)))throw Error('Invalid food order record');
 return row;
}
const matchesOrder=(row,property,charge)=>!!row&&row.reference===charge.reference&&row.property_id===property&&row.amount_minor===charge.amount_minor;
const acceptedCharge=charge=>!!charge&&typeof charge.reference==='string'&&FOOD.test(charge.reference)&&transactionId(charge.paystack_transaction_id)===charge.paystack_transaction_id&&positive(charge.amount_minor)&&charge.currency==='NGN'&&charge.environment==='live'&&!!validPaidAt(charge.paid_at);

// A single database transaction records the verified charge and paid order.
export async function settleFoodCharge(base,headers,property,charge,request){
 if(!UUID.test(property||'')||!acceptedCharge(charge))return {state:'review'};
 const response=await request(base+'/rest/v1/rpc/hotel_settle_food_payment',{
  method:'POST',headers,signal:AbortSignal.timeout(10000),
  body:JSON.stringify({p_property:property,p_reference:charge.reference,p_transaction_id:charge.paystack_transaction_id,
   p_amount_minor:charge.amount_minor,p_currency:charge.currency,p_environment:charge.environment,p_paid_at:charge.paid_at})
 });
 if(!response.ok)throw Error('Food settlement unavailable');
 const result=await response.json();
 if(result?.state==='unknown'||result?.state==='review')return {state:result.state};
 const order=result?.order;
 return result?.state==='settled'&&matchesOrder(order,property,charge)&&sameTime(order.paid_at,charge.paid_at)
  ?{state:'settled',order}:{state:'review'};
}

export function fulfillmentVerified(row,ledger,reference,property,tx,env){
 if(isNonProduction(env)||!/^sk_live_[A-Za-z0-9]+$/.test(env.PAYSTACK_SECRET_KEY||'')||!row||!RECEIPT.test(reference)||row.reference!==reference||row.property_id!==property||!positive(row.amount_minor))return false;
 const charge=verifiedCharge(tx,reference,env.PAYSTACK_SECRET_KEY);
 if(!charge||charge.currency!==(reference.startsWith('food-')?'NGN':row.currency)||charge.amount_minor!==row.amount_minor||!sameCharge(ledger,charge))return false;
 return reference.startsWith('food-')?sameTime(row.paid_at,charge.paid_at):row.status==='verified'&&supportsRoomCurrency(row.currency);
}

// The unique reference constraint is the fulfillment arbiter. A successful
// HTTP response without the expected inserted row is not a new redemption.
export async function insertRedemption(base,headers,property,reference,staffUserId,request){
 if(!UUID.test(property||'')||!UUID.test(staffUserId||'')||!RECEIPT.test(reference||''))throw Error('Invalid redemption scope');
 const rows=await rowsOf(base,headers,'hotel_receipt_redemptions?on_conflict=reference&select=reference,property_id,staff_user_id,redeemed_at',request,{
  method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify({reference,property_id:property,staff_user_id:staffUserId})
 });
 if(!rows.length)return null;
 const row=rows[0];
 if(row.reference!==reference||row.property_id!==property||row.staff_user_id!==staffUserId||!validPaidAt(row.redeemed_at))throw Error('Redemption could not be confirmed');
 return row.redeemed_at;
}
