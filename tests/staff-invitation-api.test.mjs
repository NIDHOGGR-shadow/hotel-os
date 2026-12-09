import test from 'node:test';
import assert from 'node:assert/strict';
import {handleStaffInvite} from '../server/staff-invitations.js';
const env={SUPABASE_URL:'https://hotel-qa.supabase.co',SUPABASE_ANON_KEY:'fixture-public',SUPABASE_SERVICE_ROLE_KEY:'fixture-secret-not-a-real-key',HOTEL_PROPERTY_ID:'22222222-2222-4222-8222-222222222222',HOTEL_PUBLIC_URL:'https://hotel.example.invalid'};
function response(){let status,body;return {setHeader(){},status(n){status=n;return this},json(v){body=v},result(){return {status,body}}}}
async function invite(role,permissionStatus=200){
 const calls=[];const res=response();
 await handleStaffInvite({method:'POST',headers:{authorization:'Bearer fixture-user'},body:{email:'event@example.invalid',role}},res,env,async(url,options)=>{
  calls.push({url:String(url),options});
  if(String(url).endsWith('/auth/v1/user'))return Response.json({id:'fixture'});
  if(String(url).endsWith('/rpc/hotel_invite_staff'))return Response.json('fixture-invite',{status:permissionStatus});
  if(String(url).includes('/auth/v1/invite?'))return Response.json({id:'fixture'});
  throw Error('Unexpected endpoint');
 });return {...res.result(),calls};
}
test('Events staff use the same verified owner invitation flow',async()=>{
 const r=await invite('events');assert.equal(r.status,200);assert.equal(r.body.emailSent,true);
 assert.equal(r.calls.length,3);assert.equal(JSON.parse(r.calls[1].options.body).p_role,'events');assert.equal(r.calls[1].options.headers.Authorization,'Bearer fixture-user');
});
test('Forbidden invitations never invoke Auth admin delivery',async()=>{
 const r=await invite('events',403);assert.equal(r.status,403);assert.equal(r.calls.length,2);
});
test('Owner and unknown invitation roles are rejected before outbound requests',async()=>{
 for(const role of ['owner','unknown',null]){const r=await invite(role);assert.equal(r.status,422);assert.equal(r.calls.length,0);}
});
