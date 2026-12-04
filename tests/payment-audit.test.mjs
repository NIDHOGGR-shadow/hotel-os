import test from 'node:test';
import assert from 'node:assert/strict';
import {auditPayment,summarizeAdjustments,validAuditReference} from '../server/payment-audit.js';
import {verifiedCharge} from '../server/payment-integrity.js';

const property='00000000-0000-4000-8000-000000000001';
const reference='hotel-00000000-0000-4000-8000-000000000002';
const foodRef='food-00000000-0000-4000-8000-000000000003';
const env={PAYSTACK_SECRET_KEY:'sk_live_fixture'};
const base='https://isolated.supabase.co',headers={apikey:'fixture-only'};
const tx={id:123,reference,domain:'live',currency:'NGN',status:'success',amount:150000,paid_at:'2030-11-13T09:00:00Z'};
const charge=verifiedCharge(tx,reference,env.PAYSTACK_SECRET_KEY);
const local={reference,property_id:property,amount_minor:150000,currency:'NGN',status:'verified'};
const refund={id:1,transaction:123,domain:'live',currency:'NGN',amount:50000,status:'processed'};
const dispute={id:2,transaction:{id:123,reference,domain:'live',currency:'NGN'},domain:'live',currency:'NGN',status:'pending'};
function fixture(opts={}){
 const calls=[];
 const ref=opts.reference??reference;
 const row=Object.hasOwn(opts,'local')?opts.local:{...local,reference:ref,...(ref.startsWith('food-')?{paid_at:tx.paid_at}:{})};
 const ledger=Object.hasOwn(opts,'ledger')?opts.ledger:{...charge,reference:ref};
 const transaction=opts.tx??{...tx,reference:ref};
 const request=async(url,options)=>{
  calls.push({url,options});assert.equal(options.method,'GET');assert.equal(options.body,undefined);
  const u=new URL(url);
  if(u.hostname==='isolated.supabase.co'){
   assert.deepEqual(options.headers,headers);
   if(u.pathname.endsWith('/hotel_checkout_sessions')||u.pathname.endsWith('/hotel_food_purchases')){
    assert.equal(u.pathname.endsWith('/hotel_food_purchases'),ref.startsWith('food-'));
    assert.equal(u.searchParams.get('reference'),'eq.'+ref);assert.equal(u.searchParams.get('property_id'),'eq.'+property);
    return Response.json(opts.localRows??(row?[row]:[]),{status:opts.localHTTP??200});
   }
   if(u.pathname.endsWith('/paystack_verified_charges')){
    assert.equal(u.searchParams.get('reference'),'eq.'+ref);
    return Response.json(opts.ledgerRows??(ledger?[ledger]:[]),{status:opts.ledgerHTTP??200});
   }
  }
  assert.equal(u.hostname,'api.paystack.co');assert.equal(options.headers.Authorization,'Bearer sk_live_fixture');
  assert.equal(options.headers.apikey,undefined);
  if(u.pathname.startsWith('/transaction/verify/')){
   assert.equal(u.pathname,'/transaction/verify/'+ref);
   return opts.providerRaw?new Response(opts.providerRaw):Response.json(opts.providerBody??{status:true,data:transaction},{status:opts.providerHTTP??200});
  }
  assert.equal(u.searchParams.get('transaction'),String(transaction.id));assert.equal(u.searchParams.get('page'),'1');assert.equal(u.searchParams.get('perPage'),'100');
  const key=u.pathname==='/refund'?'refunds':u.pathname==='/dispute'?'disputes':null;
  if(!key)throw Error('Unexpected request '+url);
  const data=opts[key]??[];
  return opts[key+'Raw']?new Response(opts[key+'Raw']):Response.json(opts[key+'Body']??{status:true,data,meta:{total:data.length,page:1,pageCount:data.length?1:0}},{status:opts[key+'HTTP']??200});
 };
 const run=()=>auditPayment({base,headers,property,reference:ref,env:opts.env??env,request});
 return {run,calls};
}
const expectExcluded=r=>{assert.equal(r.unadjustedPaymentMinor,null);assert.notEqual(r.state,'verified_current')};
test('B10 complete current provider, ledger and local room match contributes unadjusted payment only',async()=>{
 const f=fixture();const r=await f.run();assert.equal(r.state,'verified_current');assert.equal(r.ledgerState,'matched');assert.equal(r.unadjustedPaymentMinor,150000);assert.equal(r.remainingAfterRefundsMinor,150000);assert.equal(r.adjustmentsComplete,true);assert.equal(f.calls.length,5);
});
test('B10 food uses its property-scoped immutable order instead of room session',async()=>{const r=await fixture({reference:foodRef}).run();assert.equal(r.kind,'food');assert.equal(r.localState,'paid');assert.equal(r.state,'verified_current')});
test('B10 unknown reference does not query shared ledger or gateway',async()=>{const f=fixture({local:null});assert.equal(await f.run(),null);assert.equal(f.calls.length,1)});
test('B10 foreign property is rejected before gateway or ledger reads',async()=>{const f=fixture({local:{...local,property_id:'other'}});await assert.rejects(f.run);assert.equal(f.calls.length,1)});
for(const reference of ['../x','food-abc','hoteldemo-00000000-0000-4000-8000-000000000001','hotel-00000000-0000-4000-8000-0000000000zz',null])test('B10 invalid reference '+reference,()=>assert.equal(validAuditReference(reference),false));
for(const [name,opts,issue] of [['no ledger',{ledger:null},'unrecorded_provider_payment'],['unsettled room',{local:{...local,status:'initialized'}},'local_settlement_pending'],['expired room',{local:{...local,status:'expired'}},'local_settlement_pending'],['wrong ledger id',{ledger:{...charge,paystack_transaction_id:'124'}},'ledger_provider_identity_conflict'],['wrong ledger amount',{ledger:{...charge,amount_minor:1}},'ledger_conflict'],['wrong provider amount',{tx:{...tx,amount:1}},'provider_amount_or_identity_mismatch'],['wrong provider currency',{tx:{...tx,currency:'USD'}},'provider_amount_or_identity_mismatch']]){
 test('B10 '+name+' requires review',async()=>{const r=await fixture(opts).run();expectExcluded(r);assert.equal(r.state,'review');assert.ok(r.issues.includes(issue));});
}
test('B10 test ledger cannot count as a live payment',async()=>{const f=fixture({ledger:{...charge,environment:'test'}});const r=await f.run();expectExcluded(r);assert.equal(r.state,'sandbox_only');assert.equal(f.calls.length,2)});
for(const [name,e] of [['preview',{...env,VERCEL_ENV:'preview'}],['development',{...env,VERCEL_ENV:'development'}],['test key',{PAYSTACK_SECRET_KEY:'sk_test_fixture'}],['missing key',{}]])test('B10 '+name+' does not call Paystack',async()=>{const f=fixture({env:e});expectExcluded(await f.run());assert.equal(f.calls.length,2)});
for(const status of ['pending','ongoing','processing','queued','failed','abandoned','timeout']){
 test('B10 '+status+' conflicts with historical success',async()=>{const r=await fixture({tx:{...tx,status}}).run();expectExcluded(r);assert.ok(r.issues.includes('local_provider_state_conflict'))});
}
test('B10 unallocated provider reference cannot be treated as received money',async()=>{const r=await fixture({local:{...local,status:'pending'},ledger:null,providerHTTP:404}).run();expectExcluded(r);assert.equal(r.state,'pending')});
test('B10 previously recorded charge missing at provider requires review',async()=>{const r=await fixture({providerHTTP:404}).run();expectExcluded(r);assert.ok(r.issues.includes('missing_provider_payment'))});
for(const [name,opts] of [['wrong mode',{tx:{...tx,domain:'test'}}],['wrong reference',{tx:{...tx,reference:'other'}}],['unknown provider state',{tx:{...tx,status:'paid'}}],['gateway outage',{providerHTTP:503}],['malformed JSON',{providerRaw:'{bad'}]])test('B10 '+name+' cannot produce current totals',async()=>{const r=await fixture(opts).run();expectExcluded(r);assert.equal(r.state,'unavailable')});
test('B10 processed partial refund excludes original amount and shows remaining amount before fees',async()=>{const r=await fixture({refunds:[refund]}).run();expectExcluded(r);assert.equal(r.state,'refunded');assert.equal(r.refunds.processedMinor,50000);assert.equal(r.remainingAfterRefundsMinor,100000)});
test('B10 fully refunded payment has no remaining amount',async()=>{const r=await fixture({refunds:[{...refund,amount:150000}]}).run();expectExcluded(r);assert.equal(r.remainingAfterRefundsMinor,0)});
for(const status of ['pending','processing','needs-attention'])test('B10 refund '+status+' suspends financial certainty',async()=>{const r=await fixture({refunds:[{...refund,status}]}).run();expectExcluded(r);assert.equal(r.state,'refund_pending');assert.equal(r.refunds.pendingMinor,50000);assert.equal(r.remainingAfterRefundsMinor,null)});
test('B10 failed refund does not reduce the currently successful payment',async()=>{const r=await fixture({refunds:[{...refund,status:'failed'}]}).run();assert.equal(r.state,'verified_current');assert.equal(r.refunds.failedCount,1);assert.equal(r.refunds.processedMinor,0)});
for(const status of ['reversed','reversal_pending','Reversal Pending'])test('B10 gateway '+status+' cannot authorize unadjusted receipts',async()=>{const r=await fixture({tx:{...tx,status}}).run();expectExcluded(r);assert.equal(r.state,status==='reversed'?'reversed':'refund_pending')});
for(const status of ['pending','awaiting-merchant-feedback','awaiting-bank-feedback','resolved','archived'])test('B10 dispute '+status+' requires review without double-counting adjustments',async()=>{const r=await fixture({disputes:[{...dispute,status}],refunds:[refund]}).run();expectExcluded(r);assert.equal(r.state,'disputed');assert.equal(r.remainingAfterRefundsMinor,null)});
test('B10 documented archived dispute with null top-level currency uses matching transaction currency',async()=>{const r=await fixture({disputes:[{...dispute,status:'archived',currency:null}]}).run();expectExcluded(r);assert.equal(r.disputes.count,1)});
for(const [name,opts] of [['refund outage',{refundsHTTP:503}],['dispute outage',{disputesHTTP:429}],['missing pagination',{refundsBody:{status:true,data:[]}}],['truncated list',{refundsBody:{status:true,data:[refund],meta:{total:101,page:1,pageCount:2}}}],['duplicate refund',{refunds:[refund,refund]}],['over-refund',{refunds:[{...refund,amount:100000},{...refund,id:2,amount:100000}]}],['foreign refund',{refunds:[{...refund,transaction:124}]}],['unknown refund status',{refunds:[{...refund,status:'unknown'}]}],['wrong dispute reference',{disputes:[{...dispute,transaction_reference:'other'}]}],['foreign dispute domain',{disputes:[{...dispute,domain:'test'}]}]])test('B10 '+name+' cannot yield complete adjustment evidence',async()=>{const r=await fixture(opts).run();expectExcluded(r);assert.equal(r.adjustmentsComplete,false);assert.ok(r.issues.includes('adjustment_history_unavailable'))});
for(const [name,opts] of [['duplicate local row',{localRows:[local,local]}],['duplicate ledger',{ledgerRows:[charge,charge]}],['local outage',{localHTTP:503}],['ledger outage',{ledgerHTTP:503}]])test('B10 '+name+' rejects audit',async()=>assert.rejects(fixture(opts).run));
test('B10 refund aggregation validates exact provider transaction identity',()=>assert.throws(()=>summarizeAdjustments([{...refund,transaction:124}],[],charge)));
test('B10 64-bit provider transaction and refund association stay lossless',async()=>{
 const id='18446744073709551615';const large={...tx,id};const providerRaw=JSON.stringify({status:true,data:large}).replace('"'+id+'"',id);
 const refundsRaw=JSON.stringify({status:true,data:[{...refund,transaction:id}],meta:{total:1,page:1,pageCount:1}}).replace('"'+id+'"',id);
 const r=await fixture({tx:large,providerRaw,refundsRaw,ledger:{...charge,paystack_transaction_id:id}}).run();assert.equal(r.state,'refunded');assert.equal(r.refunds.processedMinor,50000);
});
