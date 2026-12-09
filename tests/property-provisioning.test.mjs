import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePropertyProvisioning} from '../server/property-provisioning.js';

const secret='p'.repeat(48),id='00000000-0000-4000-8000-000000000010';
const requestKey='00000000-0000-4000-8000-000000000011';
const env={HOTEL_PROPERTY_PROVISIONING_SECRET:secret,HOTEL_PROPERTY_PROVISIONING_ENABLED:'true',
 SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'test-service-role-key-xxxxxxxxxxxx'};
const payload={name:'Sample Hotel',timezone:'Africa/Lagos',ownerEmail:'Owner@Example.Invalid',requestKey};
function response(){let code=200,body;return{headers:{},setHeader(k,v){this.headers[k]=v},status(n){code=n;return this},json(v){body=v;return this},get(){return{code,body}}};}
function request(body=payload){return{method:'POST',headers:{authorization:'Bearer '+secret,'content-type':'application/json'},body};}

test('property provisioning is POST-only, secret-gated, and disabled without explicit enablement',async()=>{
 let out=response();await handlePropertyProvisioning({method:'GET',headers:{}},out,env,async()=>{throw Error('must not call')});assert.equal(out.get().code,405);
 out=response();await handlePropertyProvisioning(request(),out,{...env,HOTEL_PROPERTY_PROVISIONING_SECRET:'short'},async()=>{throw Error('must not call')});assert.equal(out.get().code,403);
 out=response();await handlePropertyProvisioning(request(),out,{...env,HOTEL_PROPERTY_PROVISIONING_ENABLED:'false'},async()=>{throw Error('must not call')});assert.equal(out.get().code,503);
});

test('property provisioning sends only validated data to the service-role RPC',async()=>{
 const out=response(),calls=[];
 await handlePropertyProvisioning(request(),out,env,async(url,options)=>{
  calls.push({url:String(url),options});return Response.json(id);
 });
 assert.equal(out.get().code,200);assert.deepEqual(out.get().body,{propertyId:id});
 assert.equal(out.headers['Cache-Control'],'no-store');assert.equal(calls.length,1);
 assert.ok(calls[0].url.endsWith('/rpc/hotel_provision_property'));
 assert.deepEqual(JSON.parse(calls[0].options.body),{
  p_name:'Sample Hotel',p_timezone:'Africa/Lagos',p_owner_email:'owner@example.invalid',p_request_key:requestKey
 });
 assert.equal(calls[0].options.headers.Authorization.startsWith('Bearer '),true);
 assert.equal(JSON.stringify(out.get().body).includes('owner@example.invalid'),false);
});

test('property provisioning validates timezone, email, UUID and exact request shape before RPC',async()=>{
 for(const body of [
  {...payload,timezone:'Mars/Olympus'},
  {...payload,ownerEmail:'invalid'},
  {...payload,requestKey:'not-a-uuid'},
  {...payload,unexpected:true}
 ]){
  const out=response();await handlePropertyProvisioning(request(body),out,env,async()=>{throw Error('must not call')});assert.equal(out.get().code,422);
 }
 const out=response();await handlePropertyProvisioning({method:'POST',headers:{authorization:'Bearer '+secret,'content-type':'text/plain'},body:payload},out,env,async()=>{throw Error('must not call')});assert.equal(out.get().code,415);
});

test('provisioning conflicts and upstream failures return safe responses',async()=>{
 let out=response();await handlePropertyProvisioning(request(),out,env,async()=>Response.json({code:'23505'},{status:409}));assert.equal(out.get().code,409);
 out=response();await handlePropertyProvisioning(request(),out,env,async()=>Response.json({code:'22023'},{status:400}));assert.equal(out.get().code,422);
 out=response();await handlePropertyProvisioning(request(),out,env,async()=>Response.json('not-a-uuid'));assert.equal(out.get().code,503);
 out=response();await handlePropertyProvisioning(request(),out,env,async()=>new Response(null,{status:500}));assert.equal(out.get().code,503);
});
