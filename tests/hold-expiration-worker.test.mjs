import test from 'node:test';
import assert from 'node:assert/strict';
import {handleHoldExpirationWorker} from '../server/hold-expiration-worker.js';

const secret='e'.repeat(48),property='00000000-0000-4000-8000-000000000001';
const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'test-service-role-key-xxxxxxxxxxxx',
 HOTEL_PROPERTY_ID:property,HOTEL_HOLD_EXPIRY_WORKER_SECRET:secret,HOTEL_HOLD_EXPIRY_ENABLED:'true'};
function response(){let code=200,body;return{headers:{},setHeader(k,v){this.headers[k]=v},status(x){code=x;return this},json(x){body=x;return this},get(){return{code,body}}};}
function request(){return{method:'POST',headers:{authorization:'Bearer '+secret}};}

test('hold expiration is POST-only, strongly authenticated, and disabled by default',async()=>{
 let out=response();await handleHoldExpirationWorker({method:'GET',headers:{}},out,env,async()=>{throw Error('must not call')});assert.equal(out.get().code,405);
 out=response();await handleHoldExpirationWorker({method:'POST',headers:{}},out,env,async()=>{throw Error('must not call')});assert.equal(out.get().code,403);
 out=response();await handleHoldExpirationWorker(request(),out,{...env,HOTEL_HOLD_EXPIRY_ENABLED:'false'},async()=>{throw Error('must not call')});assert.equal(out.get().code,503);
 out=response();await handleHoldExpirationWorker(request(),out,{...env,HOTEL_HOLD_EXPIRY_WORKER_SECRET:'short'},async()=>{throw Error('must not call')});assert.equal(out.get().code,403);
});

test('hold expiration calls only the configured property and bounded batch',async()=>{
 const out=response(),calls=[];
 await handleHoldExpirationWorker(request(),out,env,async(url,options)=>{
  calls.push({url:String(url),options});return Response.json(7);
 });
 assert.equal(out.get().code,200);assert.deepEqual(out.get().body,{processed:7,batchLimit:100});
 assert.equal(out.headers['Cache-Control'],'no-store');assert.equal(calls.length,1);
 assert.ok(calls[0].url.endsWith('/rpc/hotel_expire_checkout_holds'));
 assert.deepEqual(JSON.parse(calls[0].options.body),{p_property:property,p_batch:100});
});

test('hold expiration fails closed on database and RPC errors',async()=>{
 let out=response();await handleHoldExpirationWorker(request(),out,env,async()=>new Response(null,{status:500}));assert.equal(out.get().code,503);
 out=response();await handleHoldExpirationWorker(request(),out,env,async()=>Response.json(101));assert.equal(out.get().code,503);
 out=response();await handleHoldExpirationWorker(request(),out,{...env,HOTEL_PROPERTY_ID:'bad'},async()=>{throw Error('must not call')});assert.equal(out.get().code,503);
});
