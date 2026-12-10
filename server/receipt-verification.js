import {config,resolveStaff} from './staff-reconciliation.js';
import {supabaseAdminHeaders} from './supabase-admin.js';
import {readProviderJson,isNonProduction,paymentMode,validPaidAt} from './payment-integrity.js';
import {fulfillmentVerified,insertRedemption} from './food-settlement.js';
import {readCurrentStay} from './payment-observation.js';
import {auditPayment} from './payment-audit.js';
import {readTerminalAction,claimTerminalAction} from './payment-terminal-action.js';
import {receiptReference as REF} from './receipt-qr.js';
import {resolveServiceIdentity,ServiceIdentityError} from './worthkind-identity.js';
const FINANCE_ROLES=new Set(['owner','manager','accountant']);
const FOOD_ROLES=new Set([...FINANCE_ROLES,'restaurant']);
const ROOM_ROLES=new Set([...FINANCE_ROLES,'front_desk']);
const REDEEM_ROLES=new Set(['owner','manager','restaurant','front_desk']);
const FOOD_PREP=new Set(['received','preparing','exception','ready']);
const FOOD_HANDOFF=new Set(['waiting','in_progress','exception','delivered']);
const FOOD_INVENTORY=new Set(['pending','deducted','not_tracked','legacy_review']);
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const reply=(res,status,body)=>{res.setHeader('Cache-Control','no-store');return res.status(status).json(body)};
export async function handleReceiptVerification(req,res,env=process.env,request=fetch){
 if(!['GET','POST'].includes(req.method))return reply(res,405,{error:'Method not allowed'});
 const db=config(env);if(!db)return reply(res,503,{error:'Unavailable'});
 const signed=req.method==='POST'&&Object.hasOwn(req.body||{},'identityToken');
 let ref=req.method==='POST'?req.body?.reference:req.query?.reference;
 if(signed){
  if(Object.hasOwn(req.body,'reference')||!['verify','redeem'].includes(req.body.action)||typeof req.body.identityToken!=='string')return reply(res,422,{error:'Invalid signed receipt request'});
 }else if(typeof ref!=='string'||!REF.test(ref))return reply(res,422,{error:'Enter a valid receipt ID'});
 const redeem=req.method==='POST'&&(!signed||req.body.action==='redeem');
 try{
 const allowed=signed?new Set([...FOOD_ROLES,...ROOM_ROLES]):ref.startsWith('food-')?FOOD_ROLES:ROOM_ROLES;
 const staff=await resolveStaff(req,db,request,allowed);
 if(!staff)return reply(res,403,{error:'Staff access required'});
 const canRedeem=REDEEM_ROLES.has(staff.role);
 if(redeem&&!canRedeem)return reply(res,403,{error:'Your role can verify receipts but cannot redeem them'});
 const rest=async(path,opts={})=>{const r=await request(db.url+'/rest/v1/'+path,{...opts,headers:{...supabaseAdminHeaders(db),...opts.headers},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Storage unavailable');return r.status===204?null:r.json()};
 const single=async path=>{
  const rows=await rest(path);
  if(!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Ambiguous receipt record');
  return rows[0]??null;
 };
 const property=db.property.toLowerCase();
 let identity=null;
 if(signed){
  try{identity=await resolveServiceIdentity({env,tenantId:property,token:req.body.identityToken},request)}
  catch(error){const status=error instanceof ServiceIdentityError?error.status:503;return reply(res,status,{error:status===503?'Identity verification unavailable. Do not fulfill.':'Signed identity not authorized or invalid'})}
  if(!(identity.type==='food'?FOOD_ROLES:ROOM_ROLES).has(staff.role))return reply(res,403,{error:'Staff access required'});
  if(identity.type==='food')ref='food-'+identity.recordId;
  else{
   const linked=await single('hotel_checkout_sessions?property_id=eq.'+encodeURIComponent(property)+'&reservation_id=eq.'+encodeURIComponent(identity.recordId)+'&status=eq.verified&select=reference,property_id,reservation_id,status&limit=2');
   if(!linked)return reply(res,404,{error:'Receipt not found'});
   if(linked.property_id!==property||linked.reservation_id!==identity.recordId||linked.status!=='verified'||typeof linked.reference!=='string'||!REF.test(linked.reference)||!linked.reference.startsWith('hotel-'))throw Error('Invalid stay receipt link');
   ref=linked.reference;
  }
 }
 const f='property_id=eq.'+encodeURIComponent(property)+'&reference=eq.'+encodeURIComponent(ref);
 const food=ref.startsWith('food-');
 const row=await single((food?'hotel_food_purchases':'hotel_checkout_sessions')+'?'+f+'&limit=2');
 if(identity?.type==='stay'&&row&&(row.reservation_id!==identity.recordId||row.status!=='verified'))throw Error('Invalid stay receipt link');
 if(!row)return reply(res,404,{error:'Receipt not found'});
 if(row.reference!==ref||row.property_id!==property||!Number.isSafeInteger(row.amount_minor)||row.amount_minor<=0)throw Error('Invalid receipt record');
 const used=await single('hotel_receipt_redemptions?'+f+'&limit=2');
 if(used&&(used.reference!==ref||used.property_id!==property||!validPaidAt(used.redeemed_at)||!UUID.test(used.staff_user_id||'')))throw Error('Invalid redemption record');
 const foodVersion=food&&Number.isSafeInteger(row.handoff_version)&&row.handoff_version>0&&row.handoff_version<2147483647;
 const assignedElsewhere=food&&row.assigned_to!=null&&row.assigned_to!==staff.userId&&staff.role==='restaurant';
 const foodReady=food&&foodVersion&&row.preparation_status==='ready'&&row.handoff_status==='in_progress'&&!assignedElsewhere;
 const projectReceipt=(verified,redeemedAt,attendedBy,extra={})=>({reference:ref,verified,redeemedAt,attended:!!redeemedAt,
  canRedeem:canRedeem&&verified&&!redeemedAt&&(!food||foodReady),amountMinor:row.amount_minor,kind:food?'food':'room',...(row.currency==='USD'&&!food?{currency:'USD'}:{}),
  ...(FINANCE_ROLES.has(staff.role)&&attendedBy?{attendedByStaffId:attendedBy}:{}),
  ...(food?{item:row.item_name,quantity:row.quantity,delivery:row.delivery_kind+' '+row.delivery_label,workflowVersion:foodVersion?row.handoff_version:null,serviceState:redeemedAt?'attended':assignedElsewhere?'assigned_elsewhere':!foodVersion?'review':row.preparation_status!=='ready'?'preparation_required':row.handoff_status==='exception'?'handoff_issue':foodReady?'ready_to_attend':'handoff_required'}:{reservationId:row.reservation_id}),...extra});
 const stripe=!food&&row.payment_provider==='stripe';
 if(!food&&row.payment_provider!=null&&!['stripe','paystack'].includes(row.payment_provider))return reply(res,409,{error:'Unsupported payment provider'});
 // Stripe attendance uses Stripe's own current capture and adjustment history.
 // Legacy Paystack paths remain unchanged.
 const charge=stripe?null:await single('paystack_verified_charges?reference=eq.'+encodeURIComponent(ref)+'&limit=2');
 const stay=!food&&row.status==='verified'?await readCurrentStay(db.url,supabaseAdminHeaders(db),property,row,request):null;
 let redeemedAt=used?.redeemed_at||null;
 let attendedBy=used?.staff_user_id||null;
 let verified=false;
 // A locally paid flag alone is never authority to deliver food or a room.
 if(charge?.environment==='live'&&charge.currency===(food?'NGN':row.currency)&&charge.amount_minor===row.amount_minor&&
    (food?!!row.paid_at:!!stay&&['confirmed','checked_in'].includes(stay.status))&&!isNonProduction(env)&&paymentMode(env.PAYSTACK_SECRET_KEY)==='live'){
  const response=await request('https://api.paystack.co/transaction/verify/'+encodeURIComponent(ref),{method:'GET',headers:{Authorization:'Bearer '+env.PAYSTACK_SECRET_KEY,Accept:'application/json'},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Provider unavailable');
  const result=await readProviderJson(response);
  verified=result?.status===true&&fulfillmentVerified(row,charge,ref,property,result.data,env);
 }
 const terminalCtx={base:db.url,headers:supabaseAdminHeaders(db),property,env,request};
 if(stripe&&stay&&['confirmed','checked_in'].includes(stay.status)){
  const audit=await auditPayment({...terminalCtx,reference:ref});
  verified=audit?.paymentProvider==='stripe'&&audit.state==='verified_current'&&audit.unadjustedPaymentMinor===row.amount_minor;
 }
 if(verified){
  const terminal=await readTerminalAction(terminalCtx,ref);
  if(terminal?.action==='payment.refund.dispatch_claimed')verified=false;
  else if(!stripe){
   const audit=await auditPayment({...terminalCtx,reference:ref});
   verified=audit?.state==='verified_current'&&audit.unadjustedPaymentMinor===row.amount_minor;
  }
 }
 if(redeem){
  if(!verified)return reply(res,409,{error:'Payment or adjustment history is not verified'});
  if(redeemedAt)return reply(res,409,{error:'Receipt was already redeemed',redeemedAt});
  if(food){
   if(!foodReady)return reply(res,409,{error:'Complete preparation and start the assigned handoff before recording attendance.'});
   if(!Number.isSafeInteger(req.body?.version)||req.body.version!==row.handoff_version)return reply(res,409,{error:'Order changed. Verify the same receipt again.'});
   const response=await request(db.url+'/rest/v1/rpc/hotel_redeem_food_attendance',{method:'POST',headers:supabaseAdminHeaders(db),signal:AbortSignal.timeout(10000),body:JSON.stringify({p_property:property,p_reference:ref,p_actor:staff.userId,p_version:row.handoff_version})});
   if(!response.ok){const error=await response.json().catch(()=>({}));if(error.code==='42501')return reply(res,403,{error:'Staff access changed. Verify again.'});if(['40001','22023','23505'].includes(error.code))return reply(res,409,{error:'Order changed or is unavailable. Verify the same receipt again.'});throw Error('Attendance unavailable');}
   const recorded=await response.json();
   if(recorded===null)return reply(res,409,{error:'Receipt was already attended. Verify the same receipt again.'});
   if(recorded?.reference!==ref||recorded.property_id!==property||recorded.staff_user_id!==staff.userId||!validPaidAt(recorded.redeemed_at))throw Error('Attendance not confirmed');
   redeemedAt=recorded.redeemed_at;
  }else{
   const terminal=await claimTerminalAction(terminalCtx,{reference:ref,actor:staff.userId,kind:'fulfillment'});
   if(terminal.event.action!=='payment.fulfillment.claimed')return reply(res,409,{error:'Refund action already claimed. Do not fulfill.'});
   redeemedAt=await insertRedemption(db.url,supabaseAdminHeaders(db),property,ref,staff.userId,request);
   if(!redeemedAt)return reply(res,409,{error:'Receipt was already redeemed or the previous attempt is still being reconciled'});
  }
  attendedBy=staff.userId;
 }
 return reply(res,200,projectReceipt(verified,redeemedAt,attendedBy,stripe&&!verified?{verificationState:'provider_review_required'}:{}));
 }catch{return reply(res,503,{error:'Unable to verify receipt. Do not fulfill until verified.'})}
}

// Keyset pagination: active work first (oldest paid order), history separately.
// Cursor contains only a bounded timestamp and canonical opaque reference.
const PAGE=50;
const safeTime=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&!!validPaidAt(value);
const foodRef=ref=>typeof ref==='string'&&ref.startsWith('food-')&&REF.test(ref);
function cursorValue(raw){
 if(typeof raw!=='string'||raw.length>256||!/^[A-Za-z0-9_-]+$/.test(raw))return null;
 try{const value=JSON.parse(Buffer.from(raw,'base64url').toString('utf8'));return Array.isArray(value)&&value.length===2&&safeTime(value[0])&&foodRef(value[1])?value:null}catch{return null}
}
export async function handleFoodOrderList(req,res,env=process.env,request=fetch){
 if(req.method!=='GET')return reply(res,405,{error:'Method not allowed'});const db=config(env);if(!db)return reply(res,503,{error:'Unavailable'});
 const lane=req.query?.lane??'all',rawCursor=req.query?.cursor;
 if(!['active','history','all'].includes(lane)||(rawCursor!==undefined&&!cursorValue(rawCursor)))return reply(res,422,{error:'Invalid food queue page'});
 try{const staff=await resolveStaff(req,db,request,FOOD_ROLES);if(!staff)return reply(res,403,{error:'Staff access required'});
 const read=async path=>{const r=await request(db.url+'/rest/v1/'+path,{headers:supabaseAdminHeaders(db),signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Unavailable');const rows=await r.json();if(!Array.isArray(rows))throw Error('Invalid queue response');return rows;};
 const f='property_id=eq.'+encodeURIComponent(db.property);
 const params=new URLSearchParams({property_id:'eq.'+db.property,paid_at:'not.is.null',select:'property_id,reference,item_name,quantity,amount_minor,delivery_kind,delivery_label,paid_at,preparation_status,handoff_status,handoff_version,handoff_issue_note,assigned_to,preparation_issue_note,inventory_status',order:'paid_at.'+(lane==='active'?'asc':'desc')+',reference.'+(lane==='active'?'asc':'desc'),limit:String(PAGE+1)});
 if(lane!=='all')params.set('handoff_status',lane==='active'?'neq.delivered':'eq.delivered');
 const cursor=rawCursor===undefined?null:cursorValue(rawCursor);
 if(cursor){const [at,ref]=cursor,cmp=lane==='active'?'gt':'lt';params.set('or',`(paid_at.${cmp}.${at},and(paid_at.eq.${at},reference.${cmp}.${ref}))`);}
 const rows=await read('hotel_food_purchases?'+params);const seen=new Set();
 for(const row of rows){
  if(!row||row.property_id!==db.property||!foodRef(row.reference)||seen.has(row.reference)||!safeTime(row.paid_at)||typeof row.item_name!=='string'||!row.item_name.trim()||!Number.isSafeInteger(row.quantity)||row.quantity<1||row.quantity>20||!Number.isSafeInteger(row.amount_minor)||row.amount_minor<=0||!['room','table'].includes(row.delivery_kind)||typeof row.delivery_label!=='string'||!row.delivery_label.trim()||!FOOD_PREP.has(row.preparation_status)||!FOOD_INVENTORY.has(row.inventory_status)||!FOOD_HANDOFF.has(row.handoff_status)||!Number.isSafeInteger(row.handoff_version)||row.handoff_version<1||row.handoff_version>=2147483647||(row.assigned_to!=null&&!UUID.test(row.assigned_to))||['handoff_issue_note','preparation_issue_note'].some(key=>row[key]!=null&&(typeof row[key]!=='string'||row[key].length>1000)))throw Error('Invalid food order projection');
  if(lane==='active'&&row.handoff_status==='delivered'||lane==='history'&&row.handoff_status!=='delivered')throw Error('Invalid queue lane');
  seen.add(row.reference);
 }
 if(rows.length>PAGE+1)throw Error('Invalid queue page');
 const page=rows.slice(0,PAGE),refs=new Set(page.map(x=>x.reference));
 const used=page.length?await read('hotel_receipt_redemptions?'+f+'&reference=in.('+page.map(x=>encodeURIComponent(x.reference)).join(',')+')&select=property_id,reference,redeemed_at'):[];const map=new Map();
 for(const u of used){if(u?.property_id!==db.property||!refs.has(u.reference)||map.has(u.reference)||!safeTime(u.redeemed_at))throw Error('Invalid attendance projection');map.set(u.reference,u.redeemed_at);}
 const last=page.at(-1),nextCursor=rows.length>PAGE?Buffer.from(JSON.stringify([last.paid_at,last.reference])).toString('base64url'):null;
 return reply(res,200,{propertyId:db.property,actorId:staff.userId,role:staff.role,lane,nextCursor,orders:page.map(x=>({reference:x.reference,item_name:x.item_name,quantity:x.quantity,amount_minor:x.amount_minor,delivery_kind:x.delivery_kind,delivery_label:x.delivery_label,paid_at:x.paid_at,preparation_status:x.preparation_status,inventory_status:x.inventory_status,handoff_status:map.has(x.reference)?'delivered':x.handoff_status,handoff_version:x.handoff_version,assigned_to:x.assigned_to??null,...(['owner','manager','restaurant'].includes(staff.role)?{handoff_issue_note:x.handoff_issue_note||'',preparation_issue_note:x.preparation_issue_note||''}:{}),redeemedAt:map.get(x.reference)||null}))});
 }catch{return reply(res,503,{error:'Orders unavailable'})}
}
