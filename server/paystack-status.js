import {testProductForTransaction} from './test-purchase.js';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';
import {paymentMode,isNonProduction} from './payment-integrity.js';
import {observePayment,roomPaymentEvidence,readLedgerMatch} from './payment-observation.js';
import {receiptQrFields} from './receipt-qr.js';
import {receiptIdentityFields} from './worthkind-identity.js';
const REF=/^[A-Za-z0-9.=-]{1,120}$/;
const ROOM=/^hotel-[a-f0-9-]{36}$/;
const DEMO=/^hoteldemo-[a-f0-9-]{36}$/;

function reply(res,code,body){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 return res.status(code).json(body);
}

/** Read-only callback: provider status never creates a booking or a charge.
 * Receipts require an exact durable ledger match and local property evidence.
 */
export async function handlePaystackStatus(req,res,env=process.env,request=fetch,renderQr){
 if(req.method!=='GET'){
  res.setHeader('Allow','GET');
  return reply(res,405,{error:'Method not allowed'});
 }
 const ref=req.query?.reference;
 if(typeof ref!=='string'||!REF.test(ref))return reply(res,422,{error:'Invalid payment reference'});
 const key=env.PAYSTACK_SECRET_KEY,mode=paymentMode(key);
 if(!mode||(isNonProduction(env)&&mode==='live'))return reply(res,503,{error:'Payment verification is not configured for this environment'});
 try{
  const upstream=await request('https://api.paystack.co/transaction/verify/'+encodeURIComponent(ref),{
   method:'GET',headers:{Authorization:'Bearer '+key,Accept:'application/json'},signal:AbortSignal.timeout(10000)
  });
  const observed=await observePayment(upstream,ref,key);
  let result={paymentStatus:observed.state,bookingConfirmed:false};
  if(observed.state!=='verified')return reply(res,200,result);
  const {charge,transaction}=observed;
  if(ROOM.test(ref)){
   if(env.VERCEL_ENV==='production'&&mode!=='live')return reply(res,200,{paymentStatus:'sandbox_only',bookingConfirmed:false});
   const admin=supabaseAdminConfig(env);
   if(admin&&typeof env.HOTEL_PROPERTY_ID==='string'){
    result=await roomPaymentEvidence(admin.url,supabaseAdminHeaders(admin),env.HOTEL_PROPERTY_ID.toLowerCase(),charge,request);
   }
  }else if(DEMO.test(ref)&&mode==='test'&&charge.currency==='NGN'){
   const product=testProductForTransaction(transaction.metadata,charge.amount_minor);
   if(product){
    result.demoPurchase=true;
    const admin=supabaseAdminConfig(env);
    if(admin){
     const match=await readLedgerMatch(admin.url,supabaseAdminHeaders(admin),charge,request);
     if(match==='conflict')result.paymentStatus='review';
     if(match==='matched')result.receipt={reference:ref,amountMinor:product.amountMinor,currency:'NGN',itemLabel:product.label,paidAt:charge.paid_at};
    }
   }
  }
  if(req.query?.qr==='1'&&result.receipt&&result.bookingConfirmed&&mode==='live'){
   Object.assign(result.receipt,await receiptQrFields(ref,renderQr),await receiptIdentityFields({env,tenantId:env.HOTEL_PROPERTY_ID?.toLowerCase(),type:'stay',recordId:result.receipt.reservationId},request));
  }
  return reply(res,200,result);
 }catch{return reply(res,503,{error:'Unable to verify payment right now'});}
}
