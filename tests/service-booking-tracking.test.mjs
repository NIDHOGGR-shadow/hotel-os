import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {handleGuestEnquiries} from '../server/guest-enquiries.js';

const property='11111111-1111-4111-8111-111111111111';
const enquiry='22222222-2222-4222-8222-222222222222';
const requestKey='33333333-3333-4333-8333-333333333333';
const reference='HREQ-ABCD1234EF567890';
const secret='synthetic-server-secret-key-never-use-in-production';
function token(key=secret){
 return createHmac('sha256',key).update('hotel-service-tracking:'+property+':'+reference+':'+requestKey).digest('hex');
}
function response(){
 return {statusCode:0,headers:{},body:null,setHeader(key,value){this.headers[key]=value;},status(code){this.statusCode=code;return this;},json(body){this.body=body;return this;}};
}
const env={SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_SERVICE_ROLE_KEY:secret,HOTEL_PROPERTY_ID:property};
const req=t=>({method:'POST',headers:{'content-type':'application/json'},body:{action:'track',reference,token:t}});
test('service tracking exposes confirmed hotel-local booking details without staff or guest-private fields',async()=>{
 const calls=[],res=response();
 const request=async(url)=>{
  calls.push(url);
  if(url.includes('/guest_enquiries?'))return new Response(JSON.stringify([{id:enquiry,request_key:requestKey,status:'in_progress'}]),{status:200});
  if(url.includes('/hotel_service_bookings?'))return new Response(JSON.stringify([{
   status:'confirmed',hotel_service_resources:{name:'Spa suite'},
   hotel_service_availability_slots:{service_date:'2027-02-10',starts_at:'15:00:00',ends_at:'15:30:00'},
   exception_note:'INTERNAL NOTE MUST NOT LEAK',confirmed_by:'staff-id'
  }]),{status:200});
  throw new Error('Unexpected request');
 };
 await handleGuestEnquiries(req(token()),res,env,request);
 assert.equal(res.statusCode,200);
 assert.deepEqual(res.body,{reference,status:'in_progress',booking:{
  status:'confirmed',resourceName:'Spa suite',date:'2027-02-10',startsAt:'15:00',endsAt:'15:30'
 }});
 assert.equal(calls.length,2);
 assert.equal(new URL(calls[1]).searchParams.get('enquiry_id'),'eq.'+enquiry);
 assert.doesNotMatch(JSON.stringify(res.body),/INTERNAL NOTE|staff-id|guest_email/);
});
test('invalid service tracking tokens cannot inspect booking records',async()=>{
 const calls=[],res=response();
 await handleGuestEnquiries(req('a'.repeat(64)),res,env,async url=>{
  calls.push(url);return new Response(JSON.stringify([{id:enquiry,request_key:requestKey,status:'in_progress'}]),{status:200});
 });
 assert.equal(res.statusCode,404);
 assert.equal(calls.length,1);
});
