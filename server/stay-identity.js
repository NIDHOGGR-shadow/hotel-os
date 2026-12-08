import {checkoutReference} from './checkout-attempt.js';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {receiptIdentityFields} from './worthkind-identity.js';
import {validPaidAt} from './payment-integrity.js';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const CURRENCY=/^[A-Z]{3}$/;
function bodyOf(req){
 let body=req.body;
 if(typeof body==='string'){
  if(Buffer.byteLength(body,'utf8')>512)return null;
  try{body=JSON.parse(body)}catch{return null}
 }
 return body&&typeof body==='object'&&!Array.isArray(body)&&Object.keys(body).length===1&&
  typeof body.checkoutAttemptId==='string'&&body.checkoutAttemptId.length===36?body:null;
}
function originAllowed(req,env){
 if(req.headers?.['sec-fetch-site']==='cross-site')return false;
 const origin=req.headers?.origin;
 if(origin===undefined)return true;
 if(typeof origin!=='string')return false;
 try{
  const expected=new URL(env.HOTEL_PUBLIC_BASE_URL||env.HOTEL_PUBLIC_URL);
  return expected.protocol==='https:'&&!expected.username&&!expected.password&&origin===expected.origin;
 }catch{return false}
}
async function one(db,table,filters,request){
 const r=await request(db.url+'/rest/v1/'+table+'?'+new URLSearchParams({...filters,limit:'2'}),{
  method:'GET',headers:supabaseAdminHeaders(db),redirect:'error',signal:AbortSignal.timeout(10000)
 });
 if(!r.ok)throw Error('Stay identity record unavailable');
 const rows=await r.json();
 if(!Array.isArray(rows)||rows.length>1||rows.some(x=>!x||typeof x!=='object'||Array.isArray(x)))throw Error('Ambiguous stay identity record');
 return rows[0]??null;
}

// Recover the same reservation identity from the original high-entropy booking
// credential. A transfer token, QR token, payment reference or guest name is not
// authorization. No payment provider requests, settlement, charge, or redeem.
export async function handleStayIdentity(req,res,env=process.env,request=fetch){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 const reply=(status,body)=>res.status(status).json(body);
 const unavailable=()=>reply(404,{error:'Stay identity unavailable. Open your original booking or contact the hotel.'});
 if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(405,{error:'Method not allowed'})}
 if(!originAllowed(req,env))return reply(403,{error:'Use the hotel website'});
 const ct=req.headers?.['content-type'];
 if(typeof ct!=='string'||ct.split(';')[0].trim().toLowerCase()!=='application/json')return reply(415,{error:'JSON required'});
 const body=bodyOf(req),property=typeof env.HOTEL_PROPERTY_ID==='string'?env.HOTEL_PROPERTY_ID.toLowerCase():null;
 const db=supabaseAdminConfig(env);
 if(!db||!UUID.test(property||''))return reply(503,{error:'Stay identity unavailable'});
 const reference=body&&checkoutReference(property,body.checkoutAttemptId);
 if(!reference)return reply(422,{error:'Use the original stay credential'});
 if(env.VERCEL_ENV!=='production'||env.HOTEL_REAL_PROPERTY_VERIFIED!=='true'||env.HOTEL_WORTHKIND_IDENTITY_ENABLED!=='true')
  return reply(503,{serviceIdentityStatus:'unavailable'});
 const scope={property_id:'eq.'+property};
 try{
  // Deliberately do not select payment_provider: older deployed Paystack schemas
  // lack that column. Select the provider from the verified financial posting.
  const checkout=await one(db,'hotel_checkout_sessions',{...scope,reference:'eq.'+reference,status:'eq.verified',
   select:'reference,property_id,reservation_id,status,amount_minor,currency,paid_at'},request);
  if(!checkout||checkout.reference!==reference||checkout.property_id!==property||checkout.status!=='verified'||
     !UUID.test(checkout.reservation_id||'')||!Number.isSafeInteger(checkout.amount_minor)||checkout.amount_minor<=0||
     !CURRENCY.test(checkout.currency||'')||!validPaidAt(checkout.paid_at))return unavailable();
  const stay=await one(db,'reservations',{...scope,id:'eq.'+checkout.reservation_id,select:'id,property_id,status,currency'},request);
  if(!stay||stay.id!==checkout.reservation_id||stay.property_id!==property||
    !['confirmed','checked_in'].includes(stay.status)||stay.currency!==checkout.currency)return unavailable();
  const folio=await one(db,'folios',{...scope,reservation_id:'eq.'+stay.id,select:'id,property_id,reservation_id'},request);
  if(!folio||!UUID.test(folio.id||'')||folio.property_id!==property||folio.reservation_id!==stay.id)return unavailable();
  const tx=await one(db,'payment_transactions',{...scope,folio_id:'eq.'+folio.id,provider_reference:'eq.'+reference,
   select:'id,property_id,folio_id,provider,provider_reference,amount_minor,currency,status,verified_at'},request);
  if(!tx||!UUID.test(tx.id||'')||tx.property_id!==property||tx.folio_id!==folio.id||tx.provider_reference!==reference||
     !['paystack','stripe'].includes(tx.provider)||tx.status!=='verified'||tx.amount_minor!==checkout.amount_minor||
     tx.currency!==checkout.currency||!validPaidAt(tx.verified_at))return unavailable();
  const entry=await one(db,'folio_entries',{...scope,folio_id:'eq.'+folio.id,kind:'eq.payment',source_id:'eq.'+tx.id,
   select:'property_id,folio_id,kind,source_id,amount_minor'},request);
  if(!entry||entry.property_id!==property||entry.folio_id!==folio.id||entry.kind!=='payment'||entry.source_id!==tx.id||
     entry.amount_minor!==tx.amount_minor)return unavailable();
  // The shared provider ledger is consulted only after the property-scoped
  // financial record is matched. Never silently fall back to another provider.
  const ledgerTable=tx.provider==='stripe'?'stripe_verified_charges':'paystack_verified_charges';
  const ledger=await one(db,ledgerTable,{reference:'eq.'+reference,select:'reference,amount_minor,currency,environment,paid_at'},request);
  if(!ledger||ledger.reference!==reference||ledger.environment!=='live'||ledger.amount_minor!==tx.amount_minor||
     ledger.currency!==tx.currency||!validPaidAt(ledger.paid_at))return unavailable();
  const identity=await receiptIdentityFields({env,tenantId:property,type:'stay',recordId:stay.id.toLowerCase()},request);
  if(identity.serviceIdentityStatus!=='ready')return reply(503,{serviceIdentityStatus:'unavailable'});
  // Signed record identity is not current provider status or fulfillment proof.
  return reply(200,{reservationId:stay.id,...identity,identityPurpose:'stay_identifier'});
 }catch{return reply(503,{serviceIdentityStatus:'unavailable'})}
}
