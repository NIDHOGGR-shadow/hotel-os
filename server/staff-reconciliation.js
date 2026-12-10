import {supportsRoomCurrency} from './room-currency.js';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {auditPayment,validAuditReference} from './payment-audit.js';
import {readCurrentStay} from './payment-observation.js';
import {executeRefund,readRefundStatus,refundExecutionEnabled,validRefundRequest} from './payment-refund.js';
import {executeStripeRefund,stripeRefundExecutionEnabled} from './stripe-refund.js';
import {transactionId,validPaidAt} from './payment-integrity.js';

const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const ROOM_STATES=new Set(['pending','initialized','verified','failed','expired','manual_review']);
const ALLOWED_ROLES=new Set(['owner','manager','accountant']);
function reply(res,code,body){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 return res.status(code).json(body);
}
export function config(env){
 const db=supabaseAdminConfig(env);
 const property=env.HOTEL_PROPERTY_ID;
 const publicKey=env.SUPABASE_PUBLISHABLE_KEY||env.SUPABASE_ANON_KEY;
 if(!db||typeof publicKey!=='string'||publicKey.length<20||
    (publicKey.startsWith('sb_')&&!publicKey.startsWith('sb_publishable_'))||
    !UUID.test(property||''))return null;
 return {...db,property:property.toLowerCase(),publicKey};
}
const publicHeaders=db=>({
 apikey:db.publicKey,'Content-Type':'application/json',Accept:'application/json'
});
async function supabaseGet(db,path,request){
 const result=await request(db.url+path,{
  method:'GET',headers:supabaseAdminHeaders(db),signal:AbortSignal.timeout(10000)
 });
 if(!result.ok)throw Error('Storage unavailable');
 const value=await result.json();
 if(!Array.isArray(value))throw Error('Unexpected storage response');
 return value;
}
async function roleFor(db,userId,request,allowedRoles=ALLOWED_ROLES){
 if(!UUID.test(userId||''))return null;
 const query='/rest/v1/staff_memberships?user_id=eq.'+encodeURIComponent(userId)+
   '&property_id=eq.'+encodeURIComponent(db.property)+'&active=is.true&select=role&limit=1';
 const rows=await supabaseGet(db,query,request);
 return rows.length===1&&allowedRoles.has(rows[0]?.role)?rows[0].role:null;
}
export async function handleStaffLogin(req,res,env=process.env,request=fetch){
 if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(res,405,{error:'Method not allowed'});}
 const db=config(env);
 if(!db)return reply(res,503,{error:'Staff sign-in is not configured.'});
 const body=req.body&&typeof req.body==='object'&&!Array.isArray(req.body)?req.body:null;
 const email=typeof body?.email==='string'?body.email.trim().toLowerCase():'';
 const password=body?.password;
 if(JSON.stringify(body||{}).length>4096||email.length>254||!EMAIL.test(email)||
    typeof password!=='string'||password.length<6||password.length>256)
  return reply(res,422,{error:'Enter a valid staff email and password.'});
 try{
   const result=await request(db.url+'/auth/v1/token?grant_type=password',{
    method:'POST',headers:publicHeaders(db),
    body:JSON.stringify({email,password}),signal:AbortSignal.timeout(12000)
   });
   if(result.status===400||result.status===401||result.status===403)
     return reply(res,401,{error:'Unable to sign in with these credentials.'});
   if(!result.ok)throw Error('Auth server unavailable');
   const tokens=await result.json();
   if(typeof tokens?.access_token!=='string'||tokens.access_token.length<30||
      !UUID.test(tokens.user?.id||''))throw Error('Invalid auth result');
   const role=await roleFor(db,tokens.user.id,request);
   if(!role)return reply(res,403,{error:'This account has no finance-report access.'});
   const expires=Number(tokens.expires_in);
   return reply(res,200,{
     accessToken:tokens.access_token,
     expiresIn:Number.isFinite(expires)&&expires>0?Math.min(expires,3600):3600,
     role
   });
 }catch{return reply(res,503,{error:'Staff authentication is temporarily unavailable.'});}
}
function staffBearer(req){
 const header=req.headers?.authorization||req.headers?.Authorization;
 return typeof header==='string'&&/^Bearer [A-Za-z0-9._-]{30,4096}$/.test(header)?header.slice(7):null;
}
export async function resolveStaff(req,db,request,allowedRoles=ALLOWED_ROLES){
 const token=staffBearer(req);
 if(!token)return null;
 const user=await request(db.url+'/auth/v1/user',{
  method:'GET',headers:{...publicHeaders(db),Authorization:'Bearer '+token},
  signal:AbortSignal.timeout(10000)
 });
 if(!user.ok)return null;
 const data=await user.json();
 if(!UUID.test(data?.id||''))return null;
 const role=await roleFor(db,data.id,request,allowedRoles);
 return role?{role,userId:data.id}:null;
}
function classify(s,charge){
 if(!charge)return s.status==='verified'?'missing_charge_record':(s.status==='expired'?'expired':s.status==='failed'?'failed':'awaiting_payment');
 if(charge.amount_minor!==s.amount_minor||charge.currency!==s.currency)return 'amount_mismatch';
 if(charge.environment==='test')return 'sandbox_only';
 if(charge.environment!=='live')return 'payment_environment_unknown';
 const validIdentity=s.payment_provider==='stripe'
  ?charge.stripe_checkout_session_id===s.provider_session_id&&/^cs_live_[A-Za-z0-9]+$/.test(charge.stripe_checkout_session_id||'')&&/^pi_[A-Za-z0-9]+$/.test(charge.stripe_payment_intent_id||'')
  :!!transactionId(charge.paystack_transaction_id);
 if(!validIdentity)return 'invalid_charge_identity';
 return s.status==='verified'?'reconciled':'paid_needs_review';
}
/**
 * Server-side authoritative read: payments/reconciliation by property, never
 * derived from a customer's localStorage. Signed-in finance role only.
 */
