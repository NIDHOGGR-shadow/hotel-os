import {supportsRoomCurrency} from './room-currency.js';
import {paymentMode,isNonProduction,readProviderJson,verifiedCharge,transactionId} from './payment-integrity.js';
import {auditPayment,validAuditReference} from './payment-audit.js';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const MAX_DAY_WINDOW=31*86400000;
const tableFor=kind=>kind==='food'?'hotel_food_purchases':'hotel_checkout_sessions';
const eligibleState=new Set(['success','reversed','reversal_pending','Reversal Pending']);
const safePositive=n=>Number.isSafeInteger(n)&&n>0;

function validateConfig({base,headers,property,env},merchant=false){
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base||'')||!headers?.apikey||!UUID.test(property||'')||typeof property!=='string')throw Error('Invalid reconciliation storage scope');
 if(env?.HOTEL_RECONCILIATION_ENABLED!=='true'||isNonProduction(env)||paymentMode(env.PAYSTACK_SECRET_KEY)!=='live')throw Error('Reconciliation is disabled or live verification unavailable');
 if(merchant&&env.HOTEL_MERCHANT_AUDIT_ENABLED!=='true')throw Error('Merchant-wide audit requires explicit operator opt-in');
}
function validateWindow(from,to){
 const shape=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
 if(typeof from!=='string'||typeof to!=='string'||!shape.test(from)||!shape.test(to))throw Error('Use an explicit UTC ISO date window');
 const a=Date.parse(from),b=Date.parse(to);
 if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a||b-a>MAX_DAY_WINDOW)throw Error('Reconciliation window must be between zero and 31 days');
}
async function readRows(ctx,path,limit){
 const response=await ctx.request(ctx.base+'/rest/v1/'+path,{method:'GET',headers:ctx.headers,signal:AbortSignal.timeout(5000)});
 if(!response.ok)throw Error('Reconciliation storage unavailable');
 const rows=await response.json();
 if(!Array.isArray(rows)||rows.length>limit||rows.some(r=>!r||typeof r!=='object'||Array.isArray(r)))throw Error('Invalid reconciliation storage response');
 return rows;
}
async function parallel(items,fn){
 const results=new Array(items.length);let next=0;
 await Promise.all(Array.from({length:Math.min(3,items.length)},async()=>{
  while(next<items.length){const i=next++;results[i]=await fn(items[i]);}
 }));
 return results;
}
async function auditKnown(ctx,reference){
 try{
  const audit=await auditPayment({...ctx,reference});
  return audit??{reference,state:'review',issues:['local_record_disappeared'],unadjustedPaymentMinor:null};
 }catch{return {reference,state:'unavailable',issues:['audit_request_failed'],unadjustedPaymentMinor:null};}
}
function summarize(records){
 const counts={};let unadjusted=0,unadjustedUsd=0;
 for(const row of records){
  counts[row.state]=(counts[row.state]||0)+1;
  if(row.state==='verified_current'&&safePositive(row.unadjustedPaymentMinor)){
   if(row.currency==='USD')unadjustedUsd+=row.unadjustedPaymentMinor;
   else unadjusted+=row.unadjustedPaymentMinor;
  }
 }
 if(!Number.isSafeInteger(unadjusted)||!Number.isSafeInteger(unadjustedUsd))throw Error('Reconciliation subtotal exceeds integer range');
 return {counts,unadjustedSubtotalMinor:unadjusted,...(unadjustedUsd?{unadjustedSubtotalUsdMinor:unadjustedUsd}:{}),attentionCount:records.filter(r=>!['verified_current','pending','failed','sandbox_only','other_property','non_hotel'].includes(r.state)).length};
}

// Cursor-based property scan includes failed, expired and missing-gateway
// references. The output is a page of current evidence, not a settlement report.
export async function scanPropertyPage(options){
 const ctx={...options,request:options.request??fetch};
 validateConfig(ctx);
 const {kind,cursor=null,limit=20,property}=ctx;
 if(!['room','food'].includes(kind)||!Number.isInteger(limit)||limit<1||limit>20)throw Error('Invalid property page');
 const prefix=kind==='food'?'food-':'hotel-';
 if(cursor!==null&&(!validAuditReference(cursor)||!cursor.startsWith(prefix)))throw Error('Invalid reconciliation cursor');
 const rows=await readRows(ctx,tableFor(kind)+'?property_id=eq.'+encodeURIComponent(property)+'&select=reference,property_id&order=reference.asc&limit='+(limit+1)+(cursor?'&reference=gt.'+encodeURIComponent(cursor):''),limit+1);
 let previous=cursor;
 for(const row of rows){
  if(row.property_id!==property||!validAuditReference(row.reference)||!row.reference.startsWith(prefix)||(previous!==null&&row.reference<=previous))throw Error('Invalid property scan ordering or scope');
  previous=row.reference;
 }
 const page=rows.slice(0,limit);
 const records=await parallel(page,row=>auditKnown(ctx,row.reference));
 return {mode:'property',kind,property,coverage:{cursor,limit,nextCursor:rows.length>limit?page.at(-1).reference:null},records,summary:summarize(records)};
}

