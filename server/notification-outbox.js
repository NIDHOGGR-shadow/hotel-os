import {sendBookingReceipt} from './booking-email.js';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';

const REFERENCE=/^hotel-[a-f0-9-]{36}$/i;

export async function drainNotificationQueue({reference=null,env=process.env,request=fetch}={}){
 if(!env.RESEND_API_KEY||!env.HOTEL_BOOKING_EMAIL_FROM)return {status:'not_configured',claimed:0,accepted:0,retried:0,failed:0};
 if(reference!==null&&!REFERENCE.test(reference))return {status:'invalid_reference',claimed:0,accepted:0,retried:0,failed:0};
 const db=supabaseAdminConfig(env);if(!db)return {status:'not_configured',claimed:0,accepted:0,retried:0,failed:0};
 const headers=supabaseAdminHeaders(db),totals={status:'processed',claimed:0,accepted:0,retried:0,failed:0};
 let response;
 try{
  response=await request(db.url+'/rest/v1/rpc/hotel_claim_notification_jobs',{method:'POST',headers,
   body:JSON.stringify({p_limit:10,p_reference:reference}),signal:AbortSignal.timeout(10000)});
  if(!response.ok)return {...totals,status:'unavailable'};
 }catch{return {...totals,status:'unavailable'};}
 let jobs;try{jobs=await response.json();}catch{return {...totals,status:'unavailable'};}
 if(!Array.isArray(jobs)||jobs.length>10)return {...totals,status:'unavailable'};
 for(const job of jobs){
  if(!job||typeof job.job_id!=='string'||typeof job.lease_token!=='string'||!REFERENCE.test(job.reference||'')){
   totals.failed++;continue;
  }
  totals.claimed++;
  const validJob=job.currency==='NGN'&&Number.isSafeInteger(job.amount_minor)&&job.amount_minor>0&&
   typeof job.recipient==='string';
  const delivery=validJob?await sendBookingReceipt({reference:job.reference,amountMinor:job.amount_minor,to:job.recipient},env,request):'invalid_details';
  const accepted=delivery==='accepted';
  let result;
  try{
   result=await request(db.url+'/rest/v1/rpc/hotel_finish_notification_job',{method:'POST',headers,
    body:JSON.stringify({p_job:job.job_id,p_lease:job.lease_token,p_accepted:accepted,
     p_error_code:accepted?null:(delivery==='invalid_details'?'invalid_details':'provider_failed')}),
    signal:AbortSignal.timeout(10000)});
   if(!result.ok){totals.failed++;continue;}
   result=await result.json();
  }catch{totals.failed++;continue;}
  if(result==='sent')totals.accepted++;
  else if(result==='queued')totals.retried++;
  else if(result==='failed')totals.failed++;
  else totals.failed++;
 }
 return totals;
}

export async function markNotificationSent(reference,{env=process.env,request=fetch}={}){
 if(!REFERENCE.test(reference||''))return false;
 const db=supabaseAdminConfig(env);if(!db)return false;
 try{
  const result=await request(db.url+'/rest/v1/rpc/hotel_mark_notification_sent',{method:'POST',
   headers:supabaseAdminHeaders(db),body:JSON.stringify({p_reference:reference}),signal:AbortSignal.timeout(10000)});
  return result.ok&&await result.json()===true;
 }catch{return false;}
}
