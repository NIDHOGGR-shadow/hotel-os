import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {handleStripeCheckout} from '../server/stripe-checkout.js';
import {handleStripeWebhook} from '../server/stripe-webhook.js';
import {handleStripePaymentStatus} from '../server/stripe-payment-status.js';
import {handleStripeRoomRecovery} from '../server/stripe-room-recovery.js';
import {checkoutReference} from '../server/checkout-attempt.js';
import {stripeCheckoutForm,validStripeCheckoutResponse,validStripeSession,validateStripeSignature,stripeChargeEvidence} from '../server/stripe-payments.js';

const property='00000000-0000-4000-8000-000000000001';
const room='00000000-0000-4000-8000-000000000002';
const attemptId='30000000-0000-4000-8000-000000000003';
const reference=checkoutReference(property,attemptId);
const sessionId='cs_test_Abc123';
const paymentIntent='pi_Abc123';
const now=Date.parse('2030-11-12T12:00:00Z');
const env={SUPABASE_URL:'https://demo.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_abcdefgh0123456789abcdefgh',
 HOTEL_PROPERTY_ID:property,HOTEL_PAYMENTS_ENABLED:'true',HOTEL_STRIPE_CHECKOUT_ENABLED:'true',
 STRIPE_SECRET_KEY:'sk_test_samplevalidkey',STRIPE_WEBHOOK_SECRET:'whsec_samplevalidkey',
 HOTEL_PUBLIC_BASE_URL:'https://staging.example',VERCEL_ENV:'preview'};
function response(){let status=200,body;return{setHeader(){},status(n){status=n;return this;},json(v){body=v;return this;},get(){return{status,body}}};}
function stripeSession(overrides={}){return {id:sessionId,object:'checkout.session',mode:'payment',payment_status:'paid',status:'complete',
 client_reference_id:reference,metadata:{hotel_reference:reference},amount_total:200000,currency:'ngn',livemode:false,
 payment_intent:{id:paymentIntent,object:'payment_intent',status:'succeeded',amount:200000,amount_received:200000,currency:'ngn',livemode:false,metadata:{hotel_reference:reference},capture_method:'automatic',latest_charge:{id:'ch_Abc123',object:'charge',payment_intent:paymentIntent,status:'succeeded',paid:true,captured:true,amount:200000,amount_captured:200000,currency:'ngn',livemode:false,amount_refunded:0,refunded:false,disputed:false,created:Date.parse('2030-11-12T11:05:00Z')/1000}},created:Date.parse('2030-11-12T11:00:00Z')/1000,...overrides};}
function signed(raw,secret=env.STRIPE_WEBHOOK_SECRET,at=now){const ts=Math.floor(at/1000);return't='+ts+',v1='+createHmac('sha256',secret).update(String(ts)+'.').update(raw).digest('hex');}

test('Stripe signature checks exact raw payload and a bounded timestamp',()=>{
 const raw=Buffer.from('{"type":"checkout.session.completed"}');
 assert.equal(validateStripeSignature(raw,signed(raw),env.STRIPE_WEBHOOK_SECRET,now),true);
 assert.equal(validateStripeSignature(Buffer.from(raw.toString()+' '),signed(raw),env.STRIPE_WEBHOOK_SECRET,now),false);
 assert.equal(validateStripeSignature(raw,signed(raw,env.STRIPE_WEBHOOK_SECRET,now-301000),env.STRIPE_WEBHOOK_SECRET,now),false);
 assert.equal(validateStripeSignature(raw,signed(raw),undefined,now),false);
});