export async function handleAdminReconciliation(req,res,env=process.env,request=fetch){
 if(req.method!=='GET'){res.setHeader('Allow','GET');return reply(res,405,{error:'Method not allowed'});}
 // Reject missing or malformed credentials before consulting private deployment configuration.
 if(!staffBearer(req))return reply(res,403,{error:'Staff finance access required.'});
 const db=config(env);
 if(!db)return reply(res,503,{error:'Finance reports are not configured.'});
 try{
   const staff=await resolveStaff(req,db,request);
   if(!staff)return reply(res,403,{error:'Staff finance access required.'});
   const q=req.query||{};
   const advanced=q.page!==undefined||q.kind!==undefined||q.lookup!==undefined;
   const page=q.page===undefined?0:typeof q.page==='string'&&/^\d{1,4}$/.test(q.page)?Number(q.page):-1;
   const kind=q.kind??(q.includeFood==='1'?'all':'room');
   const lookup=q.lookup??'';
   if(!Number.isInteger(page)||page<0||page>1000||!['all','room','food'].includes(kind)||typeof lookup!=='string'||(lookup&&!validAuditReference(lookup))||(lookup&&page!==0)||(lookup&&kind!=='all'&&!lookup.startsWith(kind==='room'?'hotel-':'food-')))return reply(res,422,{error:'Invalid reconciliation page or receipt reference.'});
   const includeFood=kind!=='room';
   const scope='property_id=eq.'+encodeURIComponent(db.property)+(lookup?'&reference=eq.'+encodeURIComponent(lookup):'');
   const offset=page?'&offset='+page*100:'';
   const rooms=kind==='food'||lookup.startsWith('food-')?[]:await supabaseGet(db,'/rest/v1/hotel_checkout_sessions?'+scope+
     '&select=reference,property_id,reservation_id,amount_minor,currency,status,paid_at,created_at,payment_provider,provider_session_id&order=created_at.desc,reference.desc&limit=101'+offset,request);
   const food=includeFood&&!lookup.startsWith('hotel-')?await supabaseGet(db,'/rest/v1/hotel_food_purchases?'+scope+
     '&select=reference,property_id,amount_minor,paid_at,created_at&order=created_at.desc,reference.desc&limit=101'+offset,request):[];
   const valid=(row,kind)=>row&&validAuditReference(row.reference)&&row.reference.startsWith(kind==='room'?'hotel-':'food-')&&
      row.property_id===db.property&&(!lookup||row.reference===lookup)&&Number.isSafeInteger(row.amount_minor)&&row.amount_minor>0&&
      (kind==='room'?supportsRoomCurrency(row.currency)&&ROOM_STATES.has(row.status)&&[null,undefined,'paystack','stripe'].includes(row.payment_provider):row.paid_at==null||!!validPaidAt(row.paid_at));
   if(rooms.length>101||food.length>101||rooms.some(r=>!valid(r,'room'))||food.some(r=>!valid(r,'food')))throw Error('Invalid checkout records');
   const sessions=[...rooms.slice(0,100).map(r=>({...r,kind:'room'})),...food.slice(0,100).map(r=>({...r,kind:'food',currency:'NGN',status:r.paid_at?'verified':'pending'}))];
   const refs=sessions.map(s=>s.reference);
   if(new Set(refs).size!==refs.length)throw Error('Duplicate checkout records');
   const chargesByReference=new Map();
   // Keep URL length bounded and refuse foreign or repeated ledger rows.
   for(const [provider,identityFields] of [['paystack','paystack_transaction_id'],['stripe','stripe_checkout_session_id,stripe_payment_intent_id']]){
     const providerRefs=sessions.filter(s=>(s.payment_provider??'paystack')===provider).map(s=>s.reference);
     for(let offset=0;offset<providerRefs.length;offset+=50){
       const batch=providerRefs.slice(offset,offset+50),expected=new Set(batch);
       const charges=await supabaseGet(db,'/rest/v1/'+provider+'_verified_charges?reference=in.('+batch.map(encodeURIComponent).join(',')+
         ')&select=reference,'+identityFields+',amount_minor,currency,environment,paid_at&limit=50',request);
       if(charges.length>batch.length)throw Error('Unexpected charge records');
       for(const charge of charges){
         if(!charge||!expected.has(charge.reference)||chargesByReference.has(charge.reference))throw Error('Invalid or duplicate charge records');
         chargesByReference.set(charge.reference,charge);
       }
     }
   }
   const records=sessions.map(s=>{
     const charge=chargesByReference.get(s.reference)||null;
     return {
       reference:s.reference,
       kind:s.kind,
       paymentProvider:s.payment_provider??'paystack',
       reservationId:UUID.test(s.reservation_id||'')?s.reservation_id:null,
       amountMinor:s.amount_minor,
       currency:s.currency,
       status:s.status,
       paidAt:charge?.paid_at||s.paid_at||null,
       createdAt:s.created_at,
       paymentEnvironment:charge?.environment||null,
       reconciliation:classify(s,charge)
     };
   });
   const summary={
     checkoutCount:records.length,
     reconciledCount:records.filter(r=>r.reconciliation==='reconciled').length,
     reconciledMinor:records.filter(r=>r.currency==='NGN'&&r.reconciliation==='reconciled').reduce((a,r)=>a+r.amountMinor,0),
     attentionCount:records.filter(r=>['missing_charge_record','amount_mismatch','paid_needs_review','payment_environment_unknown','invalid_charge_identity'].includes(r.reconciliation)).length
   };
   const usdRecords=records.filter(r=>r.currency==='USD'&&r.reconciliation==='reconciled');
   const usdMinor=usdRecords.reduce((sum,r)=>sum+r.amountMinor,0);
   if(!Number.isSafeInteger(usdMinor))throw Error('USD payment total exceeds safe integer range');
   if(usdRecords.length)summary.reconciledUsdMinor=usdMinor;
   if(!Number.isSafeInteger(summary.reconciledMinor))throw Error('Historical payment total exceeds safe integer range');
   return reply(res,200,{role:staff.role,currency:'NGN',generatedAt:new Date().toISOString(),summaryBasis:'historical_gross_ledger_match',
     coverage:{rooms:Math.min(100,rooms.length),food:Math.min(100,food.length),includeFood,truncated:rooms.length>100||food.length>100},
     ...(advanced?{paging:{page,kind,lookup,hasPrevious:page>0,hasNext:!lookup&&page<1000&&(rooms.length>100||food.length>100),limitReached:page===1000&&(rooms.length>100||food.length>100)}}:{}),summary,records});
 }catch{return reply(res,503,{error:'Unable to read historical reconciliation records right now.'});}
}

