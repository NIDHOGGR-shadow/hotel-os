import test from 'node:test';
import assert from 'node:assert/strict';
import {scanMerchantPage,scanPropertyPage} from '../server/reconciliation-batch.js';
const property='00000000-0000-4000-8000-000000000001',foreign='00000000-0000-4000-8000-000000000009';
const room='hotel-00000000-0000-4000-8000-000000000002',food='food-00000000-0000-4000-8000-000000000003',orphan='hotel-00000000-0000-4000-8000-000000000004';
const base='https://isolated.supabase.co',headers={apikey:'fixture-only'};
const env={PAYSTACK_SECRET_KEY:'sk_live_fixture',HOTEL_RECONCILIATION_ENABLED:'true',HOTEL_MERCHANT_AUDIT_ENABLED:'true'};
const from='2030-11-01T00:00:00Z',to='2030-11-02T00:00:00Z';
const provider=(reference=room,id=123)=>({reference,id,domain:'live',currency:'NGN',amount:150000,status:'success',paid_at:'2030-11-01T09:00:00Z'});
const order=(reference=room,propertyId=property)=>({reference,property_id:propertyId,amount_minor:150000,currency:'NGN',status:'verified',paid_at:'2030-11-01T09:00:00Z'});
const ledger=(reference=room,id=123)=>({reference,paystack_transaction_id:String(id),amount_minor:150000,currency:'NGN',environment:'live'});
function fixture(opts={}){
 const calls=[],transactions=opts.transactions??[provider()],local=opts.local??[order()],charges=opts.charges??[ledger()];
 const request=async(url,options)=>{
  calls.push({url,options});assert.equal(options.method,'GET');assert.equal(options.body,undefined);
  const u=new URL(url);
  if(u.hostname==='api.paystack.co'){
   assert.equal(options.headers.Authorization,'Bearer sk_live_fixture');assert.equal(options.headers.apikey,undefined);
   if(u.pathname==='/transaction'){
    assert.equal(u.searchParams.get('from'),from);assert.equal(u.searchParams.get('to'),to);
    return Response.json(opts.payload??{status:true,data:transactions,meta:{total:transactions.length,page:1,pageCount:transactions.length?1:0,perPage:25}});
   }
   if(u.pathname.startsWith('/transaction/verify/')){
    const ref=u.pathname.split('/').at(-1);
    const tx=transactions.find(x=>x.reference===ref);
    return tx?Response.json({status:true,data:tx}):Response.json({status:false,message:'Transaction reference not found'},{status:400});
   }
   if(['/refund','/dispute'].includes(u.pathname))return Response.json({status:true,data:[],meta:{total:0,page:1,pageCount:0}});
  }
  assert.equal(u.hostname,'isolated.supabase.co');assert.deepEqual(options.headers,headers);
  const ref=u.searchParams.get('reference'),p=u.searchParams.get('property_id');
  if(u.pathname.endsWith('paystack_verified_charges'))return Response.json(charges.filter(r=>'eq.'+r.reference===ref));
  if(u.pathname.endsWith('hotel_checkout_sessions')||u.pathname.endsWith('hotel_food_purchases')){
   let rows=local.filter(r=>r.reference.startsWith(u.pathname.endsWith('hotel_food_purchases')?'food-':'hotel-'));
   if(p)rows=rows.filter(r=>'eq.'+r.property_id===p);
   if(ref?.startsWith('eq.'))rows=rows.filter(r=>'eq.'+r.reference===ref);
   if(ref?.startsWith('gt.'))rows=rows.filter(r=>r.reference>ref.slice(3));
   if(opts.rawLocal)rows=opts.rawLocal;
   return Response.json(rows.sort((a,b)=>a.reference.localeCompare(b.reference)).slice(0,Number(u.searchParams.get('limit'))));
  }
  throw Error('Unexpected URL');
 };
 const ctx={base,headers,property,env:opts.env??env,request};
 return {calls,merchant:(extra={})=>scanMerchantPage({...ctx,from,to,...extra}),property:(extra={})=>scanPropertyPage({...ctx,kind:'room',...extra})};
}
test('B10 property page audits durable room evidence without writes',async()=>{
 const f=fixture();const r=await f.property();assert.equal(r.records[0].state,'verified_current');assert.equal(r.summary.unadjustedSubtotalMinor,150000);assert.equal(r.coverage.nextCursor,null);
});
test('B10 property page includes locally known payments missing at gateway',async()=>{
 const f=fixture({transactions:[]});const r=await f.property();assert.equal(r.records[0].state,'review');assert.equal(r.summary.unadjustedSubtotalMinor,0);
});
test('B10 property cursor resumes without repeating the previous reference',async()=>{
 const second='hotel-00000000-0000-4000-8000-000000000005';const f=fixture({local:[order(),order(second)],transactions:[provider(),provider(second,124)],charges:[ledger(),ledger(second,124)]});
 const first=await f.property({limit:1});assert.equal(first.coverage.nextCursor,room);
 const next=await f.property({limit:1,cursor:first.coverage.nextCursor});assert.equal(next.records[0].reference,second);assert.equal(next.coverage.nextCursor,null);
});
test('B10 food page uses immutable order and current adjustment evidence',async()=>{const f=fixture({local:[order(food)],transactions:[provider(food)],charges:[ledger(food)]});const r=await f.property({kind:'food'});assert.equal(r.records[0].state,'verified_current');assert.equal(r.records[0].kind,'food')});
test('B10 merchant scan discovers unrecorded provider charge without assigning it to a hotel',async()=>{
 const f=fixture({transactions:[provider(),provider(orphan,124)]});const r=await f.merchant();assert.equal(r.records[0].state,'verified_current');assert.equal(r.records[1].state,'unattributed');assert.equal(r.records[1].reference,orphan);assert.equal(r.records[1].property_id,undefined);assert.equal(r.summary.unadjustedSubtotalMinor,150000);
});
test('B10 merchant scan suppresses other-property reference and amount',async()=>{
 const f=fixture({local:[order(room,foreign)]});const r=await f.merchant();assert.deepEqual(r.records,[{state:'other_property'}]);assert.equal(r.summary.unadjustedSubtotalMinor,0);assert.equal(f.calls.length,2);
});
test('B10 shared merchant does not inspect non-hotel purchases',async()=>{
 const f=fixture({transactions:[provider('external-transaction',125)]});const r=await f.merchant();assert.deepEqual(r.records,[{state:'non_hotel'}]);assert.equal(f.calls.length,1);
});
test('B10 no reconciliation count for failed or pending merchant list entries',async()=>{
 const f=fixture({transactions:[{...provider(),status:'failed'}]});const r=await f.merchant();assert.deepEqual(r.records,[{state:'non_success'}]);assert.equal(r.summary.unadjustedSubtotalMinor,0);
});
test('B10 merchant reference amount mismatch stays under review',async()=>{
 const f=fixture({local:[{...order(),amount_minor:1}]});const r=await f.merchant();assert.equal(r.records[0].state,'review');assert.equal(r.summary.unadjustedSubtotalMinor,0);assert.equal(f.calls.length,2);
});
test('B10 merchant attribution rejects ambiguous local references',async()=>{
 const f=fixture({local:[order(),order(room,foreign)]});const r=await f.merchant();assert.equal(r.records[0].state,'unavailable');assert.equal(r.records[0].reference,undefined);
});
test('B10 merchant page exposes nextPage, never claims complete history',async()=>{
 const list=Array.from({length:25},(_,i)=>provider('external-'+i,i+1));const f=fixture({payload:{status:true,data:list,meta:{total:26,page:1,pageCount:2,perPage:25}}});const r=await f.merchant();assert.equal(r.coverage.nextPage,2);assert.equal(r.records.length,25);
});
for(const [name,payload] of [['missing pagination',{status:true,data:[provider()]}],['truncated list',{status:true,data:[],meta:{total:1,page:1,pageCount:1}}],['duplicate provider ID',{status:true,data:[provider(),provider(orphan)],meta:{total:2,page:1,pageCount:1}}],['test transaction',{status:true,data:[{...provider(),domain:'test'}],meta:{total:1,page:1,pageCount:1}}]]){
 test('B10 rejects '+name,async()=>assert.rejects(fixture({payload}).merchant()));
}
for(const change of [{HOTEL_RECONCILIATION_ENABLED:'false'},{HOTEL_MERCHANT_AUDIT_ENABLED:'false'},{VERCEL_ENV:'preview'},{PAYSTACK_SECRET_KEY:'sk_test_fixture'}]){
 test('B10 explicit merchant guard '+Object.keys(change)[0],async()=>{const f=fixture({env:{...env,...change}});await assert.rejects(f.merchant());assert.equal(f.calls.length,0)});
}
for(const extra of [{from:'bad'},{to:from},{to:'2031-01-01T00:00:00Z'},{page:0},{limit:100}]){
 test('B10 invalid merchant window or page '+Object.keys(extra)[0],async()=>{const f=fixture();await assert.rejects(f.merchant(extra));assert.equal(f.calls.length,0)});
}
test('B10 property page rejects foreign row before provider lookup',async()=>{
 const f=fixture({rawLocal:[order(room,foreign)]});await assert.rejects(f.property());assert.equal(f.calls.length,1);
});
test('B10 duplicate property row fails closed',async()=>{const f=fixture({rawLocal:[order(),order()]});await assert.rejects(f.property());assert.equal(f.calls.length,1)});
test('B10 invalid property cursor never accesses storage',async()=>{const f=fixture();await assert.rejects(f.property({cursor:'../x'}));assert.equal(f.calls.length,0)});
