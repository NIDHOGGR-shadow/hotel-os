import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePaymentAudit,handleAdminReconciliation} from '../server/staff-reconciliation.js';
const property='00000000-0000-4000-8000-000000000001';
const roomRef='hotel-00000000-0000-4000-8000-000000000002',foodRef='food-00000000-0000-4000-8000-000000000003';
const token='fixture-token-abcdefghijklmnopqrstuvwxyz1234567890';
const env={SUPABASE_URL:'https://isolated.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_fixture-only-not-real',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture-only-not-real',HOTEL_PROPERTY_ID:property,PAYSTACK_SECRET_KEY:'sk_live_fixture'};
const paidAt='2030-11-13T09:00:00Z';
const room={reference:roomRef,property_id:property,status:'verified',currency:'NGN',amount_minor:100000,paid_at:paidAt};
const food={reference:foodRef,property_id:property,amount_minor:30000,paid_at:paidAt};
const ledgerFor=(row,id)=>({reference:row.reference,paystack_transaction_id:String(id),amount_minor:row.amount_minor,currency:'NGN',environment:'live',paid_at:paidAt});
function response(){let status,body;const headers={};return {headers,setHeader(k,v){headers[k]=v},status(v){status=v;return this},json(v){body=v;return this},get(){return {status,body}}}}
function fixture(opts={}){
 const calls=[],rooms=opts.rooms??[room],foods=opts.foods??[food],charges=opts.charges??[ledgerFor(room,1),ledgerFor(food,2)];
 const request=async(url,config)=>{
  calls.push({url,config});assert.equal(config.method,'GET');assert.equal(config.body,undefined);
  const u=new URL(url);
  if(u.pathname==='/auth/v1/user'){
   assert.equal(config.headers.Authorization,'Bearer '+token);assert.equal(config.headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
   return opts.invalidUser?new Response(null,{status:401}):Response.json({id:property});
  }
  if(u.pathname.startsWith('/rest/v1/')){
   assert.equal(config.headers.apikey,env.SUPABASE_SECRET_KEY);assert.equal(config.headers.Authorization,undefined);
   if(u.pathname.endsWith('/staff_memberships')){
    assert.equal(u.searchParams.get('property_id'),'eq.'+property);assert.equal(u.searchParams.get('active'),'is.true');
    return Response.json(opts.role===null?[]:[{role:opts.role??'owner'}]);
   }
   if(u.pathname.endsWith('/hotel_checkout_sessions')||u.pathname.endsWith('/hotel_food_purchases')){
    assert.equal(u.searchParams.get('property_id'),'eq.'+property);
    const rows=u.pathname.endsWith('/hotel_checkout_sessions')?rooms:foods;
    const ref=u.searchParams.get('reference'),offset=Number(u.searchParams.get('offset')||0),limit=Number(u.searchParams.get('limit')||rows.length);const matched=ref&&!opts.rawSessions?rows.filter(r=>'eq.'+r.reference===ref):rows;return Response.json(matched.slice(offset,offset+limit));
   }
   if(u.pathname.endsWith('/paystack_verified_charges')){
    const filter=u.searchParams.get('reference');return Response.json(opts.rawLedger?charges:charges.filter(c=>filter==='eq.'+c.reference||filter?.slice(4,-1).split(',').includes(c.reference)));
   }
   if(u.pathname.endsWith('/stripe_verified_charges'))return Response.json(opts.stripeCharges??[]);
  }
  if(u.hostname==='api.paystack.co'){
   assert.equal(config.headers.Authorization,'Bearer sk_live_fixture');assert.equal(config.headers.apikey,undefined);
   if(u.pathname.startsWith('/transaction/verify/')){
    const ref=u.pathname.split('/').at(-1),row=[...rooms,...foods].find(r=>r.reference===ref),charge=charges.find(c=>c.reference===ref);
    return Response.json({status:true,data:{id:charge.paystack_transaction_id,reference:ref,domain:'live',status:'success',amount:row.amount_minor,currency:'NGN',paid_at:paidAt}});
   }
   if(['/refund','/dispute'].includes(u.pathname))return Response.json({status:true,data:[],meta:{total:0,page:1,pageCount:0}});
  }
  throw Error('Unexpected URL '+url);
 };
 const run=async(handler=handlePaymentAudit,req={})=>{
  const res=response();await handler({method:'GET',headers:{authorization:'Bearer '+token},query:{reference:roomRef},...req},res,env,request);return {...res.get(),headers:res.headers};
 };
 return {calls,run};
}
for(const role of ['owner','manager','accountant'])test('B10 '+role+' can read current audit evidence',async()=>{const f=fixture({role});const r=await f.run();assert.equal(r.status,200);assert.equal(r.body.state,'verified_current');assert.equal(r.body.unadjustedPaymentMinor,100000);assert.equal(r.headers['Cache-Control'],'no-store');assert.ok(r.body.observedAt)});
for(const role of ['front_desk','restaurant','inventory',null])test('B10 '+role+' cannot read payment audit',async()=>{const f=fixture({role});assert.equal((await f.run()).status,403);assert.equal(f.calls.length,2)});
test('B10 anonymous and revoked sessions cannot query a ledger',async()=>{const a=fixture();assert.equal((await a.run(handlePaymentAudit,{headers:{}})).status,403);assert.equal(a.calls.length,0);const b=fixture({invalidUser:true});assert.equal((await b.run()).status,403);assert.equal(b.calls.length,1)});
test('B10 audit is GET only, malformed reference is rejected',async()=>{const f=fixture();assert.equal((await f.run(handlePaymentAudit,{method:'POST'})).status,405);assert.equal((await f.run(handlePaymentAudit,{query:{reference:['wrong']}})).status,422);assert.equal(f.calls.length,0)});
test('B10 unknown or other-property reference cannot reach shared ledger',async()=>{const f=fixture({rooms:[]});assert.equal((await f.run()).status,404);assert.equal(f.calls.length,3)});
test('B10 food audit uses its property order and exact ledger identity',async()=>{const r=await fixture().run(handlePaymentAudit,{query:{reference:foodRef}});assert.equal(r.status,200);assert.equal(r.body.kind,'food');assert.equal(r.body.unadjustedPaymentMinor,30000)});
test('B10 combined snapshot labels matched gross historical payments and avoids provider requests',async()=>{
 const f=fixture();const r=await f.run(handleAdminReconciliation,{query:{includeFood:'1'}});assert.equal(r.status,200);assert.equal(r.body.summaryBasis,'historical_gross_ledger_match');assert.equal(r.body.summary.reconciledMinor,130000);assert.deepEqual(r.body.records.map(x=>x.kind),['room','food']);assert.deepEqual(r.body.coverage,{rooms:1,food:1,includeFood:true,truncated:false});assert.ok(f.calls.every(c=>!c.url.includes('api.paystack.co')));
});
test('B10 legacy report remains room-only by default',async()=>{const f=fixture();const r=await f.run(handleAdminReconciliation,{query:{}});assert.equal(r.status,200);assert.equal(r.body.summary.reconciledMinor,100000);assert.equal(r.body.coverage.food,0);assert.ok(f.calls.every(c=>!c.url.includes('hotel_food_purchases')))});
test('Historical reconciliation matches Stripe records by the saved session identity',async()=>{
 const stripeRoom={...room,payment_provider:'stripe',provider_session_id:'cs_live_fixture'};
 const stripeCharge={reference:roomRef,stripe_checkout_session_id:'cs_live_fixture',stripe_payment_intent_id:'pi_fixture',amount_minor:room.amount_minor,currency:'NGN',environment:'live',paid_at:paidAt};
 const matched=fixture({rooms:[stripeRoom],stripeCharges:[stripeCharge]});
 const result=await matched.run(handleAdminReconciliation);
 assert.equal(result.status,200);assert.equal(result.body.summary.reconciledMinor,room.amount_minor);
 assert.equal(result.body.records[0].paymentProvider,'stripe');
 assert.ok(matched.calls.every(call=>!call.url.includes('paystack_verified_charges')&&!call.url.includes('api.stripe.com')));
 const mismatch=fixture({rooms:[stripeRoom],stripeCharges:[{...stripeCharge,stripe_checkout_session_id:'cs_live_other'}]});
 assert.equal((await mismatch.run(handleAdminReconciliation)).body.records[0].reconciliation,'invalid_charge_identity');
});
test('B10 missing or invalid provider ID is excluded from historical matched gross',async()=>{const f=fixture({charges:[{...ledgerFor(room,1),paystack_transaction_id:'invalid'}]});const r=await f.run(handleAdminReconciliation);assert.equal(r.body.summary.reconciledMinor,0);assert.equal(r.body.summary.attentionCount,1);assert.equal(r.body.records[0].reconciliation,'invalid_charge_identity')});
for(const [name,opts] of [['foreign local record',{rooms:[{...room,property_id:'different'}]}],['duplicate local record',{rooms:[room,room]}],['duplicate ledger',{charges:[ledgerFor(room,1),ledgerFor(room,1)]}],['foreign ledger',{charges:[ledgerFor(food,2)],rawLedger:true}]])test('B10 '+name+' invalidates the snapshot',async()=>{const f=fixture(opts);assert.equal((await f.run(handleAdminReconciliation)).status,503)});
test('B10 bounded list exposes truncation rather than claiming all history',async()=>{const rooms=Array.from({length:101},(_,i)=>({...room,reference:'hotel-00000000-0000-4000-8000-'+String(i+100).padStart(12,'0')}));const f=fixture({rooms,charges:[]});const r=await f.run(handleAdminReconciliation);assert.equal(r.status,200);assert.equal(r.body.coverage.truncated,true);assert.equal(r.body.records.length,100);assert.equal(f.calls.filter(c=>c.url.includes('paystack_verified_charges?')).length,2)});

test('F4 finance pagination covers older records and keeps each page total scoped',async()=>{
 const rooms=Array.from({length:102},(_,i)=>({...room,reference:'hotel-00000000-0000-4000-8000-'+String(i+100).padStart(12,'0')}));
 const f=fixture({rooms,charges:rooms.map((r,i)=>ledgerFor(r,i+1))});
 const first=await f.run(handleAdminReconciliation,{query:{kind:'room',page:'0'}});
 assert.equal(first.status,200);assert.equal(first.body.records.length,100);assert.equal(first.body.summary.reconciledMinor,10000000);assert.equal(first.body.paging.hasNext,true);
 const next=await f.run(handleAdminReconciliation,{query:{kind:'room',page:'1'}});
 assert.equal(next.status,200);assert.equal(next.body.records.length,2);assert.equal(next.body.summary.reconciledMinor,200000);assert.equal(next.body.paging.hasPrevious,true);assert.equal(next.body.paging.hasNext,false);
 assert.equal(new Set([...first.body.records,...next.body.records].map(r=>r.reference)).size,102);assert.ok(f.calls.some(c=>new URL(c.url).searchParams.get('offset')==='100'));
 assert.ok(f.calls.every(c=>!c.url.includes('hotel_food_purchases')&&!c.url.includes('api.paystack.co')));
});
test('F4 exact lookup is property scoped, service scoped, read only and can find older receipts',async()=>{
 const rooms=Array.from({length:102},(_,i)=>({...room,reference:'hotel-00000000-0000-4000-8000-'+String(i+100).padStart(12,'0')}));
 const target=rooms.at(-1);const f=fixture({rooms,charges:[ledgerFor(target,1)]});
 const found=await f.run(handleAdminReconciliation,{query:{kind:'all',page:'0',lookup:target.reference}});
 assert.equal(found.status,200);assert.deepEqual(found.body.records.map(r=>r.reference),[target.reference]);assert.equal(found.body.paging.hasNext,false);
 const missing=await f.run(handleAdminReconciliation,{query:{kind:'all',lookup:roomRef}});assert.equal(missing.status,200);assert.deepEqual(missing.body.records,[]);
 assert.ok(f.calls.filter(c=>c.url.includes('hotel_checkout_sessions')).every(c=>new URL(c.url).searchParams.get('property_id')==='eq.'+property));
 assert.ok(f.calls.every(c=>!c.url.includes('hotel_food_purchases')&&!c.url.includes('api.paystack.co')));
 const foodOnly=fixture();const result=await foodOnly.run(handleAdminReconciliation,{query:{kind:'food',page:'0'}});assert.equal(result.status,200);assert.deepEqual(result.body.records.map(r=>r.reference),[foodRef]);assert.ok(foodOnly.calls.every(c=>!c.url.includes('hotel_checkout_sessions')));
});
test('F4 malformed page/lookup parameters and foreign returned receipt fail without ledger side effects',async()=>{
 for(const query of [{page:'-1'},{page:'1001'},{page:['1']},{page:'1.5'},{kind:'guest'},{lookup:['bad']},{lookup:'food-bad'},{lookup:foodRef,kind:'room'},{lookup:foodRef,page:'1'}]){
  const f=fixture();const r=await f.run(handleAdminReconciliation,{query});assert.equal(r.status,422,JSON.stringify(query));assert.equal(f.calls.length,2);
 }
 const f=fixture({rawSessions:true});const r=await f.run(handleAdminReconciliation,{query:{kind:'room',lookup:'hotel-00000000-0000-4000-8000-000000000999'}});assert.equal(r.status,503);assert.ok(f.calls.every(c=>!c.url.includes('verified_charges')));
});
test('F4 advanced report denies non-finance actors before property ledger read',async()=>{
 for(const role of ['restaurant','front_desk','inventory',null]){const f=fixture({role});const r=await f.run(handleAdminReconciliation,{query:{kind:'all',page:'1'}});assert.equal(r.status,403);assert.equal(f.calls.length,2);}
});
