import test from 'node:test';
import assert from 'node:assert/strict';
import {checkoutReference} from '../server/checkout-attempt.js';
import {folioPaymentReference,folioStripeForm,handleFolioPayment,handleFolioStripeEvent,handleFolioStripeAdjustmentEvent,handleStaffFolioPayment} from '../server/folio-payments.js';

const property='00000000-0000-4000-8000-000000000001',folio='00000000-0000-4000-8000-000000000002';
const bookingId='00000000-0000-4000-8000-000000000003',attemptId='00000000-0000-4000-8000-000000000004';
const booking=checkoutReference(property,bookingId),reference=folioPaymentReference(property,booking,attemptId);
const now=Date.parse('2030-01-01T12:00:00Z'),expires=new Date(now+55*60000).toISOString(),sessionId='cs_live_Folio123';
const env={VERCEL_ENV:'production',HOTEL_PROPERTY_ID:property,HOTEL_PUBLIC_BASE_URL:'https://hotel.example.invalid',HOTEL_REAL_PROPERTY_VERIFIED:'true',
 HOTEL_STRIPE_CHECKOUT_ENABLED:'true',HOTEL_PAYMENTS_ENABLED:'true',HOTEL_STRIPE_FOLIO_ENABLED:'true',HOTEL_FOLIO_SERVICE_CHARGES_ENABLED:'true',
 STRIPE_SECRET_KEY:'sk_live_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',SUPABASE_URL:'https://isolated.supabase.co',
 SUPABASE_SECRET_KEY:'sb_secret_fixture-only-not-real',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture-only-not-real'};
const pending={property_id:property,folio_id:folio,reference,amount_minor:15000,currency:'NGN',environment:'live',status:'pending',stripe_session_id:null,expires_at:expires};
const initialized={...pending,status:'initialized',stripe_session_id:sessionId};
const metadata={hotel_reference:reference,hotel_payment_kind:'folio',hotel_property_id:property};
const opened={id:sessionId,object:'checkout.session',mode:'payment',status:'open',payment_status:'unpaid',client_reference_id:reference,metadata,
 amount_total:15000,currency:'ngn',livemode:true,expires_at:Date.parse(expires)/1000,url:'https://checkout.stripe.com/c/pay/'+sessionId};
const paid={...opened,status:'complete',payment_status:'paid',created:now/1000,payment_intent:{id:'pi_Folio123',object:'payment_intent',status:'succeeded',
 amount:15000,amount_received:15000,currency:'ngn',livemode:true,metadata,capture_method:'automatic',latest_charge:{id:'ch_Folio123',object:'charge',
 payment_intent:'pi_Folio123',status:'succeeded',paid:true,captured:true,amount:15000,amount_captured:15000,currency:'ngn',livemode:true,
 created:now/1000+60,amount_refunded:0,refunded:false,disputed:false}}};
function res(){let status,body;return {setHeader(){},status(v){status=v;return this},json(v){body=v;return this},result(){return {status,body}}}}
function requestFor(opts={}){
 const calls=[];let state=opts.state??pending,dispatches=0;
 async function request(url,config={}){
  const u=new URL(url);calls.push({u,config});const p=u.pathname.split('/').at(-1);
  if(p==='hotel_consume_public_room_rate_limit')return opts.quota??Response.json(true);
  if(p==='hotel_quote_folio_payment')return Response.json({currency:'NGN',amountMinor:15000,reviewRequired:false,activeReference:null,activeStatus:null});
  if(p==='hotel_open_folio_payment'){const body=JSON.parse(config.body);assert.equal(body.p_booking,booking);assert.equal(body.p_reference,reference);return Response.json(opts.openResult??state)}
  if(p==='hotel_get_folio_payment'){assert.equal(JSON.parse(config.body).p_booking,booking);return Response.json(opts.notFound?null:state)}
  if(p==='hotel_bind_folio_stripe_session'){assert.equal(JSON.parse(config.body).p_session,sessionId);state=initialized;return Response.json(state)}
  if(p==='hotel_folio_payment_attempts'){assert.equal(u.searchParams.get('property_id'),'eq.'+property);return Response.json([state])}
  if(p==='hotel_sync_folio_adjustments'){const b=JSON.parse(config.body);return Response.json({state:b.p_refunds.length||b.p_disputes.length?'review':'unchanged',refundedMinor:b.p_refunded_minor,newRecords:0})}
  if(p==='hotel_settle_folio_stripe'){const b=JSON.parse(config.body);assert.equal(b.p_intent,'pi_Folio123');assert.equal(b.p_charge,'ch_Folio123');assert.equal(b.p_amount,15000);return Response.json(b.p_unadjusted?'verified':'manual_review')}
  if(u.hostname==='api.stripe.com'){
   if(u.pathname==='/v1/checkout/sessions'&&config.method==='POST'){
    dispatches++;assert.equal(config.headers['Idempotency-Key'],'hotel-folio-'+reference);
    assert.equal(config.body.get('line_items[0][price_data][unit_amount]'),'15000');
    assert.equal(config.body.get('metadata[hotel_property_id]'),property);return Response.json(opts.session??opened);
   }
   if(u.pathname.startsWith('/v1/checkout/sessions/'))return Response.json(opts.session??paid);
   if(p==='refunds'||p==='disputes')return Response.json({object:'list',has_more:!!opts.incomplete,data:[]});
  }
  if(u.pathname==='/auth/v1/user')return Response.json({id:bookingId});
  if(p==='staff_memberships')return Response.json([{role:opts.role??'owner'}]);
  if(p==='hotel_post_approved_service_charge'){
   assert.equal(config.headers.Authorization,'Bearer fixture-token-abcdefghijklmnopqrstuvwxyz1234567890');
   assert.equal(config.headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
   assert.equal(JSON.parse(config.body).p_amount,15000);return Response.json(attemptId);
  }
  throw Error('Unexpected URL '+url);
 }
 return {request,calls,dispatches:()=>dispatches};
}
const start={action:'start',checkoutAttemptId:bookingId,paymentAttemptId:attemptId,amountMinor:15000};
const status={action:'status',checkoutAttemptId:bookingId,reference};
async function guest(f,body,config=env,headers={}){const r=res();await handleFolioPayment({method:'POST',headers:{'content-type':'application/json',...headers},body},r,config,f.request,now);return r.result()}
test('Folio quote/start is property and booking scoped, durable and amount-consented',async()=>{
 const f=requestFor();const q=await guest(f,{action:'quote',checkoutAttemptId:bookingId});assert.equal(q.body.amountMinor,15000);
 const out=await guest(f,start);assert.equal(out.status,200);assert.equal(out.body.authorizationUrl,opened.url);assert.equal(f.dispatches(),1);
 assert.ok(f.calls.every(x=>x.u.hostname!=='api.paystack.co'));
});
test('Folio form keeps the original stay credential out of redirect and provider metadata',()=>{
 const form=folioStripeForm(pending,env.HOTEL_PUBLIC_BASE_URL+'/payment-callback.html');
 const url=new URL(form.get('success_url'));assert.equal(url.pathname,'/stay.html');assert.equal(url.searchParams.get('folio_payment'),reference);
 assert.ok(!form.toString().includes(bookingId)&&!form.toString().includes(booking));
});
test('Folio start rejects changed quotes, disabled flags, injected fields and cross-site requests',async()=>{
 const f=requestFor({openResult:{state:'quote_changed'}});assert.equal((await guest(f,start)).status,409);assert.equal(f.dispatches(),0);
 const blocked=requestFor();assert.equal((await guest(blocked,start,{...env,HOTEL_STRIPE_FOLIO_ENABLED:'false'})).status,503);
 assert.equal((await guest(blocked,{...start,currency:'USD'})).status,422);
 assert.equal((await guest(blocked,start,env,{'sec-fetch-site':'cross-site'})).status,403);assert.equal(blocked.calls.length,0);
});
test('Folio status requires original stay credential and independently verified complete capture',async()=>{
 const f=requestFor({state:initialized});const out=await guest(f,status);assert.equal(out.status,200);assert.equal(out.body.status,'verified');
 const incomplete=requestFor({state:initialized,incomplete:true});assert.equal((await guest(incomplete,status)).body.status,'manual_review');
 const foreign=requestFor({notFound:true});assert.equal((await guest(foreign,status)).status,404);assert.equal(foreign.calls.length,1);
});
test('Folio paid signed event recovers a lost provider session binding',async()=>{
 const f=requestFor();
 const result=await handleFolioStripeEvent({db:{url:env.SUPABASE_URL,key:env.SUPABASE_SECRET_KEY,modern:true},property,mode:'live',candidate:paid,eventType:'checkout.session.completed',env,request:f.request});
 assert.equal(result.folioPaymentStatus,'verified');assert.ok(f.calls.some(c=>c.u.pathname.endsWith('/hotel_bind_folio_stripe_session')));
});
test('Staff service charging forwards the actual authenticated token; other roles cannot post',async()=>{
 const body={reservationId:bookingId,serviceOrderId:attemptId,category:'spa',amountMinor:15000,approvalNote:'Guest approved actual order'};
 for(const [role,expected] of [['owner',200],['restaurant',403]]){
  const f=requestFor({role}),r=res();await handleStaffFolioPayment({method:'POST',headers:{authorization:'Bearer fixture-token-abcdefghijklmnopqrstuvwxyz1234567890'},body},r,env,f.request);
  assert.equal(r.result().status,expected);
  if(role==='restaurant')assert.ok(!f.calls.some(c=>c.u.pathname.endsWith('/hotel_post_approved_service_charge')));
 }
});

const refundEnv={...env,HOTEL_REFUND_EXECUTION_ENABLED:'true',HOTEL_STRIPE_REFUND_EXECUTION_ENABLED:'true',HOTEL_FOLIO_REFUND_EXECUTION_ENABLED:'true'};
const refundId='re_Folio123',refundAmount=5000;
const refundInput={action:'refund',reference,refundRequestId:attemptId,amountMinor:refundAmount,reason:'Approved guest service refund',confirm:'REFUND '+reference+' '+refundAmount};
const refundClaim={id:attemptId,reference,property_id:property,folio_id:folio,owner_id:bookingId,amount_minor:refundAmount,currency:'NGN',reason:refundInput.reason};
const refundRow={id:refundId,object:'refund',payment_intent:'pi_Folio123',charge:'ch_Folio123',amount:refundAmount,currency:'ngn',status:'succeeded',metadata:{hotel_folio_refund_claim:attemptId}};
function refundFixture(options={}){
 let claim=options.existing?refundClaim:null,providerRefunds=options.existing?[refundRow]:[],posts=0,claims=0,authReads=0,syncs=0;
 const capture={reference,stripe_session_id:sessionId,stripe_intent_id:'pi_Folio123',stripe_charge_id:'ch_Folio123',amount_minor:15000,currency:'NGN',environment:'live',captured_at:new Date((now/1000+60)*1000).toISOString()};
 const request=async(url,config={})=>{
  const u=new URL(url),p=u.pathname.split('/').at(-1);
  if(u.pathname==='/auth/v1/user')return Response.json({id:bookingId});
  if(p==='staff_memberships'){authReads++;return Response.json([{role:options.role??(options.revoke&&authReads>1?'manager':'owner')}]);}
  if(p==='hotel_folio_payment_attempts')return Response.json(u.searchParams.get('property_id')==='eq.'+property?[{...initialized,status:'verified'}]:[]);
  if(p==='hotel_folio_refund_claims')return Response.json(claim?[claim]:[]);
  if(p==='hotel_folio_stripe_captures')return Response.json([capture]);
  if(p==='hotel_claim_folio_refund'){
   claims++;const b=JSON.parse(config.body);assert.equal(b.p_owner,bookingId);assert.equal(b.p_amount,refundAmount);
   if(options.claimConflict)return Response.json({state:'conflict'});
   claim=refundClaim;return Response.json({state:'claimed',claimId:attemptId});
  }
  if(p==='hotel_sync_folio_adjustments'){
   syncs++;const b=JSON.parse(config.body);assert.equal(b.p_refunded_minor,providerRefunds.length?refundAmount:0);
   assert.ok(b.p_refunds.every(x=>Object.keys(x).sort().join(',')==='amountMinor,id,status'));
   return Response.json({state:providerRefunds.length?'review':'unchanged',refundedMinor:b.p_refunded_minor,newRecords:providerRefunds.length});
  }
  if(u.hostname==='api.stripe.com'){
   if(u.pathname.startsWith('/v1/checkout/sessions/')){
    const ch={...paid.payment_intent.latest_charge,amount_refunded:providerRefunds.length?refundAmount:0};
    return Response.json({...paid,payment_intent:{...paid.payment_intent,latest_charge:ch}});
   }
   if(p==='refunds'&&config.method==='POST'){
    posts++;assert.ok(claim);assert.equal(config.headers['Idempotency-Key'],'hotel-folio-refund-'+attemptId);
    assert.equal(config.body.get('amount'),String(refundAmount));assert.equal(config.body.get('payment_intent'),'pi_Folio123');
    if(options.loseResponse){if(options.succeededBeforeLoss)providerRefunds=[refundRow];throw Error('lost provider response');}
    providerRefunds=[refundRow];return Response.json(refundRow);
   }
   if(p==='refunds')return Response.json({object:'list',has_more:!!options.incomplete,data:providerRefunds});
   if(p==='disputes')return Response.json({object:'list',has_more:false,data:[]});
  }
  throw Error('Unexpected URL '+url);
 };
 return {request,counts:()=>({posts,claims,syncs})};
}
async function staffRefund(f,body,configuration=refundEnv){
 const r=res();await handleStaffFolioPayment({method:'POST',headers:{authorization:'Bearer fixture-token-abcdefghijklmnopqrstuvwxyz1234567890'},body},r,configuration,f.request);
 return r.result();
}
test('Folio owner refund is claimed before a single provider dispatch and posts independently verified adjustments',async()=>{
 const f=refundFixture();
 const out=await staffRefund(f,refundInput);assert.equal(out.status,202);assert.equal(out.body.providerStatus,'succeeded');assert.equal(out.body.accounting.refundedMinor,5000);
 const again=await staffRefund(f,refundInput);assert.equal(again.status,200);assert.equal(again.body.providerStatus,'succeeded');
 assert.equal(f.counts().posts,1);assert.equal(f.counts().claims,1);
});
test('Folio refund authorization fails closed for disabled flags, revoked owner, incomplete evidence and conflicting claim',async()=>{
 for(const [opts,configuration,expected] of [[{role:'manager'},refundEnv,403],[{revoke:true},refundEnv,403],[{incomplete:true},refundEnv,409],[{claimConflict:true},refundEnv,409],[{}, {...refundEnv,HOTEL_FOLIO_REFUND_EXECUTION_ENABLED:'false'},503]]){
  const f=refundFixture(opts),out=await staffRefund(f,refundInput,configuration);assert.equal(out.status,expected);assert.equal(f.counts().posts,0);
 }
});
test('Ambiguous folio refund response remains review and retries never send a second refund',async()=>{
 const f=refundFixture({loseResponse:true});
 const out=await staffRefund(f,refundInput);assert.equal(out.status,202);assert.equal(out.body.state,'review');
 const again=await staffRefund(f,refundInput);assert.equal(again.status,200);assert.equal(again.body.state,'review');assert.equal(f.counts().posts,1);
});
test('Existing folio refund recovery works when new refund dispatch is disabled',async()=>{
 const f=refundFixture({existing:true});
 const out=await staffRefund(f,{action:'refund-status',reference},{...refundEnv,HOTEL_FOLIO_REFUND_EXECUTION_ENABLED:'false'});
 assert.equal(out.status,200);assert.equal(out.body.providerStatus,'succeeded');assert.equal(f.counts().posts,0);assert.equal(f.counts().claims,0);
});

test('Lost response after completed provider refund is recovered by read-only status',async()=>{
 const f=refundFixture({loseResponse:true,succeededBeforeLoss:true});
 const first=await staffRefund(f,refundInput);assert.equal(first.status,202);assert.equal(first.body.state,'review');
 const recovered=await staffRefund(f,{action:'refund-status',reference});
 assert.equal(recovered.status,200);assert.equal(recovered.body.providerStatus,'succeeded');
 assert.equal(recovered.body.accounting.refundedMinor,5000);assert.equal(f.counts().posts,1);
});
test('Folio adjustment event independently reconciles matching property and never dispatches a refund',async()=>{
 const f=refundFixture({existing:true}),db={url:env.SUPABASE_URL,key:env.SUPABASE_SECRET_KEY,modern:true};
 const args={db,property,mode:'live',candidate:{object:'refund',payment_intent:'pi_Folio123'},eventType:'refund.updated',env:refundEnv,request:f.request};
 const foreign=await handleFolioStripeAdjustmentEvent({...args,property:'00000000-0000-4000-8000-000000000099'});
 assert.equal(foreign.processed,false);assert.equal(f.counts().syncs,0);
 const local=await handleFolioStripeAdjustmentEvent(args);
 assert.equal(local.processed,true);assert.equal(local.folioAdjustmentStatus,'review');assert.equal(f.counts().posts,0);assert.equal(f.counts().syncs,1);
});

test('Folio checkout denies quota before allocation or provider traffic, preserving read-only recovery',async()=>{const f=requestFor({quota:Response.json({message:'Public request rate exceeded',code:'P0001',details:'45'},{status:400})});assert.equal((await guest(f,start)).status,429);assert.equal(f.calls.length,1);assert.equal(f.dispatches(),0);assert.equal((await guest(f,{action:'quote',checkoutAttemptId:bookingId})).status,200);const recovery=requestFor({state:initialized,quota:Response.json({}, {status:503})});assert.equal((await guest(recovery,status)).body.status,'verified');assert.ok(recovery.calls.every(x=>!x.u.pathname.endsWith('/hotel_consume_public_room_rate_limit')))});