// Only an operator with merchant-wide credentials may run this scan. A missing
// reference is never attributed to the configured hotel merely by its prefix.
// Cross-property matches are counted without exposing their reference or data.
export async function scanMerchantPage(options){
 const ctx={...options,request:options.request??fetch};
 validateConfig(ctx,true);
 const {from,to,page=1,limit=25,property}=ctx;
 validateWindow(from,to);
 if(!Number.isInteger(page)||page<1||page>10000||!Number.isInteger(limit)||limit<1||limit>50)throw Error('Invalid merchant page');
 const query=new URLSearchParams({from,to,page:String(page),perPage:String(limit)});
 const response=await ctx.request('https://api.paystack.co/transaction?'+query,{method:'GET',headers:{Authorization:'Bearer '+ctx.env.PAYSTACK_SECRET_KEY,Accept:'application/json'},signal:AbortSignal.timeout(10000)});
 if(!response.ok)throw Error('Merchant transaction list unavailable');
 const payload=await readProviderJson(response),meta=payload?.meta;
 if(payload?.status!==true||!Array.isArray(payload.data)||payload.data.length>limit||
    !Number.isSafeInteger(meta?.total)||meta.total<0||meta.page!==page||
    !Number.isSafeInteger(meta.pageCount)||meta.pageCount<0||meta.pageCount!==Math.ceil(meta.total/limit)||
    (meta.perPage!==undefined&&Number(meta.perPage)!==limit)||
    payload.data.length!==Math.min(limit,Math.max(0,meta.total-(page-1)*limit)))throw Error('Incomplete or inconsistent merchant page');
 const seen=new Set();
 for(const tx of payload.data){
  const id=transactionId(tx?.id);
  if(!id||seen.has(id)||tx.domain!=='live'||typeof tx.reference!=='string'||typeof tx.status!=='string')throw Error('Invalid merchant transaction identity');
  seen.add(id);
 }
 const records=await parallel(payload.data,async tx=>{
  if(!validAuditReference(tx.reference))return {state:'non_hotel'};
  if(!eligibleState.has(tx.status))return {state:'non_success'};
  const reference=tx.reference,kind=reference.startsWith('food-')?'food':'room';
  const identity=verifiedCharge({...tx,status:'success'},reference,ctx.env.PAYSTACK_SECRET_KEY);
  if(!identity||(kind==='food'?identity.currency!=='NGN':!supportsRoomCurrency(identity.currency)))return {state:'review',issues:['invalid_merchant_payment_identity']};
  try{
   // This service-role lookup is intentionally not a public/staff endpoint.
   const rows=await readRows(ctx,tableFor(kind)+'?reference=eq.'+encodeURIComponent(reference)+'&select=reference,property_id,amount_minor'+(kind==='room'?',currency':'')+'&limit=2',2);
   if(rows.length>1)throw Error('Ambiguous merchant attribution');
   if(!rows.length)return {reference,kind,state:'unattributed',issues:['no_local_payment_reference'],amountMinor:identity.amount_minor,currency:identity.currency,providerTransactionId:identity.paystack_transaction_id};
   const row=rows[0];
   if(row.reference!==reference||!UUID.test(row.property_id||'')||!safePositive(row.amount_minor))throw Error('Invalid merchant attribution');
   if(row.property_id!==property)return {state:'other_property'};
   if(row.amount_minor!==identity.amount_minor||(row.currency??'NGN')!==identity.currency)return {reference,kind,state:'review',issues:['merchant_amount_mismatch'],unadjustedPaymentMinor:null};
   return await auditKnown(ctx,reference);
  }catch{return {state:'unavailable',issues:['merchant_attribution_failed']};}
 });
 return {mode:'merchant',property,coverage:{from,to,page,limit,total:meta.total,pageCount:meta.pageCount,nextPage:page<meta.pageCount?page+1:null},
  records,summary:summarize(records)};
}
