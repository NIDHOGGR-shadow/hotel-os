import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedCharge} from '../server/payment-integrity.js';
import {readFoodOrder,settleFoodCharge,fulfillmentVerified,insertRedemption} from '../server/food-settlement.js';

const base='https://isolated.supabase.co',headers={apikey:'fixture', 'Content-Type':'application/json'};
const property='00000000-0000-4000-8000-000000000001',staff='00000000-0000-4000-8000-000000000002';
const reference='food-00000000-0000-4000-8000-000000000003';
const env={PAYSTACK_SECRET_KEY:'sk_live_fixture'};
const tx={id:123,reference,amount:30000,currency:'NGN',domain:'live',status:'success',paid_at:'2030-11-13T09:00:00Z'};
const charge=verifiedCharge(tx,reference,env.PAYSTACK_SECRET_KEY);
const order={reference,property_id:property,amount_minor:30000,item_name:'Dinner',quantity:1,delivery_kind:'room',delivery_label:'101',paid_at:null};
const paid={...order,paid_at:tx.paid_at};
function storage(options={}){
 let row=Object.hasOwn(options,'order')?options.order:order;
 let ledger=options.ledger??null,redemption=null,patches=0,deliveries=0;
 const calls=[];
 const request=async(url,opts)=>{
  calls.push({url,opts});const u=new URL(url);const method=opts.method;const path=u.pathname;
  if(path.endsWith('/rpc/hotel_settle_food_payment')){
   assert.equal(method,'POST');
   const input=JSON.parse(opts.body);
   assert.deepEqual(input,{p_property:property,p_reference:reference,p_transaction_id:'123',
    p_amount_minor:30000,p_currency:'NGN',p_environment:'live',p_paid_at:tx.paid_at});
   if(options.rpcFailure)return new Response(null,{status:503});
   if(!row)return Response.json({state:'unknown'});
   if(row.property_id!==property||row.amount_minor!==charge.amount_minor||
      (row.paid_at&&row.paid_at!==tx.paid_at)||ledger&&[
      'reference','paystack_transaction_id','amount_minor','currency','environment'
     ].some(key=>ledger[key]!==charge[key]))return Response.json({state:'review'});
   if(options.badResult)return Response.json({state:'settled',order:{...paid,reference:'other'}});
   ledger??=charge;
   if(!row.paid_at){row=paid;patches++;}
   return Response.json({state:'settled',order:row});
  }
  if(path.endsWith('/hotel_food_purchases')){
   assert.equal(method,'GET');
   assert.equal(u.searchParams.get('property_id'),'eq.'+property);
   return Response.json(row?[row]:[]);
  }
  if(path.endsWith('/hotel_receipt_redemptions')){
   assert.equal(method,'POST');assert.equal(opts.headers.Prefer,'resolution=ignore-duplicates,return=representation');
   assert.equal(u.searchParams.get('on_conflict'),'reference');
   if(options.redemptionFailure)return new Response(null,{status:503});
   if(redemption)return Response.json([]);
   redemption={...JSON.parse(opts.body),redeemed_at:tx.paid_at};deliveries++;
   return Response.json([options.badRedemption?{...redemption,staff_user_id:property}:redemption]);
  }
  throw Error('Unexpected request '+url);
 };return {request,calls,counts:()=>({patches,deliveries}),ledger:()=>ledger};
}
const settle=(s,c=charge)=>settleFoodCharge(base,headers,property,c,s.request);
test('B08 a single RPC settles the exact verified food charge',async()=>{const s=storage();assert.deepEqual(await settle(s),{state:'settled',order:paid});assert.equal(s.counts().patches,1);assert.equal(s.calls.length,1);assert.deepEqual(s.ledger(),charge)});
test('B08 duplicate callback is safe and preserves paid timestamp',async()=>{const s=storage();await settle(s);assert.deepEqual(await settle(s),{state:'settled',order:paid});assert.equal(s.counts().patches,1)});
test('B08 a matching historical ledger can recover an unpaid order',async()=>{const s=storage({ledger:charge});assert.equal((await settle(s)).state,'settled');assert.equal(s.calls.length,1)});
test('B08 concurrent settlement converges on one order write',async()=>{const s=storage();const results=await Promise.all(Array.from({length:100},()=>settle(s)));assert.equal(results.filter(r=>r.state==='settled').length,100);assert.equal(s.counts().patches,1)});
for(const [name,change] of [['test environment',{environment:'test'}],['wrong currency',{currency:'USD'}],['negative amount',{amount_minor:-1}],['fractional amount',{amount_minor:1.5}],['missing provider ID',{paystack_transaction_id:undefined}],['missing payment date',{paid_at:null}],['invalid date',{paid_at:'not-a-date'}],['wrong reference',{reference:'hotel-abc'}]]){
 test('B08 rejects '+name+' without storage calls',async()=>{const s=storage();assert.deepEqual(await settle(s,{...charge,...change}),{state:'review'});assert.equal(s.calls.length,0)});
}
test('B08 foreign or unknown order never gets marked paid',async()=>{const s=storage({order:null});assert.deepEqual(await settle(s),{state:'unknown'});assert.equal(s.calls.length,1);const f=storage({order:{...order,property_id:staff}});assert.equal((await settle(f)).state,'review');assert.equal(f.calls.length,1)});
test('B08 changed amount is review, before any ledger write',async()=>{const s=storage({order:{...order,amount_minor:1}});assert.equal((await settle(s)).state,'review');assert.equal(s.calls.length,1)});
for(const [name,change] of [['transaction ID',{paystack_transaction_id:'124'}],['amount',{amount_minor:1}],['currency',{currency:'USD'}],['environment',{environment:'test'}],['reference',{reference:'other'}]]){
 test('B08 conflicting ledger '+name+' prevents food settlement',async()=>{const s=storage({ledger:{...charge,...change}});assert.equal((await settle(s)).state,'review');assert.equal(s.counts().patches,0)});
}
test('B08 mismatched historical paid timestamp requires review',async()=>{const s=storage({order:{...paid,paid_at:'2030-11-13T08:00:00Z'}});assert.equal((await settle(s)).state,'review');assert.equal(s.counts().patches,0)});
test('B08 wrong returned RPC identity cannot produce a receipt',async()=>{const s=storage({badResult:true});assert.equal((await settle(s)).state,'review')});
test('B08 failed settlement RPC grants no receipt and can be retried',async()=>{const s=storage({rpcFailure:true});await assert.rejects(()=>settle(s));assert.equal(s.ledger(),null);assert.equal(s.counts().patches,0);assert.equal((await settle(storage())).state,'settled')});
test('B09 exact live provider and ledger evidence permits fulfillment',()=>assert.equal(fulfillmentVerified(paid,charge,reference,property,tx,env),true));
for(const [name,row,ledger,transaction,settings] of [['unpaid order',order,charge,tx,env],['wrong property',{...paid,property_id:staff},charge,tx,env],['amount mismatch',paid,charge,{...tx,amount:1},env],['provider ID conflict',paid,charge,{...tx,id:124},env],['reversed',paid,charge,{...tx,status:'reversed'},env],['unknown domain',paid,charge,{...tx,domain:undefined},env],['missing ledger',paid,null,tx,env],['preview live key',paid,charge,tx,{...env,VERCEL_ENV:'preview'}],['test key',paid,charge,tx,{PAYSTACK_SECRET_KEY:'sk_test_fixture'}]]){
 test('B09 blocks fulfillment for '+name,()=>assert.equal(fulfillmentVerified(row,ledger,reference,property,transaction,settings),false));
}
test('B09 room redemption requires confirmed booking and live matching ledger',()=>{const ref='hotel-00000000-0000-4000-8000-000000000004',room={reference:ref,property_id:property,amount_minor:30000,currency:'NGN',status:'verified'},p={...tx,reference:ref},c=verifiedCharge(p,ref,env.PAYSTACK_SECRET_KEY);assert.equal(fulfillmentVerified(room,c,ref,property,p,env),true);assert.equal(fulfillmentVerified({...room,status:'initialized'},c,ref,property,p,env),false)});
test('B09 unique redemption returns proof of exactly one newly fulfilled request',async()=>{const s=storage();const outcomes=await Promise.all(Array.from({length:100},()=>insertRedemption(base,headers,property,reference,staff,s.request)));assert.equal(outcomes.filter(Boolean).length,1);assert.equal(s.counts().deliveries,1)});
test('B09 redemption must return correct reference, property, actor and timestamp',async()=>{const s=storage({badRedemption:true});await assert.rejects(()=>insertRedemption(base,headers,property,reference,staff,s.request))});
test('B09 unknown redemption outcome is not permission to fulfill',async()=>{const s=storage({redemptionFailure:true});await assert.rejects(()=>insertRedemption(base,headers,property,reference,staff,s.request));assert.equal(s.counts().deliveries,0)});
test('B09 invalid scope is refused before attempting redemption',async()=>{const s=storage();await assert.rejects(()=>insertRedemption(base,headers,property,reference,'wrong',s.request));assert.equal(s.calls.length,0)});
test('B08 read-only lookup rejects invalid reference without accessing database',async()=>{const s=storage();await assert.rejects(()=>readFoodOrder(base,headers,property,'../bad',s.request));assert.equal(s.calls.length,0)});
