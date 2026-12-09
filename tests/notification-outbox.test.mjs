import test from 'node:test';
import {createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
import {queueBookingReceipt,handleNotificationWorker} from '../server/notification-outbox.js';
const property='22222222-2222-4222-8222-222222222222',job='33333333-3333-4333-8333-333333333333',token='44444444-4444-4444-8444-444444444444',reference='hotel-55555555-5555-4555-8555-555555555555';
const env={HOTEL_PROPERTY_ID:property,HOTEL_NOTIFICATIONS_ENABLED:'true',RESEND_API_KEY:'re_fixture',HOTEL_BOOKING_EMAIL_FROM:'hotel@example.invalid',HOTEL_NOTIFICATION_WORKER_TOKEN:'fixture-only-not-a-real-worker-token',SUPABASE_URL:'https://hotel-qa.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_fixture_not_a_real_key'};
const db=env.SUPABASE_URL,headers={apikey:'fixture-only'};
function response(){let status,body;return{setHeader(){},status(n){status=n;return this},json(v){body=v},result(){return{status,body}}};}
test('Room receipt dispatch uses the durable guest address and provider idempotency key',async()=>{
 const calls=[];const state=await queueBookingReceipt({base:db,headers,env,request:async(url,opts)=>{
  calls.push({url:String(url),opts});
  if(String(url).endsWith('/hotel_queue_booking_receipt')){assert.deepEqual(JSON.parse(opts.body),{p_property:property,p_reference:reference,p_recipient:null,p_demo:false});return Response.json(job);}
  if(String(url).endsWith('/hotel_claim_notification'))return Response.json({state:'claimed',id:job,token,template:'booking_receipt',payload:{reference,amountMinor:150000,to:'booked-guest@example.invalid',isDemo:false}});
  if(String(url)==='https://api.resend.com/emails'){assert.deepEqual(JSON.parse(opts.body).to,['booked-guest@example.invalid']);assert.equal(opts.headers['Idempotency-Key'],'hotel-receipt/'+reference);return Response.json({id:'fixture'});}
  if(String(url).endsWith('/hotel_finish_notification')){assert.equal(JSON.parse(opts.body).p_accepted,true);return Response.json(true);}
  throw Error('Unexpected endpoint');
 }},{reference,to:'untrusted@example.invalid',isDemo:false});
 assert.equal(state,'accepted');assert.equal(calls.length,4);
});
test('Delivery is disabled without configuration and rejects an unauthorized worker without outbound calls',async()=>{
 const request=async()=>{throw Error('No outbound call expected')};
 assert.equal(await queueBookingReceipt({base:db,headers,env:{...env,HOTEL_NOTIFICATIONS_ENABLED:'false'},request},{reference,isDemo:false}),'not_configured');
 const res=response();await handleNotificationWorker({method:'POST',headers:{authorization:'Bearer wrong'}},res,env,request);assert.equal(res.result().status,403);
});
test('Worker records retry instead of success when provider delivery fails',async()=>{
 const calls=[];const res=response();await handleNotificationWorker({method:'POST',headers:{authorization:'Bearer '+env.HOTEL_NOTIFICATION_WORKER_TOKEN}},res,env,async(url,opts)=>{
  calls.push(String(url));
  if(String(url).endsWith('/hotel_claim_notification'))return Response.json({state:'claimed',id:job,token,template:'booking_receipt',payload:{reference,amountMinor:150000,to:'booked-guest@example.invalid',isDemo:false}});
  if(String(url)==='https://api.resend.com/emails')return new Response(null,{status:503});
  if(String(url).endsWith('/hotel_finish_notification')){assert.deepEqual(JSON.parse(opts.body),{p_property:property,p_job:job,p_token:token,p_accepted:false});return Response.json(true);}
  throw Error('Unexpected endpoint');
 });assert.deepEqual(res.result(),{status:200,body:{state:'queued'}});assert.equal(calls.length,3);
});

test('Missing or malformed sender configuration does not consume a durable notification lease',async()=>{
 const states=[
  {...env,RESEND_API_KEY:undefined},
  {...env,RESEND_API_KEY:'not-a-resend-key'},
  {...env,RESEND_API_KEY:'re_'},
  {...env,RESEND_API_KEY:123},
  {...env,HOTEL_BOOKING_EMAIL_FROM:undefined},
  {...env,HOTEL_BOOKING_EMAIL_FROM:'invalid sender'},
  {...env,HOTEL_BOOKING_EMAIL_FROM:'a'.repeat(255)+'@example.invalid'},
  {...env,HOTEL_BOOKING_EMAIL_FROM:123}
 ];
 for(const candidate of states){
  let calls=0;const request=async()=>{calls++;throw Error('Configuration must be checked before queue dispatch')};
  assert.equal(candidate.HOTEL_NOTIFICATIONS_ENABLED,'true');
  assert.equal(await queueBookingReceipt({base:db,headers,env:candidate,request},{reference,isDemo:false}),'not_configured');
  const res=response();await handleNotificationWorker({method:'POST',headers:{authorization:'Bearer '+env.HOTEL_NOTIFICATION_WORKER_TOKEN}},res,candidate,request);
  assert.equal(res.result().status,503);
  assert.equal(calls,0,'No job claim or email request with unusable configuration');
 }
});
test('Corrected configuration permits the existing queued receipt to be dispatched without changing activation',async()=>{
 const pending={...env,HOTEL_BOOKING_EMAIL_FROM:'invalid sender'};
 let claims=0,deliveries=0,finishes=0;
 const request=async(url,opts)=>{
  if(String(url).endsWith('/hotel_claim_notification')){claims++;return Response.json({state:'claimed',id:job,token,template:'booking_receipt',payload:{reference,amountMinor:150000,to:'booked-guest@example.invalid',isDemo:false}});}
  if(String(url)==='https://api.resend.com/emails'){deliveries++;assert.equal(JSON.parse(opts.body).from,env.HOTEL_BOOKING_EMAIL_FROM);return Response.json({id:'fixture'});}
  if(String(url).endsWith('/hotel_finish_notification')){finishes++;assert.equal(JSON.parse(opts.body).p_accepted,true);return Response.json(true);}
  throw Error('Unexpected endpoint');
 };
 const req={method:'POST',headers:{authorization:'Bearer '+env.HOTEL_NOTIFICATION_WORKER_TOKEN}};
 const first=response();await handleNotificationWorker(req,first,pending,request);
 assert.equal(first.result().status,503);assert.equal(claims,0);
 const second=response();await handleNotificationWorker(req,second,{...pending,HOTEL_BOOKING_EMAIL_FROM:env.HOTEL_BOOKING_EMAIL_FROM},request);
 assert.deepEqual(second.result(),{status:200,body:{state:'accepted'}});
 assert.equal(claims,1);assert.equal(deliveries,1);assert.equal(finishes,1);
});

test('Native cron authenticates a property-bound signed nonce and consumes it before dispatch',async()=>{
 const nonce='66666666-6666-4666-8666-666666666666';
 const signature=createHmac('sha256',env.HOTEL_NOTIFICATION_WORKER_TOKEN).update('hotel-os-notification-v1:'+property+':'+nonce,'utf8').digest('hex');
 const req={method:'POST',headers:{authorization:'HotelCron '+signature,'x-hotel-cron-nonce':nonce}};
 const calls=[];let consumed=false;
 const request=async(url,opts)=>{
  const rpc=String(url).split('/').at(-1);calls.push(rpc);
  if(rpc==='hotel_consume_notification_cron_nonce'){
   assert.deepEqual(JSON.parse(opts.body),{p_property:property,p_nonce:nonce});
   if(consumed)return Response.json(false);
   consumed=true;return Response.json(true);
  }
  if(rpc==='hotel_claim_notification')return Response.json(null);
  throw Error('Unexpected outbound call');
 };
 const accepted=response();await handleNotificationWorker(req,accepted,env,request);
 assert.deepEqual(accepted.result(),{status:200,body:{state:'queued_or_already_sent'}});
 const replay=response();await handleNotificationWorker(req,replay,env,request);
 assert.equal(replay.result().status,403);
 assert.deepEqual(calls,['hotel_consume_notification_cron_nonce','hotel_claim_notification','hotel_consume_notification_cron_nonce']);
});
test('Native cron rejects tampered signatures, wrong property, invalid nonce and unready sender without claims',async()=>{
 const nonce='66666666-6666-4666-8666-666666666666';
 const signature=createHmac('sha256',env.HOTEL_NOTIFICATION_WORKER_TOKEN).update('hotel-os-notification-v1:'+property+':'+nonce).digest('hex');
 const req={method:'POST',headers:{authorization:'HotelCron '+signature,'x-hotel-cron-nonce':nonce}};
 let calls=0;const request=async()=>{calls++;throw Error('Unexpected call')};
 for(const [candidate,config,status] of [
  [{...req,headers:{...req.headers,authorization:'HotelCron '+'0'.repeat(64)}},env,403],
  [req,{...env,HOTEL_PROPERTY_ID:'77777777-7777-4777-8777-777777777777'},403],
  [{...req,headers:{...req.headers,'x-hotel-cron-nonce':'bad'}},env,403],
  [req,{...env,RESEND_API_KEY:undefined},503]
 ]){
  const res=response();await handleNotificationWorker(candidate,res,config,request);assert.equal(res.result().status,status);
 }
 assert.equal(calls,0);
});
