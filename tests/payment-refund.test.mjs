import test from 'node:test';
import assert from 'node:assert/strict';
import {executeRefund,readRefundStatus,validRefundRequest,refundExecutionEnabled} from '../server/payment-refund.js';
import {claimTerminalAction,terminalActionId} from '../server/payment-terminal-action.js';

const property='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002';
const reference='hotel-00000000-0000-4000-8000-000000000003';
const env={VERCEL_ENV:'production',HOTEL_REFUND_EXECUTION_ENABLED:'true',PAYSTACK_SECRET_KEY:'sk_live_fixture'};
const staff={role:'owner',userId:owner},base='https://isolated.supabase.co',headers={apikey:'fixture'};
const input={reference,amountMinor:50000,reason:'booking_cancelled',confirm:'REFUND '+reference+' 50000'};
const id=terminalActionId(property,reference);
const tx={id:123,reference,amount:150000,currency:'NGN',domain:'live',status:'success',paid_at:'2030-11-13T09:00:00Z'};
const ledger={reference,paystack_transaction_id:'123',amount_minor:150000,currency:'NGN',environment:'live'};
const local={reference,property_id:property,amount_minor:150000,currency:'NGN',status:'verified'};
function fixture(opts={}){
 const events=new Map(),calls=[],refunds=[];let dispatches=0;
 const request=async(url,config)=>{
  calls.push({url,config});
  const u=new URL(url);
  if(u.hostname==='api.paystack.co'){
   assert.equal(config.headers.Authorization,'Bearer sk_live_fixture');assert.equal(config.headers.apikey,undefined);
   if(u.pathname.startsWith('/transaction/verify/'))return Response.json({status:true,data:opts.transaction??tx});
   if(u.pathname==='/dispute')return Response.json({status:true,data:opts.disputes??[],meta:{total:(opts.disputes??[]).length,page:1,pageCount:1}});
   if(u.pathname==='/refund'){
    if(config.method==='POST'){
     dispatches++;assert.equal(config.redirect,'error');const data=JSON.parse(config.body);
     assert.equal(data.transaction,'123');assert.equal(data.amount,50000);assert.equal(data.currency,'NGN');assert.equal(data.merchant_note,'hotel-os refund '+id);
     const row={id:456,transaction:tx,domain:'live',currency:'NGN',amount:50000,status:'pending',merchant_note:data.merchant_note,...opts.refundChange};
     refunds.push(row);
     if(opts.timeout)throw Error('Connection lost after dispatch');
     return Response.json({status:true,data:row},{status:opts.providerHTTP??200});
    }
    const rows=opts.priorRefunds??refunds;
    return Response.json({status:true,data:rows,meta:{total:rows.length,page:1,pageCount:rows.length?1:0}});
   }
  }
  assert.equal(u.hostname,'isolated.supabase.co');assert.equal(config.headers.apikey,'fixture');
  if(u.pathname.endsWith('/audit_events')){
   if(config.method==='POST'){
    const row=JSON.parse(config.body);
    if(opts.claimFailure&&row.action==='payment.refund.dispatch_claimed')throw Error('Storage unavailable');
    if(opts.outcomeFailure&&row.action==='payment.refund.provider_observed')throw Error('Storage unavailable after dispatch');
    if(events.has(row.id))return Response.json([]);
    events.set(row.id,row);
    if(opts.claimTimeout&&row.action==='payment.refund.dispatch_claimed')throw Error('Lost claim response');
    return Response.json([row]);
   }
   const row=events.get(u.searchParams.get('id').slice(3));return Response.json(row?[row]:[]);
  }
  if(u.pathname.endsWith('/hotel_receipt_redemptions'))return Response.json(opts.redeemed?[{reference,property_id:property}]:[]);
  if(u.pathname.endsWith('/hotel_checkout_sessions'))return Response.json(opts.noOrder?[]:[opts.local??local]);
  if(u.pathname.endsWith('/paystack_verified_charges'))return Response.json(opts.noLedger?[]:[opts.ledger??ledger]);
  throw Error('Unexpected URL '+url);
 };
 const ctx={base,headers,property,env:opts.env??env,request};
 return {ctx,events,calls,run:(data=input,actor=staff)=>executeRefund(ctx,data,actor),status:()=>readRefundStatus(ctx,reference,staff),dispatches:()=>dispatches};
}
test('B10 owner refund persists immutable claim before one provider dispatch',async()=>{
 const f=fixture();const r=await f.run();assert.equal(r.status,202);assert.equal(r.body.state,'provider_recorded');assert.equal(r.body.providerStatus,'pending');assert.equal(r.body.providerRefundId,'456');assert.equal(f.dispatches(),1);
 const i=f.calls.findIndex(c=>c.url.includes('/audit_events?')&&c.config.method==='POST'),j=f.calls.findIndex(c=>c.url==='https://api.paystack.co/refund'&&c.config.method==='POST');assert.ok(i>=0&&i<j);assert.equal(f.events.size,2);
});
test('B10 duplicate request never dispatches a second refund',async()=>{const f=fixture();await f.run();const retry=await f.run();assert.equal(retry.body.state,'review');assert.equal(f.dispatches(),1)});
test('B10 100 competing refund workers dispatch exactly once',async()=>{
 const f=fixture();const r=await Promise.all(Array.from({length:100},()=>f.run()));assert.equal(r.filter(x=>x.body.state==='provider_recorded').length,1);assert.equal(f.dispatches(),1);
});
test('B10 loss after provider dispatch is recoverable by exact merchant note, not POST retry',async()=>{
 const f=fixture({timeout:true});const a=await f.run();assert.equal(a.body.state,'review');assert.equal(f.dispatches(),1);
 const b=await f.status();assert.equal(b.body.state,'provider_recorded');assert.equal(b.body.providerRefundId,'456');await f.run();assert.equal(f.dispatches(),1);
});
test('B10 storage outage after provider acceptance cannot cause duplicate refund',async()=>{
 const f=fixture({outcomeFailure:true});assert.equal((await f.run()).body.state,'review');assert.equal((await f.status()).body.state,'provider_recorded');await f.run();assert.equal(f.dispatches(),1);
});
test('B10 ambiguous claim insert never sends refund',async()=>{
 const f=fixture({claimTimeout:true});await assert.rejects(()=>f.run());assert.equal(f.dispatches(),0);assert.equal((await f.run()).body.state,'review');assert.equal(f.dispatches(),0);
});
test('B10 claim storage failure never dispatches',async()=>{const f=fixture({claimFailure:true});await assert.rejects(()=>f.run());assert.equal(f.dispatches(),0)});
test('B10 historical redemption blocks refund execution',async()=>{const f=fixture({redeemed:true});assert.equal((await f.run()).status,409);assert.equal(f.dispatches(),0)});
test('B10 fulfillment claim blocks refund dispatch',async()=>{
 const f=fixture();await claimTerminalAction(f.ctx,{reference,actor:owner,kind:'fulfillment'});assert.equal((await f.run()).status,409);assert.equal(f.dispatches(),0);
});
test('B09 refund claim blocks fulfillment through the same gate ID',async()=>{
 const f=fixture();await f.run();const result=await claimTerminalAction(f.ctx,{reference,actor:owner,kind:'fulfillment'});assert.equal(result.claimed,false);assert.equal(result.event.action,'payment.refund.dispatch_claimed');
});
test('B09 simultaneous refund and fulfillment claim has exactly one winner',async()=>{
 const f=fixture();const common={reference,actor:owner};
 const results=await Promise.all([claimTerminalAction(f.ctx,{...common,kind:'fulfillment'}),claimTerminalAction(f.ctx,{...common,kind:'refund',amountMinor:50000,reason:input.reason,providerTransactionId:'123'})]);
 assert.equal(results.filter(r=>r.claimed).length,1);assert.equal(f.events.size,1);
});
for(const role of ['accountant','manager','front_desk','restaurant',null])test('B10 '+role+' cannot initiate refund',async()=>{const f=fixture();assert.equal((await f.run(input,{role,userId:owner})).status,403);assert.equal(f.calls.length,0)});
for(const change of [{amountMinor:0},{amountMinor:1.5},{amountMinor:'50000'},{confirm:'yes'},{reason:'not-approved'},{reference:'other'}])test('B10 rejects invalid refund '+Object.keys(change)[0],async()=>{const f=fixture();assert.equal(validRefundRequest({...input,...change}),false);assert.equal((await f.run({...input,...change})).status,422);assert.equal(f.calls.length,0)});
for(const change of [{HOTEL_REFUND_EXECUTION_ENABLED:'false'},{VERCEL_ENV:'preview'},{PAYSTACK_SECRET_KEY:'sk_test_fixture'},{VERCEL_ENV:undefined}])test('B10 disabled or unsafe refund environment '+Object.keys(change)[0],async()=>{const e={...env,...change};const f=fixture({env:e});assert.equal(refundExecutionEnabled(e),false);assert.equal((await f.run()).status,503);assert.equal(f.calls.length,0)});
for(const [name,options] of [['missing ledger',{noLedger:true}],['pending local booking',{local:{...local,status:'initialized'}}],['reversed transaction',{transaction:{...tx,status:'reversed'}}],['conflicting ledger ID',{ledger:{...ledger,paystack_transaction_id:'124'}}],['prior refund',{priorRefunds:[{id:44,transaction:123,domain:'live',currency:'NGN',amount:10000,status:'processed'}]}],['dispute',{disputes:[{id:45,transaction:tx,domain:'live',currency:'NGN',status:'pending'}]}]])test('B10 '+name+' cannot authorize refund',async()=>{const f=fixture(options);assert.equal((await f.run()).status,409);assert.equal(f.dispatches(),0);assert.equal(f.events.size,0)});
test('B10 foreign reference cannot access provider or dispatch',async()=>{const f=fixture({noOrder:true});assert.equal((await f.run()).status,404);assert.equal(f.calls.filter(c=>c.url.includes('api.paystack.co')).length,0)});
test('B10 refund cannot exceed original payment',async()=>{const f=fixture();assert.equal((await f.run({...input,amountMinor:150001,confirm:'REFUND '+reference+' 150001'})).status,409);assert.equal(f.dispatches(),0)});
for(const [name,refundChange] of [['wrong amount',{amount:1}],['wrong mode',{domain:'test'}],['wrong reference',{transaction:{...tx,reference:'foreign'}}],['wrong transaction ID',{transaction:{...tx,id:124}}],['wrong note',{merchant_note:'different'}],['missing refund ID',{id:null}],['unknown status',{status:'paid'}]])test('B10 provider '+name+' remains uncertain and cannot be retried',async()=>{const f=fixture({refundChange});assert.equal((await f.run()).body.state,'review');assert.equal((await f.status()).body.state,'review');await f.run();assert.equal(f.dispatches(),1)});
test('B10 explicit HTTP rejection after claim still requires manual reconciliation',async()=>{const f=fixture({providerHTTP:503});assert.equal((await f.run()).body.state,'review');await f.run();assert.equal(f.dispatches(),1)});
test('B10 status lookup is read-only and not exposed to department staff',async()=>{const f=fixture();assert.equal((await readRefundStatus(f.ctx,reference,{role:'restaurant'})).status,403);assert.equal(f.calls.length,0);assert.equal((await f.status()).body.state,'not_requested');assert.ok(f.calls.every(c=>c.config.method==='GET'))});