/** Finance-only, property-scoped, current payment audit. No financial writes. */
export async function handlePaymentAudit(req,res,env=process.env,request=fetch){
 if(req.method!=='GET'){res.setHeader('Allow','GET');return reply(res,405,{error:'Method not allowed'});}
 const reference=req.query?.reference;
 if(!validAuditReference(reference))return reply(res,422,{error:'Invalid hotel or food payment reference'});
 const db=config(env);
 if(!db)return reply(res,503,{error:'Finance reports are not configured.'});
 try{
  const staff=await resolveStaff(req,db,request);
  if(!staff)return reply(res,403,{error:'Staff finance access required.'});
  const audit=await auditPayment({base:db.url,headers:supabaseAdminHeaders(db),property:db.property,reference,env,request});
  if(!audit)return reply(res,404,{error:'Payment reference not found for this property'});
  return reply(res,200,{...audit,refundExecutionAvailable:false,refundRequiresCancellationApproval:true,observedAt:new Date().toISOString()});
 }catch{return reply(res,503,{error:'Unable to audit payment. Do not treat the payment as currently verified.'});}
}

// Only an authenticated owner can explicitly confirm the exact refund derived
// from an executed cancellation decision. RLS protects the approval read.
async function approvedCancellationRefund(req,db,staff,request){
 const input=req.body;
 if(!validRefundRequest(input)||input.reason!=='booking_cancelled'||!input.reference.startsWith('hotel-')||
    typeof input.approvalId!=='string'||!UUID.test(input.approvalId))return null;
 const approvalId=input.approvalId.toLowerCase();
 const scope='property_id=eq.'+encodeURIComponent(db.property);
 const sessions=await supabaseGet(db,'/rest/v1/hotel_checkout_sessions?'+scope+'&reference=eq.'+encodeURIComponent(input.reference)+'&select=reference,property_id,reservation_id,status,currency,amount_minor,payment_provider&limit=2',request);
 if(sessions.length!==1)return null;
 const session=sessions[0];
 if(session.reference!==input.reference||session.property_id!==db.property||session.status!=='verified'||
    !supportsRoomCurrency(session.currency)||(session.currency==='USD'&&session.payment_provider==='stripe')||!Number.isSafeInteger(session.amount_minor)||session.amount_minor<input.amountMinor||
    !UUID.test(session.reservation_id||''))return null;
 const stay=await readCurrentStay(db.url,supabaseAdminHeaders(db),db.property,session,request);
 if(!stay||stay.status!=='cancelled')return null;
 const token=(req.headers?.authorization||req.headers?.Authorization).slice(7);
 const result=await request(db.url+'/rest/v1/reservation_change_requests?'+scope+'&id=eq.'+approvalId+
  '&reservation_id=eq.'+session.reservation_id+'&select=id,property_id,reservation_id,kind,status,decision,decided_by,executed_at,refund_estimate_minor,original_total_minor,financial_review_required,policy_version'+(session.currency==='USD'?',currency':'')+'&limit=2',{
  method:'GET',headers:{...publicHeaders(db),Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000),redirect:'error'
 });
 if(!result.ok)throw Error('Cancellation approval unavailable');
 const rows=await result.json();
 if(!Array.isArray(rows)||rows.length!==1)return null;
 const approval=rows[0];
 if(!approval||approval.id!==approvalId||approval.property_id!==db.property||approval.reservation_id!==stay.id||
    (approval.currency??'NGN')!==session.currency||approval.kind!=='cancel'||approval.status!=='executed'||approval.decision!=='approve'||!UUID.test(approval.decided_by||'')||
    !validPaidAt(approval.executed_at)||approval.original_total_minor!==session.amount_minor||
    approval.refund_estimate_minor!==input.amountMinor||approval.financial_review_required!==true||
    !Number.isInteger(approval.policy_version)||approval.policy_version<1)return null;
 // Re-read active membership after reviewing evidence. The terminal audit
 // claim itself records this owner and the approved cancellation ID.
 if(await roleFor(db,staff.userId,request,new Set(['owner']))!=='owner')return null;
 return {approvalId,provider:session.payment_provider??'paystack',currency:session.currency};
}

