import {createHmac,timingSafeEqual} from 'node:crypto';
import {deliverEmail,sendBookingReceipt,emailDeliveryConfigured} from './booking-email.js';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';

const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// Leave feature configuration intact. The database queues verified live receipts
// independently of email credentials. Do not claim a delivery lease until the
// configured sender/key are structurally valid; otherwise no attempt is spent.
const enabled=env=>env.HOTEL_NOTIFICATIONS_ENABLED==='true'&&emailDeliveryConfigured(env);

async function rpc({base,headers,request},name,params){
 const response=await request(base+'/rest/v1/rpc/'+name,{
  method:'POST',headers,body:JSON.stringify(params),signal:AbortSignal.timeout(10000)
 });
 if(!response.ok)throw Error('Notification outbox unavailable');
 return response.json();
}

async function dispatch(ctx,jobId){
 const property=ctx.env.HOTEL_PROPERTY_ID;
 const job=await rpc(ctx,'hotel_claim_notification',{p_property:property,p_job:jobId});
 if(job===null)return 'queued_or_already_sent';
 if(job?.state==='review')return 'review';
 if(job?.state!=='claimed'||!UUID.test(job.id)||!UUID.test(job.token)||!job.payload)throw Error('Invalid notification job');
 const payload=job.payload;
 let outcome='invalid_details';
 if(job.template==='booking_receipt')outcome=await sendBookingReceipt(payload,ctx.env,ctx.request);
 if(job.template==='service_arrangement'&&/^HREQ-[A-F0-9]{16}$/.test(payload.reference||'')&&
   typeof payload.resourceName==='string'&&payload.resourceName.length<=120&&
   /^\d{4}-\d{2}-\d{2}$/.test(payload.date||'')&&/^\d{2}:\d{2}$/.test(payload.start||'')&&/^\d{2}:\d{2}$/.test(payload.end||'')){
  outcome=await deliverEmail({to:payload.to,subject:'Your hotel service is confirmed',
   text:'The hotel confirmed your service request '+payload.reference+'.\n\n'+
    payload.resourceName+' · '+payload.date+' · '+payload.start+'–'+payload.end+' (hotel local time)\n\n'+
    'Keep this reference and contact the hotel if your plans change.',idempotencyKey:'hotel-arrangement/'+job.id},ctx.env,ctx.request);
 }
 const saved=await rpc(ctx,'hotel_finish_notification',{p_property:property,p_job:job.id,p_token:job.token,p_accepted:outcome==='accepted'});
 if(saved!==true)return 'review';
 return outcome==='accepted'?'accepted':'queued';
}

export async function queueBookingReceipt(ctx,{reference,to,isDemo}){
 if(!enabled(ctx.env))return 'not_configured';
 const property=ctx.env.HOTEL_PROPERTY_ID;
 if(!UUID.test(property||'')||typeof isDemo!=='boolean'||(isDemo&&typeof to!=='string'))return 'invalid_details';
 const job=await rpc(ctx,'hotel_queue_booking_receipt',{p_property:property,p_reference:reference,p_recipient:isDemo?to:null,p_demo:isDemo});
 if(job===null)return 'review';
 if(!UUID.test(job))throw Error('Invalid notification job identity');
 return dispatch(ctx,job);
}

export async function handleNotificationWorker(req,res,env=process.env,request=fetch){
 res.setHeader('Cache-Control','no-store');
 if(req.method!=='POST'){res.setHeader('Allow','POST');return res.status(405).json({error:'Method not allowed'});}
 const secret=env.HOTEL_NOTIFICATION_WORKER_TOKEN,given=req.headers?.authorization;
 if(typeof secret!=='string'||secret.length<32||!enabled(env))return res.status(503).json({error:'Notification delivery unavailable'});
 const expected=Buffer.from('Bearer '+secret);
 const supplied=typeof given==='string'?Buffer.from(given):null;
 const bearer=Boolean(supplied&&supplied.length===expected.length&&timingSafeEqual(supplied,expected));
 const nonce=req.headers?.['x-hotel-cron-nonce'];
 const signed=typeof given==='string'&&/^HotelCron [a-f0-9]{64}$/.test(given)&&typeof nonce==='string'&&UUID.test(nonce);
 const property=env.HOTEL_PROPERTY_ID;
 if(!bearer&&!signed)return res.status(403).json({error:'Forbidden'});
 if(!UUID.test(property||''))return res.status(503).json({error:'Notification delivery unavailable'});
 if(!bearer){
  const signature=createHmac('sha256',secret).update('hotel-os-notification-v1:'+property.toLowerCase()+':'+nonce.toLowerCase(),'utf8').digest();
  const provided=Buffer.from(given.slice('HotelCron '.length),'hex');
  if(provided.length!==signature.length||!timingSafeEqual(provided,signature))return res.status(403).json({error:'Forbidden'});
 }
 const db=supabaseAdminConfig(env);
 if(!db)return res.status(503).json({error:'Notification delivery unavailable'});
 try{
  const ctx={base:db.url,headers:supabaseAdminHeaders(db),env,request};
  if(!bearer){
   const accepted=await rpc(ctx,'hotel_consume_notification_cron_nonce',{p_property:property,p_nonce:nonce.toLowerCase()});
   if(accepted!==true)return res.status(403).json({error:'Forbidden'});
  }
  const state=await dispatch(ctx,null);
  return res.status(200).json({state});
 }catch{return res.status(503).json({error:'Notification delivery unavailable'});}
}
