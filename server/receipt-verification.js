import {config,resolveStaff} from './staff-reconciliation.js';
import {supabaseAdminHeaders} from './supabase-admin.js';
import {readProviderJson,isNonProduction,paymentMode,validPaidAt} from './payment-integrity.js';
import {fulfillmentVerified,insertRedemption} from './food-settlement.js';
import {readCurrentStay} from './payment-observation.js';
import {auditPayment} from './payment-audit.js';
import {readTerminalAction,claimTerminalAction} from './payment-terminal-action.js';
const FINANCE_ROLES=new Set(['owner','manager','accountant']);
const FOOD_ROLES=new Set([...FINANCE_ROLES,'restaurant']);
const ROOM_ROLES=new Set([...FINANCE_ROLES,'front_desk']);
const REDEEM_ROLES=new Set(['owner','manager','restaurant','front_desk']);
const REF=/^(hotel-|food-)[a-f0-9-]{36}$/;
const reply=(res,status,body)=>{res.setHeader('Cache-Control','no-store');return res.status(status).json(body)};
export async function handleReceiptVerification(req,res,env=process.env,request=fetch){
 if(!['GET','POST'].includes(req.method))return reply(res,405,{error:'Method not allowed'});
 const db=config(env);if(!db)return reply(res,503,{error:'Unavailable'});
 const ref=req.method==='POST'?req.body?.reference:req.query?.reference;if(typeof ref!=='string'||!REF.test(ref))return reply(res,422,{error:'Enter a valid receipt ID'});
 try{const allowed=ref.startsWith('food-')?FOOD_ROLES:ROOM_ROLES;const staff=await resolveStaff(req,db,request,allowed);if(!staff)return reply(res,403,{error:'Staff access required'});const canRedeem=REDEEM_ROLES.has(staff.role);if(req.method==='POST'&&!canRedeem)return reply(res,403,{error:'Your role can verify receipts but cannot redeem them'});
 const rest=async(path,opts={})=>{const r=await request(db.url+'/rest/v1/'+path,{...opts,headers:{...supabaseAdminHeaders(db),...opts.headers},signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Storage unavailable');return r.status===204?null:r.json()};
 const f='property_id=eq.'+encodeURIComponent(db.property)+'&reference=eq.'+encodeURIComponent(ref);
 const food=ref.startsWith('food-');
 const single=async path=>{
  const rows=await rest(path);
  if(!Array.isArray(rows)||rows.length>1||rows.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Ambiguous receipt record');
  return rows[0]??null;
 };
 const property=db.property.toLowerCase();
 const row=await single((food?'hotel_food_purchases':'hotel_checkout_sessions')+'?'+f+'&limit=2');
 if(!row)return reply(res,404,{error:'Receipt not found'});
 if(row.reference!==ref||row.property_id!==property||!Number.isSafeInteger(row.amount_minor)||row.amount_minor<=0)throw Error('Invalid receipt record');
 const [charge,used]=await Promise.all([single('paystack_verified_charges?reference=eq.'+encodeURIComponent(ref)+'&limit=2'),single('hotel_receipt_redemptions?'+f+'&limit=2')]);
 if(used&&(used.reference!==ref||used.property_id!==property||!validPaidAt(used.redeemed_at)))throw Error('Invalid redemption record');
 const stay=!food&&row.status==='verified'?await readCurrentStay(db.url,supabaseAdminHeaders(db),property,row,request):null;
 let redeemedAt=used?.redeemed_at||null;
 let verified=false;
 // A locally paid flag alone is never authority to deliver food or a room.
 if(charge?.environment==='live'&&charge.currency==='NGN'&&charge.amount_minor===row.amount_minor&&
    (food?!!row.paid_at:!!stay&&['confirmed','checked_in'].includes(stay.status))&&!isNonProduction(env)&&paymentMode(env.PAYSTACK_SECRET_KEY)==='live'){
  const response=await request('https://api.paystack.co/transaction/verify/'+encodeURIComponent(ref),{method:'GET',headers:{Authorization:'Bearer '+env.PAYSTACK_SECRET_KEY,Accept:'application/json'},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Provider unavailable');
  const result=await readProviderJson(response);
  verified=result?.status===true&&fulfillmentVerified(row,charge,ref,property,result.data,env);
 }
 const terminalCtx={base:db.url,headers:supabaseAdminHeaders(db),property,env,request};
 if(verified){
  const terminal=await readTerminalAction(terminalCtx,ref);
  if(terminal?.action==='payment.refund.dispatch_claimed')verified=false;
  else{
   const audit=await auditPayment({...terminalCtx,reference:ref});
   verified=audit?.state==='verified_current'&&audit.unadjustedPaymentMinor===row.amount_minor;
  }
 }
 if(req.method==='POST'){
  if(!verified)return reply(res,409,{error:'Payment or adjustment history is not verified'});
  if(redeemedAt)return reply(res,409,{error:'Receipt was already redeemed',redeemedAt});
  const terminal=await claimTerminalAction(terminalCtx,{reference:ref,actor:staff.userId,kind:'fulfillment'});
  if(terminal.event.action!=='payment.fulfillment.claimed')return reply(res,409,{error:'Refund action already claimed. Do not fulfill.'});
  redeemedAt=await insertRedemption(db.url,supabaseAdminHeaders(db),property,ref,staff.userId,request);
  if(!redeemedAt)return reply(res,409,{error:'Receipt was already redeemed or the previous attempt is still being reconciled'});
 }
 return reply(res,200,{reference:ref,verified,redeemedAt,canRedeem,amountMinor:row.amount_minor,kind:food?'food':'room',...(food?{item:row.item_name,quantity:row.quantity,delivery:row.delivery_kind+' '+row.delivery_label}:{reservationId:row.reservation_id})});
 }catch{return reply(res,503,{error:'Unable to verify receipt. Do not fulfill until verified.'})}
}

export async function handleFoodOrderList(req,res,env=process.env,request=fetch){
 if(req.method!=='GET')return reply(res,405,{error:'Method not allowed'});const db=config(env);if(!db)return reply(res,503,{error:'Unavailable'});
 try{const staff=await resolveStaff(req,db,request,FOOD_ROLES);if(!staff)return reply(res,403,{error:'Staff access required'});
 const read=async path=>{const r=await request(db.url+'/rest/v1/'+path,{headers:supabaseAdminHeaders(db),signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Unavailable');return r.json()};
 const f='property_id=eq.'+encodeURIComponent(db.property);const rows=await read('hotel_food_purchases?'+f+'&paid_at=not.is.null&select=reference,item_name,quantity,amount_minor,delivery_kind,delivery_label,paid_at,preparation_status,inventory_status,handoff_status,handoff_version,handoff_issue_note&order=paid_at.desc&limit=100');
 const used=rows.length?await read('hotel_receipt_redemptions?'+f+'&reference=in.('+rows.map(x=>encodeURIComponent(x.reference)).join(',')+')&select=reference,redeemed_at'):[];const map=new Map(used.map(x=>[x.reference,x.redeemed_at]));
 return reply(res,200,{orders:rows.map(x=>({reference:x.reference,item_name:x.item_name,quantity:x.quantity,amount_minor:x.amount_minor,delivery_kind:x.delivery_kind,delivery_label:x.delivery_label,paid_at:x.paid_at,preparation_status:x.preparation_status,inventory_status:x.inventory_status,handoff_status:map.has(x.reference)?'delivered':x.handoff_status,handoff_version:x.handoff_version,...(['owner','manager','restaurant'].includes(staff.role)?{handoff_issue_note:x.handoff_issue_note||''}:{}),redeemedAt:map.get(x.reference)||null}))});
 }catch{return reply(res,503,{error:'Orders unavailable'})}
}
