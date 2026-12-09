import test from 'node:test';
import assert from 'node:assert/strict';
import {checkoutAttempt,findCheckoutAttempt,recoveryResponse} from '../server/checkout-attempt.js';
const property='00000000-0000-4000-8000-000000000001';
const id='10000000-0000-4000-8000-000000000001';
const input={checkoutAttemptId:id,quotedRateMinor:75000};
const attempt=checkoutAttempt(input,property,2);
const db={url:'https://isolated.supabase.co',key:'fixture',property,modern:true};
test('B03 same attempt survives changed price, retries and process restarts',()=>{
 assert.match(attempt.reference,/^hotel-[0-9a-f-]{36}$/);
 assert.equal(checkoutAttempt({...input,quotedRateMinor:85000},property,3).reference,attempt.reference);
 assert.equal(checkoutAttempt({...input,checkoutAttemptId:id.toUpperCase()},property,2).reference,attempt.reference);
 assert.equal(attempt.amountMinor,150000);
});
test('B03 distinct property and distinct client attempt never reuse the reference',()=>{
 assert.notEqual(checkoutAttempt(input,'00000000-0000-4000-8000-000000000002',2).reference,attempt.reference);
 assert.notEqual(checkoutAttempt({...input,checkoutAttemptId:'20000000-0000-4000-8000-000000000001'},property,2).reference,attempt.reference);
});
test('Legacy request remains compatible until the versioned contract is enforced',()=>assert.deepEqual(checkoutAttempt({},property,2),{legacy:true}));
for(const [name,body,nights] of [
 ['missing attempt ID',{quotedRateMinor:1},2],['missing quote',{checkoutAttemptId:id},2],['malformed ID',{...input,checkoutAttemptId:'guest'},2],['non-v4 UUID',{...input,checkoutAttemptId:'10000000-0000-1000-8000-000000000001'},2],['string quote',{...input,quotedRateMinor:'75000'},2],['fractional quote',{...input,quotedRateMinor:1.5},2],['zero quote',{...input,quotedRateMinor:0},2],['negative quote',{...input,quotedRateMinor:-1},2],['over cap',{...input,quotedRateMinor:100000000000},2],['invalid nights',input,0],['too many nights',input,31]]){
 test('B01/B02 rejects '+name,()=>assert.equal(checkoutAttempt(body,property,nights),null));
}
test('B03 lookup only exposes minimal state for the exact property and reference',async()=>{
 const row={reference:attempt.reference,status:'initialized',payment_provider:null};
 const found=await findCheckoutAttempt(db,attempt.reference,async(url,opts)=>{
  const q=new URL(url).searchParams;
  assert.equal(q.get('property_id'),'eq.'+property);assert.equal(q.get('reference'),'eq.'+attempt.reference);
  assert.equal(q.get('select'),'reference,status,expires_at,payment_provider');assert.equal(opts.method,'GET');
  return Response.json([row]);
 });assert.deepEqual(found,row);
});
test('B03 missing attempt is a clean absence',async()=>assert.equal(await findCheckoutAttempt(db,attempt.reference,async()=>Response.json([])),null));
for(const [name,rows] of [['wrong reference',[{reference:'wrong',status:'pending'}]],['wrong state',[{reference:attempt.reference,status:'paid'}]],['ambiguous rows',[{},{}]],['malformed response',{}]]){
 test('B03 '+name+' fails closed',async()=>assert.rejects(()=>findCheckoutAttempt(db,attempt.reference,async()=>Response.json(rows))));
}
test('B04 database lookup error must not trigger new initialization',async()=>assert.rejects(()=>findCheckoutAttempt(db,attempt.reference,async()=>new Response(null,{status:503}))));
test('B04 recovery contains an existing reference and status route, never a new charge link',()=>{
 const r=recoveryResponse(attempt.reference,'initialized');assert.equal(r.reference,attempt.reference);assert.equal(r.checkoutState,'initialized');assert.equal(r.recoveryRequired,true);assert.equal(r.authorizationUrl,undefined);assert.equal(r.paymentStatusUrl,'/payment-callback.html?reference='+attempt.reference);
 assert.equal(recoveryResponse(attempt.reference,'malformed').checkoutState,'unknown');
});

import {allocateCheckoutAttempt} from '../server/checkout-attempt.js';
const params={p_property:property,p_room_type:'00000000-0000-4000-8000-000000000003',p_guests:2};
function isolatedStorage(){
 const rows=new Map();let allocations=0,lookups=0;
 const request=async(url)=>{
  lookups++;
  const ref=new URL(url).searchParams.get('reference').slice(3);
  return Response.json(rows.has(ref)?[rows.get(ref)]:[]);
 };
 const rpc=async(db,name,data)=>{
  assert.equal(name,'hotel_create_quoted_checkout');
  assert.equal(data.p_property,property);assert.equal(data.p_quoted_rate_minor,75000);
  if(rows.has(data.p_reference))throw Object.assign(Error('duplicate checkout reference'),{code:503});
  allocations++;
  rows.set(data.p_reference,{reference:data.p_reference,status:'pending'});
  return [{reference:data.p_reference,amount_minor:150000,currency:'NGN'}];
 };
 return {rows,request,rpc,counts:()=>({allocations,lookups})};
}
test('B03 simulated 100 concurrent workers sharing a durable key admit one allocation',async()=>{
 const store=isolatedStorage();
 const results=await Promise.all(Array.from({length:100},()=>allocateCheckoutAttempt(db,attempt,params,store.request,store.rpc)));
 assert.equal(results.filter(r=>r.status===200).length,1);
 assert.equal(results.filter(r=>r.status===409&&r.body.recoveryRequired).length,99);
 assert.equal(store.counts().allocations,1);assert.equal(store.rows.size,1);
});
test('B04 lost allocation response recovers original reference and never authorizes a second initialization',async()=>{
 const store=isolatedStorage();const uncertain=async(...args)=>{await store.rpc(...args);throw Error('Connection lost after commit')};
 const first=await allocateCheckoutAttempt(db,attempt,params,store.request,uncertain);
 const retry=await allocateCheckoutAttempt(db,attempt,params,store.request,store.rpc);
 assert.equal(first.status,409);assert.equal(retry.status,409);assert.equal(first.body.reference,attempt.reference);assert.equal(store.counts().allocations,1);
});
test('B02 changed price is an explicit conflict without a payment attempt',async()=>{
 const r=await allocateCheckoutAttempt(db,attempt,params,async()=>Response.json([]),async()=>{throw Object.assign(Error('Room price changed'),{code:409})});
 assert.deepEqual(r,{status:409,body:{error:'Room price changed'}});
});
test('B03 lookup unavailable fails closed without allocation',async()=>{
 let count=0;const r=await allocateCheckoutAttempt(db,attempt,params,async()=>new Response(null,{status:503}),async()=>{count++});
 assert.equal(r.status,503);assert.equal(r.body.reference,attempt.reference);assert.equal(count,0);
});
test('B04 retry of initialized or verified attempt recovers status without allocation',async()=>{
 for(const status of ['initialized','verified','expired','failed','manual_review']){
  let count=0;const r=await allocateCheckoutAttempt(db,attempt,params,async()=>Response.json([{reference:attempt.reference,status}]),async()=>{count++});
  assert.equal(r.status,409);assert.equal(r.body.checkoutState,status);assert.equal(count,0);
 }
});
