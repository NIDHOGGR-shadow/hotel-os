import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyWebhookCharge,settleRoomCharge} from '../server/payment-settlement.js';

const property='00000000-0000-4000-8000-000000000001';
const reference='hotel-00000000-0000-4000-8000-000000000002';
const env={HOTEL_PROPERTY_ID:property,PAYSTACK_SECRET_KEY:'sk_test_fixture',VERCEL_ENV:'preview'};
const base='https://isolated.example';
const headers={apikey:'fixture-only'};
const payment={reference,amount:150000,currency:'NGN'};
const transaction={id:123,reference,status:'success',domain:'test',amount:150000,currency:'NGN',paid_at:'2030-11-13T09:00:00Z'};
const charge={reference,paystack_transaction_id:'123',amount_minor:150000,currency:'NGN',environment:'test',paid_at:transaction.paid_at};
function gateway({tx=transaction,stored=[charge],providerStatus=200,insertStatus=201,readStatus=200}={}){
 const calls=[];const request=async(url,options)=>{calls.push({url,options});
  if(url.includes('/transaction/verify/'))return Response.json({status:true,data:tx},{status:providerStatus});
  if(options.method==='POST')return new Response(null,{status:insertStatus});
  return Response.json(stored,{status:readStatus});
 };return {calls,request};
}
test('B06/B07 verify then store and read back exactly one immutable ledger row',async()=>{
 const g=gateway();const r=await verifyWebhookCharge(payment,env,base,headers,g.request);
 assert.equal(r.status,200);assert.deepEqual(r.charge,charge);assert.equal(g.calls.length,3);
 assert.equal(g.calls[0].options.method,'GET');assert.equal(g.calls[0].options.headers.Authorization,'Bearer sk_test_fixture');
 assert.deepEqual(JSON.parse(g.calls[1].options.body),charge);assert.equal(g.calls[2].options.method,'GET');
});
for(const [name,tx,claimed] of [['missing mode',{...transaction,domain:undefined},payment],['wrong mode',{...transaction,domain:'live'},payment],['failed',{...transaction,status:'failed'},payment],['wrong amount',transaction,{...payment,amount:1}],['coerced amount',transaction,{...payment,amount:'150000'}],['wrong currency',transaction,{...payment,currency:'USD'}],['wrong reference',{...transaction,reference:'other'},payment],['missing ID',{...transaction,id:undefined},payment]]){
 test('B07 rejects '+name+' before any ledger write',async()=>{const g=gateway({tx});const r=await verifyWebhookCharge(claimed,env,base,headers,g.request);assert.equal(r.status,422);assert.equal(g.calls.length,1)});
}
test('B05 preview must not use a live payment key',async()=>{const g=gateway();const r=await verifyWebhookCharge(payment,{...env,PAYSTACK_SECRET_KEY:'sk_live_fixture'},base,headers,g.request);assert.equal(r.status,503);assert.equal(g.calls.length,0)});
test('B07 provider unavailable does not write to ledger',async()=>{const g=gateway({providerStatus:503});const r=await verifyWebhookCharge(payment,env,base,headers,g.request);assert.equal(r.status,503);assert.equal(g.calls.length,1)});
test('B08 conflicting existing ledger identity prevents settlement',async()=>{const g=gateway({stored:[{...charge,paystack_transaction_id:'124'}]});const r=await verifyWebhookCharge(payment,env,base,headers,g.request);assert.equal(r.status,409);assert.equal(g.calls.length,3)});
for(const [name,config] of [['insert failure',{insertStatus:503}],['read failure',{readStatus:503}],['missing persisted row',{stored:[]}],['ambiguous persisted row',{stored:[charge,charge]}]]){
 test('B08 '+name+' remains retryable',async()=>{const g=gateway(config);await assert.rejects(()=>verifyWebhookCharge(payment,env,base,headers,g.request))});
}
const session={reference,amount_minor:150000,currency:'NGN',status:'initialized'};
function booking({sessions=[session],lookupStatus=200,rpcStatus=200,result='confirmed'}={}){
 const calls=[];const request=async(url,options)=>{calls.push({url,options});return options.method==='GET'?Response.json(sessions,{status:lookupStatus}):Response.json(result,{status:rpcStatus})};return {calls,request};
}
test('B08 matching property and amount reach existing atomic settlement RPC',async()=>{
 const b=booking();const r=await settleRoomCharge(charge,env,base,headers,b.request);assert.deepEqual(r,{status:200,bookingStatus:'confirmed'});
 assert.equal(b.calls.length,2);const q=new URL(b.calls[0].url).searchParams;
 assert.equal(q.get('property_id'),'eq.'+property);assert.equal(q.get('reference'),'eq.'+reference);
 assert.deepEqual(JSON.parse(b.calls[1].options.body),{p_reference:reference,p_amount_minor:150000,p_currency:'NGN'});
});
for(const [name,config,expected] of [['unknown or foreign property',{sessions:[]},'unknown'],['amount mismatch',{sessions:[{...session,amount_minor:1}]},'manual_review'],['currency mismatch',{sessions:[{...session,currency:'USD'}]},'manual_review'],['reference mismatch',{sessions:[{...session,reference:'other'}]},'manual_review']]){
 test('B08 '+name+' never settles a booking',async()=>{const b=booking(config);const r=await settleRoomCharge(charge,env,base,headers,b.request);assert.equal(r.bookingStatus,expected);assert.equal(b.calls.length,1)});
}
test('B08 test payment in production is audit only',async()=>{const b=booking();const r=await settleRoomCharge(charge,{...env,VERCEL_ENV:'production'},base,headers,b.request);assert.equal(r.bookingStatus,'sandbox_only_no_booking');assert.equal(b.calls.length,0)});
test('B08 missing property fails closed',async()=>{const b=booking();const r=await settleRoomCharge(charge,{...env,HOTEL_PROPERTY_ID:undefined},base,headers,b.request);assert.equal(r.status,503);assert.equal(b.calls.length,0)});
for(const [name,config] of [['lookup failure',{lookupStatus:503}],['ambiguous checkout',{sessions:[session,session]}],['RPC unavailable',{rpcStatus:503}],['invalid RPC output',{result:'paid'}]]){
 test('B08 '+name+' is not acknowledged as a successful settlement',async()=>{const b=booking(config);const r=await settleRoomCharge(charge,env,base,headers,b.request);assert.equal(r.status,503)});
}
test('B08 late payment review is propagated, not treated as a booking',async()=>{const b=booking({result:'manual_review'});const r=await settleRoomCharge(charge,env,base,headers,b.request);assert.equal(r.bookingStatus,'manual_review')});