test('Stripe checkout form fixes NGN amount, card method and trusted callback',()=>{
 const form=stripeCheckoutForm({reference,amountMinor:200000,email:'guest@example.invalid',callback:'https://staging.example/payment-callback.html',expiresAt:Math.floor(now/1000)+3000});
 assert.equal(form.get('line_items[0][price_data][currency]'),'ngn');
 assert.equal(form.get('line_items[0][price_data][unit_amount]'),'200000');
 assert.equal(form.get('payment_method_types[0]'),'card');
 const success=new URL(form.get('success_url'));
 assert.equal(success.origin,'https://staging.example');assert.equal(success.searchParams.get('provider'),'stripe');assert.equal(success.searchParams.get('reference'),reference);
 assert.equal(validStripeSession(stripeSession(),{reference,amountMinor:200000,currency:'NGN',environment:'test'}),true);
 assert.equal(validStripeSession(stripeSession({amount_total:1}),{reference,amountMinor:200000,currency:'NGN',environment:'test'}),false);
 assert.equal(validStripeSession(stripeSession({client_reference_id:'../../foreign',metadata:{hotel_reference:'../../foreign'}}),{reference,amountMinor:200000,currency:'NGN',environment:'test'}),false);
 const hosted={object:'checkout.session',id:sessionId,url:'https://checkout.stripe.com/c/pay/cs_test_Abc123#secure-token',client_reference_id:reference,metadata:{hotel_reference:reference},currency:'ngn',livemode:false};
 assert.equal(validStripeCheckoutResponse(hosted,reference,'test'),true);
 assert.equal(validStripeCheckoutResponse({...hosted,url:'https://attacker.example/c/pay/cs_test_Abc123'},reference,'test'),false);
});

test('Stripe checkout stays unavailable by default and refuses live key outside production',async()=>{
 for(const config of [{...env,HOTEL_STRIPE_CHECKOUT_ENABLED:'false'}, {...env,STRIPE_SECRET_KEY:'sk_live_fixture'}, {...env,HOTEL_PUBLIC_BASE_URL:undefined}, {...env,STRIPE_WEBHOOK_SECRET:undefined}]){
  const res=response(),calls=[];await handleStripeCheckout({method:'POST',body:{}},res,config,async()=>{calls.push(1);throw Error('Unexpected request');});
  assert.equal(res.get().status,503);assert.equal(calls.length,0);
 }
});

test('Stripe room checkout creates one idempotent hosted session and persists its identity',async()=>{
 const res=response(),calls=[];
 const body={checkIn:'2030-11-13',checkOut:'2030-11-15',guests:2,roomTypeId:room,guestName:'Synthetic Guest',guestEmail:'guest@example.invalid',guestPhone:'',checkoutAttemptId:attemptId,quotedRateMinor:100000};
 const request=async(url,options={})=>{
  const u=new URL(url);calls.push({url:String(url),options});
  if(u.pathname.endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);
  if(u.pathname.endsWith('/hotel_checkout_sessions')&&options.method==='GET')return Response.json([]);
  if(u.pathname.endsWith('/hotel_create_quoted_checkout'))return Response.json([{reference,amount_minor:200000,currency:'NGN'}]);
  if(u.pathname.endsWith('/hotel_checkout_sessions')&&options.method==='PATCH'&&JSON.parse(options.body).payment_provider==='stripe')return Response.json([{reference,payment_provider:'stripe'}]);
  if(u.origin==='https://api.stripe.com'&&u.pathname==='/v1/checkout/sessions'){
   assert.match(options.headers['Idempotency-Key'],/^hotel-room-hotel-/);
   return Response.json({id:sessionId,object:'checkout.session',url:'https://checkout.stripe.com/c/pay/cs_test_Abc123',client_reference_id:reference,metadata:{hotel_reference:reference},amount_total:200000,currency:'ngn',livemode:false});
  }
  if(u.pathname.endsWith('/hotel_checkout_sessions')&&options.method==='PATCH')return Response.json([{reference,status:'initialized',provider_session_id:sessionId}]);
  throw Error('Unexpected URL '+url);
 };
 await handleStripeCheckout({method:'POST',body},res,env,request,now);
 assert.equal(res.get().status,200);assert.equal(res.get().body.provider,'stripe');assert.equal(res.get().body.reference,reference);
 assert.equal(res.get().body.authorizationUrl,'https://checkout.stripe.com/c/pay/cs_test_Abc123');
 assert.equal(calls.filter(x=>x.url==='https://api.stripe.com/v1/checkout/sessions').length,1);
 assert.equal(calls.some(x=>x.url.includes('api.paystack.co')),false);
});

