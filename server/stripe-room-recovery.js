import {config,resolveStaff} from './staff-reconciliation.js';
import {supabaseAdminHeaders} from './supabase-admin.js';
import {retrieveStripeSession,stripeChargeEvidence} from './stripe-payments.js';
import {stripeLiveVerification} from './stripe-audit.js';
import {readStripeRoomRecovery,recoverStripeRoomEvidence} from './stripe-settlement-evidence.js';

const REF=/^hotel-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SESSION=/^cs_live_[A-Za-z0-9]{1,240}$/;
const FINANCE_RECOVERY=new Set(['owner','accountant']);
const REVIEWABLE=new Set(['pending','initialized','failed','expired','manual_review']);
function reply(res,status,body){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 return res.status(status).json(body);
}
function input(req){
 let b=req.body;
 if(typeof b==='string'){
  if(Buffer.byteLength(b,'utf8')>1024)return null;
  try{b=JSON.parse(b)}catch{return null}
 }
 if(!b||typeof b!=='object'||Array.isArray(b)||Object.keys(b).length!==3||
    typeof b.reference!=='string'||!REF.test(b.reference)||
    typeof b.stripeSessionId!=='string'||!SESSION.test(b.stripeSessionId)||
    b.confirm!=='RECOVER '+b.reference+' '+b.stripeSessionId)return null;
 return b;
}
function allowedOrigin(req,env){
 if(req.headers?.['sec-fetch-site']==='cross-site')return false;
 const origin=req.headers?.origin;
 if(origin===undefined)return true;
 if(typeof origin!=='string')return false;
 try{
  const expected=new URL(env.HOTEL_PUBLIC_BASE_URL||env.HOTEL_PUBLIC_URL);
  return expected.protocol==='https:'&&!expected.username&&!expected.password&&origin===expected.origin;
 }catch{return false}
}

// No checkout creation, refund, capture, reservation confirmation, notification
// or fulfillment. This repairs missing provider identity and preserves evidence
// for an already captured live room payment, independently of admission flags.
export async function handleStripeRoomRecovery(req,res,env=process.env,request=fetch){
 if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(res,405,{error:'Method not allowed'})}
 if(!allowedOrigin(req,env))return reply(res,403,{error:'Use the hotel website'});
 const contentType=req.headers?.['content-type'];
 if(typeof contentType!=='string'||contentType.split(';')[0].trim().toLowerCase()!=='application/json')return reply(res,415,{error:'JSON required'});
 const b=input(req);
 if(!b)return reply(res,422,{error:'Confirm the exact room payment reference and Stripe session'});
 const db=config(env);
 if(!db)return reply(res,503,{error:'Finance recovery unavailable'});
 const ctx={base:db.url,headers:supabaseAdminHeaders(db),property:db.property,request};
 try{
  const staff=await resolveStaff(req,db,request,FINANCE_RECOVERY);
  if(!staff)return reply(res,403,{error:'Owner or accountant authorization required'});
  if(!stripeLiveVerification(env))return reply(res,503,{error:'Live Stripe recovery is not configured'});
  const stored=await readStripeRoomRecovery({...ctx,reference:b.reference});
  if(!stored||stored.reference!==b.reference||stored.property_id!==db.property||stored.payment_provider!=='stripe')
   return reply(res,404,{error:'Room payment unavailable'});
  if(!REVIEWABLE.has(stored.status)||!Number.isSafeInteger(stored.amount_minor)||stored.amount_minor<=0||!(/^[A-Z]{3}$/).test(stored.currency||'')||
     (stored.provider_session_id!==null&&(stored.provider_session_id!==b.stripeSessionId||stored.status!=='manual_review')))
   return reply(res,409,{error:'This payment already has a binding or needs a different reconciliation action'});
  const session=await retrieveStripeSession(b.stripeSessionId,env.STRIPE_SECRET_KEY,request);
  const evidence=stripeChargeEvidence(session,{reference:b.reference,amountMinor:stored.amount_minor,currency:stored.currency,environment:'live'});
  if(!evidence||evidence.stripe_checkout_session_id!==b.stripeSessionId)
   return reply(res,409,{error:'A matching captured live payment could not be verified'});
  const confirmed=await resolveStaff(req,db,request,FINANCE_RECOVERY);
  if(!confirmed||confirmed.userId!==staff.userId)return reply(res,403,{error:'Finance authorization changed'});
  const {ledger}=await recoverStripeRoomEvidence({...ctx,stored,evidence});
  return reply(res,200,{reference:b.reference,paymentProvider:'stripe',bookingStatus:'manual_review',
   evidenceRecorded:true,bookingConfirmed:false,amountMinor:ledger.amount_minor,currency:ledger.currency,
   paidAt:ledger.paid_at,instruction:'Payment evidence recovered. Review inventory, folio and reservation before any fulfillment.'});
 }catch{return reply(res,503,{error:'Recovery outcome is uncertain. Check the same reference before retrying.'})}
}
