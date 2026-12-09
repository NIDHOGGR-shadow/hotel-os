import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePaymentRefund} from '../server/staff-reconciliation.js';
import {handleReceiptVerification} from '../server/receipt-verification.js';
const property='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',reservation='00000000-0000-4000-8000-000000000003',approvalId='00000000-0000-4000-8000-000000000004',reference='hotel-00000000-0000-4000-8000-000000000005';
const token='fixture-token-abcdefghijklmnopqrstuvwxyz1234567890';
const env={VERCEL_ENV:'production',HOTEL_REFUND_EXECUTION_ENABLED:'true',PAYSTACK_SECRET_KEY:'sk_live_fixture',SUPABASE_URL:'https://isolated.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_fixture-only-not-real',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture-only-not-real',HOTEL_PROPERTY_ID:property};
const input={reference,approvalId,reason:'booking_cancelled',amountMinor:50000,confirm:'REFUND '+reference+' 50000'};
const paidAt='2030-11-13T09:00:00Z';
const session={reference,property_id:property,reservation_id:reservation,status:'verified',currency:'NGN',amount_minor:150000};
const stay={id:reservation,property_id:property,status:'cancelled',currency:'NGN',total_minor:150000};
const approval={id:approvalId,property_id:property,reservation_id:reservation,kind:'cancel',status:'executed',decision:'approve',decided_by:owner,executed_at:paidAt,original_total_minor:150000,refund_estimate_minor:50000,financial_review_required:true,policy_version:1};
const ledger={reference,paystack_transaction_id:'123',amount_minor:150000,currency:'NGN',environment:'live',paid_at:paidAt};
const tx={id:123,reference,amount:150000,currency:'NGN',domain:'live',status:'success',paid_at:paidAt};
function fixture(opts={}){
 const calls=[],events=new Map();let dispatches=0,memberships=0,providerRefund=null;
 const stripeSession={...session,payment_provider:'stripe',provider_session_id:'cs_live_Example123'};
 const stripeEnv={PAYSTACK_SECRET_KEY:undefined,STRIPE_SECRET_KEY:'sk_live_fixture',HOTEL_REAL_PROPERTY_VERIFIED:'true',HOTEL_STRIPE_REFUND_EXECUTION_ENABLED:'true'};
 const intent='pi_Example123',charge='ch_Example123';
 const request=async(url,config)=>{
  const u=new URL(url);calls.push({url,config});
  if(u.pathname==='/auth/v1/user')return Response.json({id:owner});
  if(u.pathname.endsWith('/staff_memberships'))return Response.json(++memberships>1&&opts.revoked?[]:[{role:opts.role??'owner'}]);
  if(u.pathname.endsWith('/hotel_checkout_sessions'))return Response.json([opts.session??(opts.stripe?stripeSession:session)]);
  if(u.pathname.endsWith('/reservations'))return Response.json([opts.stay??stay]);
  if(u.pathname.endsWith('/reservation_change_requests')){
   assert.equal(config.headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);assert.equal(config.headers.Authorization,'Bearer '+token);
   assert.equal(u.searchParams.get('id'),'eq.'+approvalId);assert.equal(u.searchParams.get('property_id'),'eq.'+property);assert.equal(u.searchParams.get('reservation_id'),'eq.'+reservation);
   return Response.json(opts.approvals??[approval]);
  }
  if(u.pathname.endsWith('/hotel_receipt_redemptions'))return Response.json([]);
  if(u.pathname.endsWith('/stripe_verified_charges'))return Response.json([{reference,stripe_checkout_session_id:stripeSession.provider_session_id,stripe_payment_intent_id:intent,amount_minor:150000,currency:'NGN',environment:'live',paid_at:paidAt}]);
  if(u.hostname==='api.stripe.com'){
   if(u.pathname.startsWith('/v1/checkout/sessions/'))return Response.json({id:stripeSession.provider_session_id,object:'checkout.session',mode:'payment',payment_status:'paid',status:'complete',client_reference_id:reference,metadata:{hotel_reference:reference},amount_total:150000,currency:'ngn',livemode:true,created:Date.parse(paidAt)/1000,payment_intent:{id:intent,object:'payment_intent',status:'succeeded',amount:150000,amount_received:150000,currency:'ngn',livemode:true,metadata:{hotel_reference:reference},capture_method:'automatic',latest_charge:{id:charge,object:'charge',payment_intent:intent,status:'succeeded',paid:true,captured:true,amount:150000,amount_captured:150000,currency:'ngn',livemode:true,created:Date.parse(paidAt)/1000,amount_refunded:0,refunded:false,disputed:false}}});
   if(u.pathname==='/v1/refunds'&&config.method==='POST'){
    dispatches++;const form=new URLSearchParams(config.body),claim=form.get('metadata[hotel_refund_claim]');
    assert.equal(config.headers['Idempotency-Key'],'hotel-refund-'+claim);
    assert.equal(form.get('payment_intent'),intent);assert.equal(form.get('amount'),'50000');
    providerRefund={id:'re_Example123',object:'refund',charge,payment_intent:intent,amount:50000,currency:'ngn',status:'pending',metadata:{hotel_refund_claim:claim},...opts.stripeRefundPatch};
    if(opts.lostStripeRefund)throw Error('Synthetic lost provider response');
    return Response.json(providerRefund);
   }
   if(u.pathname==='/v1/refunds')return Response.json({object:'list',has_more:false,data:providerRefund?[providerRefund]:[],...opts.stripeRefunds});
   if(u.pathname==='/v1/disputes')return Response.json({object:'list',has_more:false,data:[],...opts.stripeDisputes});
  }
  if(u.pathname.endsWith('/paystack_verified_charges'))return Response.json([ledger]);
  if(u.pathname.endsWith('/audit_events')){
   if(config.method==='POST'){const row=JSON.parse(config.body);if(events.has(row.id))return Response.json([]);events.set(row.id,row);return Response.json([row]);}
   const row=events.get(u.searchParams.get('id').slice(3));return Response.json(row?[row]:[]);
  }
  if(u.hostname==='api.paystack.co'){
   if(u.pathname.startsWith('/transaction/verify/'))return Response.json({status:true,data:tx});
   if(u.pathname==='/refund'&&config.method==='POST'){
    dispatches++;const body=JSON.parse(config.body);return Response.json({status:true,data:{id:456,transaction:tx,domain:'live',currency:'NGN',amount:body.amount,status:'pending',merchant_note:body.merchant_note}});
   }
   if(['/refund','/dispute'].includes(u.pathname))return Response.json({status:true,data:[],meta:{total:0,page:1,pageCount:0}});
  }
  throw Error('Unexpected URL '+url);
 };
 const run=async(body=input,handler=handlePaymentRefund,method='POST')=>{
  let status,data;const res={setHeader(){},status(code){status=code;return this},json(value){data=value;}};
  await handler({method,headers:{authorization:'Bearer '+token},query:{reference},body},res,{...env,...(opts.stripe?stripeEnv:{}),...opts.env},request);return {status,body:data};
 };
 return {run,calls,events,dispatches:()=>dispatches};
}
test('R22 owner confirmation links executed cancellation to durable exact refund claim',async()=>{
 const f=fixture();const result=await f.run();assert.equal(result.status,202);assert.equal(result.body.state,'provider_recorded');assert.equal(f.dispatches(),1);
 const claim=[...f.events.values()].find(row=>row.action==='payment.refund.dispatch_claimed');assert.equal(claim.details.approvalId,approvalId);assert.equal(claim.details.amountMinor,50000);
 await f.run();assert.equal(f.dispatches(),1);
});
for(const [name,opts,body,code] of [
 ['no approval',{}, {...input,approvalId:undefined},409],
 ['wrong role',{role:'manager'},input,403],['revoked owner',{revoked:true},input,409],
 ['disabled execution',{env:{HOTEL_REFUND_EXECUTION_ENABLED:'false'}},input,503],
 ['not cancelled',{stay:{...stay,status:'confirmed'}},input,409],
 ['unverified session',{session:{...session,status:'initialized'}},input,409],
 ['missing approval',{approvals:[]},input,409],['foreign approval',{approvals:[{...approval,property_id:owner}]},input,409],
 ['different reservation',{approvals:[{...approval,reservation_id:owner}]},input,409],
 ['pending decision',{approvals:[{...approval,status:'pending'}]},input,409],
 ['reschedule',{approvals:[{...approval,kind:'reschedule'}]},input,409],
 ['declined',{approvals:[{...approval,decision:'decline'}]},input,409],
 ['invalid policy amount',{approvals:[{...approval,refund_estimate_minor:1}]},input,409],
 ['other reason',{}, {...input,reason:'customer_request'},409],
 ['duplicate approval rows',{approvals:[approval,approval]},input,409]
])test('R22 refund denied: '+name,async()=>{const f=fixture(opts);assert.equal((await f.run(body)).status,code);assert.equal(f.dispatches(),0);assert.equal(f.events.size,0)});
test('R23 cancelled room receipt is historical and cannot be redeemed by staff',async()=>{
 const f=fixture();const check=await f.run({reference},handleReceiptVerification,'GET');assert.equal(check.status,200);assert.equal(check.body.verified,false);
 const redeem=await f.run({reference},handleReceiptVerification);assert.equal(redeem.status,409);assert.equal(f.events.size,0);
 assert.ok(f.calls.every(x=>!x.url.includes('api.paystack.co')));
});

test('Stripe owner refund uses approved amount, immutable claim and stable provider idempotency without Paystack',async()=>{
 const f=fixture({stripe:true});const result=await f.run();
 assert.equal(result.status,202);assert.equal(result.body.state,'provider_recorded');assert.equal(result.body.providerStatus,'pending');
 assert.equal(result.body.paymentProvider,'stripe');assert.equal(f.dispatches(),1);
 const claim=[...f.events.values()].find(row=>row.action==='payment.refund.dispatch_claimed');
 assert.equal(claim.details.provider,'stripe');assert.equal(claim.details.approvalId,approvalId);assert.equal(claim.details.amountMinor,50000);
 await f.run();assert.equal(f.dispatches(),1);
 const status=await f.run({},handlePaymentRefund,'GET');assert.equal(status.body.providerRefundId,'re_Example123');assert.equal(status.body.providerStatus,'pending');
 assert.ok(f.calls.every(x=>!x.url.includes('api.paystack.co')&&!x.url.includes('paystack_verified_charges')));
});
test('Stripe lost dispatch response is recoverable from provider history without another refund',async()=>{
 const f=fixture({stripe:true,lostStripeRefund:true});assert.equal((await f.run()).body.state,'review');
 const status=await f.run({},handlePaymentRefund,'GET');assert.equal(status.body.state,'provider_recorded');
 await f.run();assert.equal(f.dispatches(),1);
});
for(const [name,options,expected] of [
 ['disabled',{env:{HOTEL_STRIPE_REFUND_EXECUTION_ENABLED:'false'}},503],
 ['incomplete refund history',{stripeRefunds:{has_more:true}},409],
 ['incomplete dispute history',{stripeDisputes:{has_more:true}},409],
 ['owner revoked',{revoked:true},409],
 ['cancel not approved',{approvals:[]},409]
])test('Stripe refund rejects '+name,async()=>{
 const f=fixture({stripe:true,...options});assert.equal((await f.run()).status,expected);assert.equal(f.dispatches(),0);
});