export async function handlePaymentRefund(req,res,env=process.env,request=fetch){
 if(!['GET','POST'].includes(req.method)){res.setHeader('Allow','GET, POST');return reply(res,405,{error:'Method not allowed'});}
 const db=config(env);
 if(!db)return reply(res,503,{error:'Finance reports are not configured.'});
 try{
  const staff=await resolveStaff(req,db,request,req.method==='POST'?new Set(['owner']):ALLOWED_ROLES);
  if(!staff)return reply(res,403,{error:'Authorized finance access required'});
  const ctx={base:db.url,headers:supabaseAdminHeaders(db),property:db.property,env,request};
  if(req.method==='POST'&&(!req.body||typeof req.body!=='object'||Array.isArray(req.body)||Buffer.byteLength(JSON.stringify(req.body),'utf8')>4096))return reply(res,422,{error:'Invalid refund request'});
  if(req.method==='GET'){
   const result=await readRefundStatus(ctx,req.query?.reference,staff);
   return reply(res,result.status,{...result.body,executionEnabled:false,requiresCancellationApproval:true});
  }
  if(!refundExecutionEnabled(env)&&!stripeRefundExecutionEnabled(env))return reply(res,503,{error:'Refund execution is not enabled for this environment'});
  const approval=await approvedCancellationRefund(req,db,staff,request);
  if(!approval)return reply(res,409,{error:'An executed cancellation approval and exact policy refund amount are required. Other cases need manual financial review.'});
  if(!['paystack','stripe'].includes(approval.provider))return reply(res,409,{error:'Unsupported refund provider'});
  const input={...req.body,approvalId:approval.approvalId,currency:approval.currency};
  const result=approval.provider==='stripe'?await executeStripeRefund(ctx,input,staff):await executeRefund(ctx,input,staff);
  return reply(res,result.status,result.body);
 }catch{return reply(res,503,{error:'Refund state is unavailable. Check the existing refund request before attempting any further action.'});}
}
