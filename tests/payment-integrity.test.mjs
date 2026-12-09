import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {paymentMode,isNonProduction,readProviderJson,transactionId,validPaidAt,verifiedCharge,sameCharge,persistVerifiedCharge,validatePaystackSignature} from '../server/payment-integrity.js';

const ref='hotel-00000000-0000-4000-8000-000000000001';
const key='sk_test_fixture';
const tx={id:123,reference:ref,status:'success',domain:'test',amount:150000,currency:'NGN',paid_at:'2030-11-13T09:00:00Z'};
const charge=verifiedCharge(tx,ref,key);
const now=1900000000000;
const raw=Buffer.from('{"event":"charge.success","data":{"reference":"example"}}');
const env={PAYSTACK_SECRET_KEY:key,PAYSTACK_WEBHOOK_SECRET:'whsec_fixture'};
const hmac=(body,secret)=>createHmac('sha512',secret).update(body).digest('hex');
const modern=(at=now,body=raw,secret=env.PAYSTACK_WEBHOOK_SECRET)=>{const t=Math.floor(at/1000);return 't='+t+',v1=whk_fixture:'+hmac(Buffer.concat([Buffer.from(t+'.'),body]),secret)};
const legacy=hmac(raw,key);

test('B05 exact live/test mode and explicit staging classification',()=>{
 assert.equal(paymentMode(key),'test');assert.equal(paymentMode('sk_live_fixture'),'live');
 for(const value of [null,{},'sk_test_','sk_live_bad key','test'])assert.equal(paymentMode(value),null);
 assert.equal(isNonProduction({VERCEL_ENV:'preview'}),true);assert.equal(isNonProduction({VERCEL_ENV:'development'}),true);assert.equal(isNonProduction({VERCEL_ENV:'production'}),false);
});
for(const [name,change] of [['missing mode',{domain:undefined}],['unknown mode',{domain:'unknown'}],['wrong mode',{domain:'live'}],['incorrect reference',{reference:'unrelated'}],['pending',{status:'pending'}],['failed',{status:'failed'}],['reversed',{status:'reversed'}],['missing id',{id:undefined}],['unsafe numeric id',{id:Number.MAX_SAFE_INTEGER+1}],['fractional id',{id:1.5}],['zero id',{id:0}],['oversized id',{id:'18446744073709551616'}],['malformed id',{id:'001'}],['zero amount',{amount:0}],['negative amount',{amount:-1}],['fractional amount',{amount:1.5}],['unsafe amount',{amount:Number.MAX_SAFE_INTEGER+1}],['string amount',{amount:'150000'}],['invalid currency',{currency:'ngn'}]]){
 test('B07 rejects '+name,()=>assert.equal(verifiedCharge({...tx,...change},ref,key),null));
}
test('B07 valid verified transaction produces exact immutable charge fields',()=>assert.deepEqual(charge,{reference:ref,paystack_transaction_id:'123',amount_minor:150000,currency:'NGN',environment:'test',paid_at:tx.paid_at}));
test('B07 JSON decoding preserves full uint64 ID from original number token',async()=>{
 const data=await readProviderJson(new Response('{"data":{"id":18446744073709551615,"amount":100}}'));
 assert.equal(data.data.id,'18446744073709551615');assert.equal(data.data.amount,100);
 assert.equal(transactionId(data.data.id),'18446744073709551615');assert.equal(transactionId('18446744073709551616'),null);
});
test('B07 invalid or absent payment timestamp is not invented',()=>{
 assert.equal(validPaidAt('not-a-date'),null);assert.equal(validPaidAt(undefined),null);assert.equal(validPaidAt(tx.paid_at),tx.paid_at);
 assert.equal(verifiedCharge({...tx,paid_at:undefined},ref,key).paid_at,null);
});
test('B06 valid raw-byte signature, both rotation signatures and legacy compatibility',()=>{
 assert.equal(validatePaystackSignature(raw,{'paystack-signature':modern()},env,now),true);
 assert.equal(validatePaystackSignature(raw,{'paystack-signature':modern()+',v1=whk_old:'+ 'a'.repeat(128)},env,now),true);
 assert.equal(validatePaystackSignature(raw,{'x-paystack-signature':legacy},env,now),true);
});
for(const [name,header,at,body,settings] of [
 ['unsigned',{},now,raw,env],['wrong signing secret',{'paystack-signature':modern(now,raw,'wrong')},now,raw,env],
 ['modified body',{'paystack-signature':modern()},now,Buffer.from(raw.toString()+' '),env],
 ['stale signature',{'paystack-signature':modern(now-301000)},now,raw,env],
 ['future signature',{'paystack-signature':modern(now+301000)},now,raw,env],
 ['duplicate timestamp',{'paystack-signature':modern()+',t='+Math.floor(now/1000)},now,raw,env],
 ['malformed modern cannot downgrade',{'paystack-signature':'invalid','x-paystack-signature':legacy},now,raw,env],
 ['duplicate modern headers',{'paystack-signature':[modern(),modern()]},now,raw,env],
 ['duplicate legacy headers',{'x-paystack-signature':[legacy,legacy]},now,raw,env],
 ['legacy forbidden in strict mode',{'x-paystack-signature':legacy},now,raw,{...env,PAYSTACK_REQUIRE_MODERN_SIGNATURE:'true'}],
 ['strict mode missing signing secret',{'paystack-signature':modern(),'x-paystack-signature':legacy},now,raw,{PAYSTACK_SECRET_KEY:key,PAYSTACK_REQUIRE_MODERN_SIGNATURE:'true'}],
 ['oversized body',{'paystack-signature':modern()},now,Buffer.alloc(128*1024+1),env]]){
 test('B06 rejects '+name,()=>assert.equal(validatePaystackSignature(body,header,settings,at),false));
}
test('B06 accepts both exact timestamp tolerance boundaries',()=>{
 for(const at of [now-300000,now+300000])assert.equal(validatePaystackSignature(raw,{'paystack-signature':modern(at)},env,now),true);
});
for(const [name,changes] of [['reference',{reference:'other'}],['provider ID',{paystack_transaction_id:'124'}],['amount',{amount_minor:1}],['currency',{currency:'USD'}],['mode',{environment:'live'}]]){
 test('B08 rejects conflicting stored '+name,()=>assert.equal(sameCharge({...charge,...changes},charge),false));
}
function storage({rows=[charge],insertStatus=201,readStatus=200}={}){
 const calls=[];const request=async(url,opts)=>{calls.push({url,opts});return opts.method==='POST'?new Response(null,{status:insertStatus}):Response.json(rows,{status:readStatus})};return {calls,request};
}
test('B08 persisted match accepts empty insert response and verifies durable row',async()=>{
 const db=storage();assert.equal(await persistVerifiedCharge('https://isolated.example',{},charge,db.request),true);
 assert.equal(db.calls.length,2);assert.equal(db.calls[0].opts.headers.Prefer,'resolution=ignore-duplicates,return=minimal');assert.match(db.calls[1].url,/paystack_transaction_id/);
});
test('B08 same-reference conflicting charge cannot settle',async()=>{const db=storage({rows:[{...charge,paystack_transaction_id:'124'}]});assert.equal(await persistVerifiedCharge('https://isolated.example',{},charge,db.request),false)});
for(const [name,options,expectedCalls] of [['insert failure',{insertStatus:503},1],['read failure',{readStatus:503},2],['missing row',{rows:[]},2],['ambiguous rows',{rows:[charge,charge]},2]]){
 test('B08 '+name+' throws retriable storage failure',async()=>{const db=storage(options);await assert.rejects(()=>persistVerifiedCharge('https://isolated.example',{},charge,db.request));assert.equal(db.calls.length,expectedCalls)});
}
