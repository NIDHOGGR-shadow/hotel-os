import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {handleGuestEnquiries} from '../server/guest-enquiries.js';

const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_abcdefgh0123456789abcdefgh',HOTEL_PROPERTY_ID:'00000000-0000-4000-8000-000000000001',HOTEL_PUBLIC_URL:'https://hotel.example'};
const reference='HREQ-0000000000000007',requestKey='00000000-0000-4000-8000-000000000007';
const token=createHmac('sha256',env.SUPABASE_SECRET_KEY).update('hotel-service-tracking:'+env.HOTEL_PROPERTY_ID+':'+reference+':'+requestKey).digest('hex');
function res(){let code,body;return {setHeader(){},status(v){code=v;return this},json(v){body=v;return this},get(){return {code,body}}}}
const row=(facility_appointment_state,facility_proposed_date=null,facility_proposed_time=null,facility_confirmed_date=null,facility_confirmed_time=null)=>({request_key:requestKey,status:'in_progress',facility_appointment_state,facility_proposed_date,facility_proposed_time,facility_confirmed_date,facility_confirmed_time,staff_note:'Never expose internal note'});
async function track(record){
 const out=res();let requestUrl='';
 await handleGuestEnquiries({method:'POST',headers:{origin:env.HOTEL_PUBLIC_URL,'content-type':'application/json'},body:{action:'track',reference,token}},out,env,async(url)=>{requestUrl=String(url);return Response.json(record?[record]:[])});
 return {result:out.get(),requestUrl};
}
test('facility guest tracking exposes only the proposed or confirmed status and time',async()=>{
 const proposed=await track(row('proposed','2027-06-01','15:00:00',null,null));
 assert.equal(new URL(proposed.requestUrl).searchParams.get('property_id'),'eq.'+env.HOTEL_PROPERTY_ID);
 assert.deepEqual(proposed.result.body,{reference,status:'in_progress',facilityState:'proposed',proposedDate:'2027-06-01',proposedTime:'15:00',confirmedDate:null,confirmedTime:null});
 assert.equal(JSON.stringify(proposed.result.body).includes('internal note'),false);
 const confirmed=await track(row('confirmed','2027-06-01','15:00:00','2027-06-01','15:00:00'));
 assert.deepEqual(confirmed.result.body,{reference,status:'in_progress',facilityState:'confirmed',proposedDate:'2027-06-01',proposedTime:'15:00',confirmedDate:'2027-06-01',confirmedTime:'15:00'});
});
test('facility guest tracking accurately keeps unreviewed enquiries unconfirmed and hides cross-property records',async()=>{
 const requested=await track(row('requested'));
 assert.equal(requested.result.body.facilityState,'requested');
 assert.equal(requested.result.body.confirmedDate,null);
 const missing=await track(null);
 assert.equal(missing.result.code,404);
});