test('Signed Stripe webhook settles only a server-retrieved paid session',async()=>{
 const event={id:'evt_Abc123',type:'checkout.session.completed',data:{object:{id:sessionId,object:'checkout.session',client_reference_id:reference,metadata:{hotel_reference:reference},amount_total:200000,currency:'ngn',livemode:false,payment_status:'paid'}}};
 const raw=Buffer.from(JSON.stringify(event)),calls=[];
 const req={method:'POST',headers:{'stripe-signature':signed(raw)},body:raw};
 const request=async(url,options={})=>{
  calls.push({url:String(url),options});const u=new URL(url);
  if(u.pathname.endsWith('/hotel_checkout_sessions'))return Response.json([{reference,property_id:property,payment_provider:'stripe',status:'initialized',amount_minor:200000,currency:'NGN',provider_session_id:sessionId}]);
  if(u.origin==='https://api.stripe.com')return Response.json(stripeSession());
  if(u.pathname.endsWith('/rpc/hotel_complete_stripe_checkout'))return Response.json('confirmed');
  throw Error('Unexpected URL '+url);
 };
 const res=response();await handleStripeWebhook(req,res,env,request,now);
 assert.equal(res.get().status,200);assert.equal(res.get().body.bookingStatus,'confirmed');
 const settlement=calls.find(c=>c.url.includes('/rpc/hotel_complete_stripe_checkout'));
 assert.equal(JSON.parse(settlement.options.body).p_event_id,event.id);
 assert.equal(JSON.parse(settlement.options.body).p_paid_at,'2030-11-12T11:05:00.000Z');
 assert.equal(calls.filter(c=>c.url.includes('api.stripe.com')).length,1);
});

test('Stripe webhook rejects bad signatures before touching booking records',async()=>{
 const req={method:'POST',headers:{'stripe-signature':'t=1,v1='+('0'.repeat(64))},body:Buffer.from('{}')};
 const calls=[],res=response();await handleStripeWebhook(req,res,env,async()=>{calls.push(1);throw Error('No call');},now);
 assert.equal(res.get().status,401);assert.equal(calls.length,0);
});

test('Stripe payment status does not settle from browser input or reveal another provider record',async()=>{
 const calls=[],res=response();
 await handleStripePaymentStatus({method:'GET',query:{reference:'hotel-00000000-0000-4000-8000-000000000001'}},res,env,async(url)=>{calls.push(String(url));return Response.json([]);});
 assert.equal(res.get().status,404);assert.deepEqual(res.get().body,{paymentStatus:'unknown',bookingConfirmed:false});
 assert.equal(calls.length,1);assert.match(calls[0],/payment_provider=eq\.stripe/);
});

test('Stripe reference inputs remain opaque and cannot inject provider paths',()=>{
 assert.equal(/^hotel-[a-f0-9-]{36}$/i.test(reference),true);
 assert.throws(()=>stripeCheckoutForm({reference:'../../foreign',amountMinor:200000,email:'guest@example.invalid',callback:'https://staging.example/payment-callback.html',expiresAt:Math.floor(now/1000)+3000}));
});

// Contract-only fixtures, never a provider charge. B06/B07/P056.05-.06.
test('Stripe rejects duplicate or malformed timestamps without rejecting valid rotation signatures',()=>{
 const raw=Buffer.from('{"type":"checkout.session.completed"}'),header=signed(raw);
 assert.equal(validateStripeSignature(raw,header+',t='+Math.floor(now/1000),env.STRIPE_WEBHOOK_SECRET,now),false);
 assert.equal(validateStripeSignature(raw,'t=bad,'+header,env.STRIPE_WEBHOOK_SECRET,now),false);
 assert.equal(validateStripeSignature(raw,header+',v1='+'0'.repeat(64),env.STRIPE_WEBHOOK_SECRET,now),true);
 assert.equal(validateStripeSignature(raw,header+',ignored='+'a'.repeat(8192),env.STRIPE_WEBHOOK_SECRET,now),false);
});
test('Stripe requires independently retrieved, fully paid and correctly scoped PaymentIntent evidence',()=>{
 const expected={reference,amountMinor:200000,currency:'NGN',environment:'test'};
 const session=stripeSession(),intent=session.payment_intent;
 assert.equal(validStripeSession(session,expected),true);
 for(const payment_intent of [null,intent.id,{}, {...intent,status:'processing'},
  {...intent,status:'requires_capture'}, {...intent,amount:1}, {...intent,amount_received:1},
  {...intent,currency:'usd'}, {...intent,livemode:true}, {...intent,metadata:{hotel_reference:'wrong'}},
  {...intent,object:'charge'}, {...intent,id:[]}]){
  assert.equal(validStripeSession({...session,payment_intent},expected),false);
 }
 for(const created of [null,0,NaN,Infinity,1e15,'123']){
  assert.equal(validStripeSession({...session,created},expected),false);
 }
});

