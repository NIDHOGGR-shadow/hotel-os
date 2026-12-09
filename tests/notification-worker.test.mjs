import test from 'node:test';
import assert from 'node:assert/strict';
import {handleNotificationWorker} from '../server/notification-worker.js';
import {markNotificationSent} from '../server/notification-outbox.js';

const secret='w'.repeat(48),reference='hotel-00000000-0000-4000-8000-000000000025';
const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'test-service-role-key-xxxxxxxxxxxx',
 HOTEL_NOTIFICATION_WORKER_SECRET:secret,RESEND_API_KEY:'re_test123',HOTEL_BOOKING_EMAIL_FROM:'hello@example.com'};
function response(){let code=200,body;return{setHeader(){},status(x){code=x;return this},json(x){body=x;return this},get(){return{code,body}}};}
function job(){return{job_id:'00000000-0000-4000-8000-000000000005',lease_token:'00000000-0000-4000-8000-000000000006',reference,amount_minor:150000,currency:'NGN',recipient:'guest@example.com'};}
function authorized(){return{method:'POST',headers:{authorization:'Bearer '+secret}};}

test('notification worker is POST-only and requires a strong bearer secret',async()=>{
 const get=response();await handleNotificationWorker({method:'GET',headers:{}},get,env,async()=>{throw Error('must not call')});assert.equal(get.get().code,405);
 const denied=response();await handleNotificationWorker(authorized(),denied,{...env,HOTEL_NOTIFICATION_WORKER_SECRET:'short'},async()=>{throw Error('must not call')});assert.equal(denied.get().code,403);
 const missing=response();await handleNotificationWorker({method:'POST',headers:{}},missing,env,async()=>{throw Error('must not call')});assert.equal(missing.get().code,403);
});

test('notification worker leases and acknowledges an accepted reservation receipt',async()=>{
 const out=response(),calls=[];
 await handleNotificationWorker(authorized(),out,env,async(url,options={})=>{
  calls.push({url:String(url),options});
  if(String(url).endsWith('/hotel_claim_notification_jobs'))return Response.json([job()]);
  if(String(url)==='https://api.resend.com/emails')return Response.json({id:'email-fixture'});
  if(String(url).endsWith('/hotel_finish_notification_job'))return Response.json('sent');
  throw Error('Unexpected URL '+url);
 });
 assert.equal(out.get().code,200);assert.deepEqual(out.get().body,{processed:1,accepted:1,retried:0,failed:0});
 const send=calls.find(x=>x.url==='https://api.resend.com/emails');
 assert.equal(send.options.headers['Idempotency-Key'],'hotel-receipt/'+reference);
 assert.equal(JSON.parse(send.options.body).to[0],'guest@example.com');
 const finish=JSON.parse(calls.find(x=>x.url.endsWith('/hotel_finish_notification_job')).options.body);
 assert.equal(finish.p_accepted,true);assert.equal(finish.p_error_code,null);
});

test('provider failure records a retry without exposing recipient data',async()=>{
 const out=response(),calls=[];
 await handleNotificationWorker(authorized(),out,env,async(url,options={})=>{
  calls.push({url:String(url),options});
  if(String(url).endsWith('/hotel_claim_notification_jobs'))return Response.json([job()]);
  if(String(url)==='https://api.resend.com/emails')return new Response(null,{status:503});
  if(String(url).endsWith('/hotel_finish_notification_job'))return Response.json('queued');
  throw Error('Unexpected URL '+url);
 });
 assert.equal(out.get().code,200);assert.deepEqual(out.get().body,{processed:1,accepted:0,retried:1,failed:0});
 const finish=JSON.parse(calls.find(x=>x.url.endsWith('/hotel_finish_notification_job')).options.body);
 assert.equal(finish.p_accepted,false);assert.equal(finish.p_error_code,'provider_failed');
 assert.equal(JSON.stringify(out.get().body).includes('guest@example.com'),false);
});

test('invalid notification data fails immediately without a provider call',async()=>{
 const out=response(),calls=[];
 await handleNotificationWorker(authorized(),out,env,async(url,options={})=>{
  calls.push({url:String(url),options});
  if(String(url).endsWith('/hotel_claim_notification_jobs'))return Response.json([{...job(),currency:'USD'}]);
  if(String(url).endsWith('/hotel_finish_notification_job'))return Response.json('failed');
  throw Error('Invalid job must not reach the provider');
 });
 assert.equal(out.get().code,200);assert.deepEqual(out.get().body,{processed:1,accepted:0,retried:0,failed:1});
 const finish=JSON.parse(calls.find(x=>x.url.endsWith('/hotel_finish_notification_job')).options.body);
 assert.equal(finish.p_error_code,'invalid_details');
});

test('unconfigured email delivery does not claim queue work',async()=>{
 const out=response();
 await handleNotificationWorker(authorized(),out,{...env,RESEND_API_KEY:''},async()=>{throw Error('must not call')});
 assert.equal(out.get().code,503);
});

test('immediate accepted Paystack receipts acknowledge their queued outbox job',async()=>{
 const calls=[];
 const sent=await markNotificationSent(reference,{env,request:async(url,options)=>{
  calls.push({url:String(url),options});return Response.json(true);
 }});
 assert.equal(sent,true);assert.equal(calls.length,1);
 assert.ok(calls[0].url.endsWith('/hotel_mark_notification_sent'));
 assert.deepEqual(JSON.parse(calls[0].options.body),{p_reference:reference});
 assert.equal(await markNotificationSent('bad-reference',{env,request:async()=>{throw Error('must not call')}}),false);
});
