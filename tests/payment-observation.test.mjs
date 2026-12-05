import test from 'node:test';
import assert from 'node:assert/strict';
import {observePayment,readLedgerMatch,roomPaymentEvidence} from '../server/payment-observation.js';
import {verifiedCharge} from '../server/payment-integrity.js';
const ref='hotel-00000000-0000-4000-8000-000000000002';
const property='00000000-0000-4000-8000-000000000001';
const key='sk_test_fixture';
const base='https://isolated.supabase.co';
const headers={apikey:'fixture'};
const tx={id:123,reference:ref,status:'success',domain:'test',amount:150000,currency:'NGN',paid_at:'2030-11-13T09:00:00Z'};
const charge=verifiedCharge(tx,ref,key);
const provider=(change={})=>Response.json({status:true,data:{...tx,...change}});
const review={paymentStatus:'review',bookingConfirmed:false};
const pending={paymentStatus:'verified',bookingConfirmed:false};
for(const status of ['pending','ongoing','processing','queued','failed','abandoned','timeout','reversed']){
 test('B05 provider '+status+' cannot fulfill',async()=>{
  const state=['pending','ongoing','processing','queued'].includes(status)?'pending':status==='reversed'?'reversed':'failed';
  assert.deepEqual(await observePayment(provider({status}),ref,key),{state});
 });
}
test('B07 independently verified success preserves immutable identity',async()=>{
 assert.deepEqual(await observePayment(provider(),ref,key),{state:'verified',transaction:tx,charge});
});
for(const [name,change] of [['missing mode',{domain:undefined}],['wrong mode',{domain:'live'}],['wrong reference',{reference:'other'}],['unknown state',{status:'paid'}],['missing ID',{id:undefined}],['unsafe amount',{amount:1.5}],['string amount',{amount:'150000'}],['wrong currency shape',{currency:'ngn'}]]){
 test('B07 rejects '+name,async()=>assert.rejects(()=>observePayment(provider(change),ref,key)));
}
test('B05 not-found and explicit reference-not-found permit status recovery',async()=>{
 assert.deepEqual(await observePayment(new Response(null,{status:404}),ref,key),{state:'pending'});
 assert.deepEqual(await observePayment(Response.json({status:false,message:'Transaction reference not found'},{status:400}),ref,key),{state:'pending'});
});
for(const status of [400,401,403,429,500,503]){
 test('B05 provider HTTP '+status+' is an unavailable observation, not a failed charge',async()=>assert.rejects(()=>observePayment(Response.json({status:false,message:'Unavailable'},{status}),ref,key)));
}
test('B07 API success flag is mandatory',async()=>assert.rejects(()=>observePayment(Response.json({status:false,data:tx}),ref,key)));
test('B07 preserves full unsigned 64-bit provider ID',async()=>{
 const raw=JSON.stringify({status:true,data:tx}).replace('"id":123','"id":18446744073709551615');
 assert.equal((await observePayment(new Response(raw),ref,key)).charge.paystack_transaction_id,'18446744073709551615');
});
const session={reference:ref,property_id:property,status:'verified',amount_minor:150000,currency:'NGN',reservation_id:'00000000-0000-4000-8000-000000000003'};
const stay={id:session.reservation_id,property_id:property,status:'confirmed',currency:'NGN',total_minor:150000};
function storage({rooms=[session],charges=[charge],stays=[stay],roomStatus=200,ledgerStatus=200}={}){
 const calls=[];const request=async(url,opts)=>{
  calls.push({url,opts});assert.equal(opts.method,'GET');assert.equal(opts.headers,headers);
  return url.includes('hotel_checkout_sessions?')?Response.json(rooms,{status:roomStatus}):url.includes('/reservations?')?Response.json(stays):Response.json(charges,{status:ledgerStatus});
 };return {request,calls};
}
test('B07 exact ledger and room evidence permit receipt and confirmation',async()=>{
 const s=storage();const result=await roomPaymentEvidence(base,headers,property,charge,s.request);
 assert.deepEqual(result,{paymentStatus:'verified',bookingConfirmed:true,receipt:{reference:ref,amountMinor:150000,currency:'NGN',paidAt:tx.paid_at,reservationId:session.reservation_id}});
 assert.equal(s.calls.length,3);const query=new URL(s.calls[0].url).searchParams;
 assert.equal(query.get('property_id'),'eq.'+property);assert.equal(query.get('reference'),'eq.'+ref);assert.equal(query.get('limit'),'2');
});
test('B08 no ledger means no receipt even if session says verified',async()=>{
 const s=storage({charges:[]});assert.deepEqual(await roomPaymentEvidence(base,headers,property,charge,s.request),pending);
});
test('B08 a verified ledger with pending booking never confirms a room',async()=>{
 const s=storage({rooms:[{...session,status:'initialized'}]});const result=await roomPaymentEvidence(base,headers,property,charge,s.request);
 assert.equal(result.bookingConfirmed,false);assert.equal(result.receipt.amountMinor,150000);assert.equal(result.receipt.reservationId,undefined);
});
for(const status of ['expired','failed','manual_review']){
 test('B05 '+status+' stays under review after late success',async()=>{
  const s=storage({rooms:[{...session,status}]});assert.deepEqual(await roomPaymentEvidence(base,headers,property,charge,s.request),review);
 });
}
for(const [name,change] of [['foreign property',{property_id:'00000000-0000-4000-8000-000000000004'}],['wrong reference',{reference:'wrong'}],['changed amount',{amount_minor:1}],['wrong currency',{currency:'USD'}],['unknown state',{status:'paid'}]]){
 test('B07 '+name+' cannot reach the shared ledger',async()=>{
  const s=storage({rooms:[{...session,...change}]});assert.deepEqual(await roomPaymentEvidence(base,headers,property,charge,s.request),review);assert.equal(s.calls.length,1);
 });
}
test('B07 missing property checkout does not disclose another charge receipt',async()=>{
 const s=storage({rooms:[]});assert.deepEqual(await roomPaymentEvidence(base,headers,property,charge,s.request),pending);assert.equal(s.calls.length,1);
});
test('B07 invalid configured property fails before storage access',async()=>{
 const s=storage();await assert.rejects(()=>roomPaymentEvidence(base,headers,undefined,charge,s.request));assert.equal(s.calls.length,0);
});
for(const [name,change] of [['transaction ID',{paystack_transaction_id:'124'}],['amount',{amount_minor:1}],['currency',{currency:'USD'}],['environment',{environment:'live'}],['reference',{reference:'other'}]]){
 test('B08 conflicting ledger '+name+' suppresses fulfillment receipt',async()=>{
  const s=storage({charges:[{...charge,...change}]});assert.deepEqual(await roomPaymentEvidence(base,headers,property,charge,s.request),review);
 });
}
for(const [name,config] of [['room outage',{roomStatus:503}],['ledger outage',{ledgerStatus:503}],['duplicate rooms',{rooms:[session,session]}],['duplicate ledger',{charges:[charge,charge]}],['invalid rooms',{rooms:{}}]]){
 test('B08 '+name+' fails closed',async()=>{const s=storage(config);await assert.rejects(()=>roomPaymentEvidence(base,headers,property,charge,s.request))});
}
test('B07 sandbox ledger uses exactly the same identity check',async()=>{
 for(const [charges,expected] of [[[charge],'matched'],[[],'missing'],[[{...charge,environment:'live'}],'conflict']]){
  const s=storage({charges});assert.equal(await readLedgerMatch(base,headers,charge,s.request),expected);
 }
});

for(const state of ['cancelled','no_show','checked_out'])test('R19 historical payment never confirms '+state,async()=>{
 const s=storage({stays:[{...stay,status:state}]});const result=await roomPaymentEvidence(base,headers,property,charge,s.request);
 assert.equal(result.paymentStatus,'verified');assert.equal(result.bookingConfirmed,false);assert.equal(result.bookingStatus,state);assert.equal(result.receipt.reservationId,session.reservation_id);
 const query=new URL(s.calls[2].url).searchParams;assert.equal(query.get('property_id'),'eq.'+property);assert.equal(query.get('id'),'eq.'+session.reservation_id);
});
for(const stays of [[],[stay,stay],[{...stay,property_id:'other'}],[{...stay,id:'other'}],[{...stay,total_minor:1}],[{...stay,currency:'USD'}],[{...stay,status:'payment_pending'}]])test('R19 invalid current stay cannot issue active receipt '+JSON.stringify(stays),async()=>{
 const s=storage({stays});if(stays.length>1)await assert.rejects(()=>roomPaymentEvidence(base,headers,property,charge,s.request));
 else assert.deepEqual(await roomPaymentEvidence(base,headers,property,charge,s.request),review);
});