test('Stripe capture evidence requires successful automatic card capture and stable provider time',()=>{
 const session=stripeSession(),expected={reference,amountMinor:200000,currency:'NGN',environment:'test'};
 assert.equal(stripeChargeEvidence(session,expected).paid_at,'2030-11-12T11:05:00.000Z');
 const charge=session.payment_intent.latest_charge;
 for(const patch of [{captured:false},{paid:false},{status:'pending'},{amount_captured:1},{payment_intent:'pi_other'},{livemode:true},{created:1},{currency:'usd'}]){
  assert.equal(stripeChargeEvidence({...session,payment_intent:{...session.payment_intent,latest_charge:{...charge,...patch}}},expected),null);
 }
 assert.equal(stripeChargeEvidence({...session,payment_intent:{...session.payment_intent,capture_method:'manual'}},expected),null);
});
test('Late Stripe webhook preserves durable capture evidence and never confirms an expired booking',async()=>{
 const event={id:'evt_Late123',type:'checkout.session.completed',data:{object:{id:sessionId,object:'checkout.session',client_reference_id:reference,metadata:{hotel_reference:reference},livemode:false,payment_status:'paid'}}};
 const raw=Buffer.from(JSON.stringify(event)),calls=[];let stored;
 const request=async(url,opts={})=>{
  const u=new URL(url);calls.push({url:u,method:opts.method||'GET'});
  if(u.pathname.endsWith('/hotel_checkout_sessions'))return Response.json([{reference,property_id:property,payment_provider:'stripe',status:'expired',amount_minor:200000,currency:'NGN',provider_session_id:sessionId}]);
  if(u.hostname==='api.stripe.com')return Response.json(stripeSession());
  if(u.pathname.endsWith('/rpc/hotel_complete_stripe_checkout'))return Response.json('manual_review');
  if(u.pathname.endsWith('/stripe_verified_charges')){
   if(opts.method==='POST'){stored=JSON.parse(opts.body);return new Response(null,{status:201});}
   return Response.json(stored?[stored]:[]);
  }
  throw Error('Unexpected request');
 };
 const res=response();await handleStripeWebhook({method:'POST',headers:{'stripe-signature':signed(raw)},body:raw},res,env,request,now);
 assert.equal(res.get().status,200);assert.equal(res.get().body.bookingStatus,'manual_review');assert.equal(res.get().body.processed,false);
 assert.equal(stored.stripe_payment_intent_id,paymentIntent);assert.equal(stored.paid_at,'2030-11-12T11:05:00.000Z');
 assert.equal(calls.filter(x=>x.method==='POST').length,2);
});

test('Pausing new Stripe checkouts does not stop existing signed payment verification',async()=>{
 const event={id:'evt_Paused123',type:'checkout.session.completed',data:{object:{id:sessionId,object:'checkout.session',client_reference_id:reference,metadata:{hotel_reference:reference},livemode:false,payment_status:'paid'}}};
 const raw=Buffer.from(JSON.stringify(event)),paused={...env,HOTEL_PAYMENTS_ENABLED:'false',HOTEL_STRIPE_CHECKOUT_ENABLED:'false'};
 const calls=[];const request=async(url,opts={})=>{
  const u=new URL(url);calls.push(u.pathname);
  if(u.pathname.endsWith('/hotel_checkout_sessions'))return Response.json([{reference,property_id:property,payment_provider:'stripe',status:'initialized',amount_minor:200000,currency:'NGN',provider_session_id:sessionId}]);
  if(u.hostname==='api.stripe.com')return Response.json(stripeSession());
  if(u.pathname.endsWith('/hotel_complete_stripe_checkout'))return Response.json('manual_review');
  if(u.pathname.endsWith('/stripe_verified_charges')){
   if(opts.method==='POST')return new Response(null,{status:201});
   return Response.json([stripeChargeEvidence(stripeSession(),{reference,amountMinor:200000,currency:'NGN',environment:'test'})]);
  }
  throw Error('Unexpected request');
 };
 const out=response();await handleStripeWebhook({method:'POST',headers:{'stripe-signature':signed(raw)},body:raw},out,paused,request,now);
 assert.equal(out.get().status,200);assert.equal(out.get().body.bookingStatus,'manual_review');
 const status=response();await handleStripePaymentStatus({method:'GET',query:{reference}},status,paused,request);
 assert.equal(status.get().status,200);assert.equal(status.get().body.paymentStatus,'review');
 const checkout=response();await handleStripeCheckout({method:'POST',body:{}},checkout,paused,async()=>{throw Error('No new checkout allowed')},now);
 assert.equal(checkout.get().status,503);
 assert.ok(calls.some(p=>p.endsWith('/hotel_complete_stripe_checkout')));
});
test('Known paid but unbound Stripe room session retains evidence for manual review',async()=>{
 const event={id:'evt_Unbound123',type:'checkout.session.completed',data:{object:{id:sessionId,object:'checkout.session',client_reference_id:reference,metadata:{hotel_reference:reference},livemode:false,payment_status:'paid'}}};
 const raw=Buffer.from(JSON.stringify(event));
 const initial={reference,property_id:property,payment_provider:'stripe',status:'pending',amount_minor:200000,currency:'NGN',provider_session_id:null};
 for(const scenario of ['bound','binding_conflict','other_session','invalid_capture']){
  let stored=null,patches=0,settlements=0;
  const request=async(url,opts={})=>{
   const u=new URL(url);
   if(u.pathname.endsWith('/hotel_checkout_sessions')){
    if(opts.method==='PATCH'){
     patches++;assert.equal(u.searchParams.get('provider_session_id'),'is.null');
     assert.deepEqual(JSON.parse(opts.body),{provider_session_id:sessionId,status:'manual_review'});
     return Response.json(scenario==='binding_conflict'?[]:[{...initial,provider_session_id:sessionId,status:'manual_review'}]);
    }
    assert.equal(u.searchParams.get('property_id'),'eq.'+property);
    assert.equal(u.searchParams.has('provider_session_id'),false);
    return Response.json([scenario==='other_session'?{...initial,provider_session_id:'cs_test_Other'}:initial]);
   }
   if(u.hostname==='api.stripe.com')return Response.json(stripeSession(scenario==='invalid_capture'?{amount_total:1}:{}));
   if(u.pathname.endsWith('/stripe_verified_charges')){
    if(opts.method==='POST'){stored=JSON.parse(opts.body);return new Response(null,{status:201})}
    return Response.json(stored?[stored]:[]);
   }
   if(u.pathname.endsWith('/hotel_complete_stripe_checkout')){settlements++;return Response.json('confirmed')}
   throw Error('Unexpected URL');
  };
  const res=response();await handleStripeWebhook({method:'POST',headers:{'stripe-signature':signed(raw)},body:raw},res,env,request,now);
  assert.equal(settlements,0);
  if(scenario==='bound'){
   assert.equal(res.get().status,200);assert.equal(res.get().body.bookingStatus,'manual_review');
   assert.equal(stored.stripe_payment_intent_id,paymentIntent);assert.equal(patches,1);
  }else{
   assert.equal(res.get().status,503);assert.equal(stored,null);
   assert.equal(patches,scenario==='binding_conflict'?1:0);
  }
 }
});

test('Finance recovery keeps missing live Stripe binding in manual review, verifies ledger and never settles or charges',async()=>{
 const liveSessionId='cs_live_Abc123',user='00000000-0000-4000-8000-000000000004';
 const liveEnv={...env,VERCEL_ENV:'production',HOTEL_REAL_PROPERTY_VERIFIED:'true',HOTEL_PAYMENTS_ENABLED:'false',HOTEL_STRIPE_CHECKOUT_ENABLED:'false',STRIPE_SECRET_KEY:'sk_live_fixture',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture123456789012345'};
 const source=stripeSession(),live={...source,id:liveSessionId,livemode:true,payment_intent:{...source.payment_intent,livemode:true,latest_charge:{...source.payment_intent.latest_charge,livemode:true}}};
 const initial={reference,property_id:property,payment_provider:'stripe',status:'pending',amount_minor:200000,currency:'NGN',provider_session_id:null};
 const bound={...initial,status:'manual_review',provider_session_id:liveSessionId};
 const body={reference,stripeSessionId:liveSessionId,confirm:'RECOVER '+reference+' '+liveSessionId};
 const headers={'content-type':'application/json',authorization:'Bearer fixture-token-abcdefghijklmnopqrstuvwxyz1234567890'};
 for(const scenario of ['owner','accountant','manager','revoked','foreign','race_same','race_other','conflicting_ledger','invalid_capture','retry','disabled']){
  let ledger=null,roles=0,patches=0,providerReads=0,ledgerWrites=0;
  let stored=scenario==='retry'?bound:scenario==='foreign'?{...initial,property_id:room}:initial;
  const request=async(url,opts={})=>{
   const u=new URL(url);
   if(u.pathname==='/auth/v1/user')return Response.json({id:user});
   if(u.pathname.endsWith('/staff_memberships')){
    assert.equal(u.searchParams.get('property_id'),'eq.'+property);
    roles++;return Response.json([{role:scenario==='manager'||(scenario==='revoked'&&roles>1)?'manager':scenario==='accountant'?'accountant':'owner'}]);
   }
   if(u.hostname==='api.stripe.com'){
    assert.equal(opts.method??'GET','GET');providerReads++;
    assert.equal(u.pathname,'/v1/checkout/sessions/'+liveSessionId);
    return Response.json(scenario==='invalid_capture'?{...live,amount_total:1}:live);
   }
   if(u.pathname.endsWith('/hotel_checkout_sessions')){
    assert.equal(u.searchParams.get('property_id'),'eq.'+property);
    if(opts.method==='PATCH'){
     patches++;assert.equal(u.searchParams.get('provider_session_id'),'is.null');assert.equal(u.searchParams.get('amount_minor'),'eq.200000');
     assert.deepEqual(JSON.parse(opts.body),{provider_session_id:liveSessionId,status:'manual_review'});
     stored=scenario==='race_other'?{...bound,provider_session_id:'cs_live_Other'}:bound;
     return Response.json(scenario.startsWith('race_')?[]:[stored]);
    }
    return Response.json([stored]);
   }
   if(u.pathname.endsWith('/stripe_verified_charges')){
    if(opts.method==='POST'){ledgerWrites++;ledger=JSON.parse(opts.body);assert.equal(ledger.environment,'live');assert.equal(opts.headers.Prefer,'resolution=ignore-duplicates,return=minimal');return new Response(null,{status:201});}
    return Response.json(ledger?[scenario==='conflicting_ledger'?{...ledger,amount_minor:1}:ledger]:[]);
   }
   throw Error('Unexpected request '+u.pathname);
  };
  const out=response();await handleStripeRoomRecovery({method:'POST',headers,body},out,scenario==='disabled'?{...liveEnv,STRIPE_SECRET_KEY:undefined}:liveEnv,request);
  const expected={owner:200,accountant:200,manager:403,revoked:403,foreign:404,race_same:200,race_other:503,conflicting_ledger:503,invalid_capture:409,retry:200,disabled:503}[scenario];
  assert.equal(out.get().status,expected,scenario);
  if(expected===200){assert.equal(out.get().body.bookingConfirmed,false);assert.equal(out.get().body.bookingStatus,'manual_review');assert.equal(out.get().body.evidenceRecorded,true);assert.equal(ledgerWrites,1);assert.equal(patches,scenario==='retry'?0:1)}
  if(['manager','foreign','disabled'].includes(scenario))assert.equal(providerReads,0);
  if(['manager','revoked','foreign','invalid_capture','disabled'].includes(scenario)){assert.equal(patches,0);assert.equal(ledgerWrites,0)}
  if(scenario==='race_other')assert.equal(ledgerWrites,0);
 }
 for(const bad of [{...body,confirm:'wrong'},{...body,stripeSessionId:'cs_test_Abc123',confirm:'RECOVER '+reference+' cs_test_Abc123'}]){
  const out=response();await handleStripeRoomRecovery({method:'POST',headers,body:bad},out,liveEnv,()=>{throw Error('Unexpected traffic')});assert.equal(out.get().status,422);
 }
});
