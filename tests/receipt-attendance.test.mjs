import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,sign} from 'node:crypto';
import {handleReceiptVerification} from '../server/receipt-verification.js';
import {terminalActionId} from '../server/payment-terminal-action.js';
import {receiptQrFields,renderReceiptQr} from '../server/receipt-qr.js';
const property='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002',foreign='00000000-0000-4000-8000-000000000003';
const food='food-00000000-0000-4000-8000-000000000004',room='hotel-00000000-0000-4000-8000-000000000005',stay='00000000-0000-4000-8000-000000000006';
const paidAt='2026-12-06T09:00:00Z',redeemedAt='2026-12-06T09:05:00Z';
const env={VERCEL_ENV:'production',SUPABASE_URL:'https://isolated.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_fixture-only-not-real',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_fixture-only-not-real',HOTEL_PROPERTY_ID:property,PAYSTACK_SECRET_KEY:'sk_live_fixture'};
// A synthetic transport fixture only: no live identity or payment acceptance.
function signedIdentity(ref){
 const type=ref.startsWith('food-')?'food':'stay',recordId=type==='food'?ref.slice(5):stay;
 const h=Buffer.alloc(39);h[0]=2;h.writeUInt16BE(1,1);h.writeUInt16BE(type==='food'?3:1,3);h.writeUInt16BE(1,5);
 Buffer.from(property.replaceAll('-',''),'hex').copy(h,7);Buffer.from(recordId.replaceAll('-',''),'hex').copy(h,23);
 const {privateKey}=generateKeyPairSync('ed25519');
 const token='WK1.'+Buffer.concat([h,sign(null,Buffer.concat([Buffer.from('worthkind.service-identity.v1\0','ascii'),h]),privateKey)]).toString('base64url');
 return {token,identity:{version:1,environment:'live',product:'hotel-os',tenantId:property,type,recordId,keyId:1}};
}
function fixture({ref=food,role='manager',provider='paystack',stripeAvailable=false,stripeAdjustments={},rowPatch={},chargePatch={},txPatch={},historical=null,conflict=false,lost=false,identityError=null,identityPatch={}}={}){
 const signed=signedIdentity(ref);
 const identityEnv={...env,HOTEL_WORTHKIND_IDENTITY_ENABLED:'true',WK_IDENTITY_API_KEY:'wk_'+Buffer.alloc(32,9).toString('base64url'),...(stripeAvailable?{STRIPE_SECRET_KEY:'sk_live_fixture',HOTEL_REAL_PROPERTY_VERIFIED:'true'}:{})};
 const calls=[],claims=new Map();let used=historical,insertions=0;
 const order={reference:ref,property_id:property,amount_minor:30000,item_name:'Fixture meal',quantity:1,delivery_kind:'table',delivery_label:'QA-1',paid_at:paidAt,preparation_status:'ready',handoff_status:'in_progress',handoff_version:5,assigned_to:null,...rowPatch};
 const session={reference:ref,property_id:property,reservation_id:stay,amount_minor:30000,currency:'NGN',status:'verified',payment_provider:provider,paid_at:paidAt,...(provider==='stripe'&&stripeAvailable?{provider_session_id:'cs_live_Example123'}:{}),...rowPatch};
 const providerEnv=stripeAvailable?{...env,STRIPE_SECRET_KEY:'sk_live_fixture',HOTEL_REAL_PROPERTY_VERIFIED:'true'}:env;
 const charge={reference:ref,paystack_transaction_id:'123',amount_minor:30000,currency:'NGN',environment:'live',paid_at:paidAt,...chargePatch};
 const request=async(url,opts={})=>{
  const u=new URL(url);calls.push({url:u,method:opts.method||'GET'});
  if(u.pathname==='/auth/v1/user')return Response.json({id:actor});
  if(u.pathname==='/functions/v1/service-identity/v1/identities/resolve'){
   assert.equal(opts.method,'POST');
   assert.deepEqual(JSON.parse(opts.body),{tenantId:property,token:signed.token});
   if(identityError)return Response.json({error:'fixture refusal'},{status:identityError});
   return Response.json({identity:{...signed.identity,...identityPatch}});
  }
  if(u.pathname.endsWith('/staff_memberships')){assert.equal(u.searchParams.get('property_id'),'eq.'+property);return Response.json(role?[{role}]:[]);}
  if(u.pathname.endsWith('/hotel_food_purchases')||u.pathname.endsWith('/hotel_checkout_sessions')){assert.equal(u.searchParams.get('property_id'),'eq.'+property);return Response.json([ref===food?order:session]);}
  if(u.pathname.endsWith('/reservations'))return Response.json([{id:stay,property_id:property,status:'confirmed',currency:'NGN',total_minor:30000}]);
  if(u.pathname.endsWith('/stripe_verified_charges'))return Response.json([{reference:ref,stripe_checkout_session_id:'cs_live_Example123',stripe_payment_intent_id:'pi_Example123',amount_minor:30000,currency:'NGN',environment:'live',paid_at:paidAt}]);
  if(u.hostname==='api.stripe.com'){
   const intent='pi_Example123',chargeId='ch_Example123';
   if(u.pathname.startsWith('/v1/checkout/sessions/'))return Response.json({id:'cs_live_Example123',object:'checkout.session',mode:'payment',payment_status:'paid',status:'complete',client_reference_id:ref,metadata:{hotel_reference:ref},amount_total:30000,currency:'ngn',livemode:true,created:Date.parse(paidAt)/1000,payment_intent:{id:intent,object:'payment_intent',status:'succeeded',amount:30000,amount_received:30000,currency:'ngn',livemode:true,metadata:{hotel_reference:ref},capture_method:'automatic',latest_charge:{id:chargeId,object:'charge',payment_intent:intent,status:'succeeded',paid:true,captured:true,amount:30000,amount_captured:30000,currency:'ngn',livemode:true,created:Date.parse(paidAt)/1000,amount_refunded:0,refunded:false,disputed:false,...stripeAdjustments.charge}}});
   if(u.pathname.endsWith('/refunds'))return Response.json({object:'list',has_more:false,data:[],...stripeAdjustments.refunds});
   if(u.pathname.endsWith('/disputes'))return Response.json({object:'list',has_more:false,data:[],...stripeAdjustments.disputes});
  }
  if(u.pathname.endsWith('/paystack_verified_charges'))return Response.json([charge]);
  if(u.pathname.endsWith('/rpc/hotel_redeem_food_attendance')){
   assert.equal(opts.method,'POST');assert.deepEqual(JSON.parse(opts.body),{p_property:property,p_reference:ref,p_actor:actor,p_version:order.handoff_version});
   if(used)return Response.json(null);
   const id=terminalActionId(property,ref);
   claims.set(id,{id,property_id:property,actor_user_id:actor,action:'payment.fulfillment.claimed',entity_type:'payment',details:{reference:ref}});
   insertions++;used={reference:ref,property_id:property,staff_user_id:actor,redeemed_at:redeemedAt};
   if(lost)throw Error('Synthetic lost response after atomic commit');
   return Response.json(used);
  }
  if(u.pathname.endsWith('/hotel_receipt_redemptions')){
   if(opts.method==='POST'){
    const body=JSON.parse(opts.body);assert.deepEqual(body,{reference:ref,property_id:property,staff_user_id:actor});assert.equal(u.searchParams.get('on_conflict'),'reference');assert.equal(opts.headers.Prefer,'resolution=ignore-duplicates,return=representation');
    if(used)return Response.json([]);
    insertions++;used={...body,redeemed_at:redeemedAt};
    if(lost)throw Error('Synthetic lost response after durable write');
    return Response.json([used]);
   }
   assert.equal(u.searchParams.get('property_id'),'eq.'+property);return Response.json(used?[used]:[]);
  }
  if(u.pathname.endsWith('/audit_events')){
   if(opts.method==='POST'){const body=JSON.parse(opts.body);if(claims.has(body.id))return Response.json([]);claims.set(body.id,body);return Response.json([body]);}
   const id=u.searchParams.get('id').slice(3),value=claims.get(id);
   if(conflict)return Response.json([{id,property_id:property,actor_user_id:actor,action:'payment.refund.dispatch_claimed',entity_type:'payment',details:{reference:ref,amountMinor:30000,currency:'NGN',providerTransactionId:'123',reason:'customer_request'}}]);
   return Response.json(value?[value]:[]);
  }
  if(u.hostname==='api.paystack.co'){
   if(u.pathname.startsWith('/transaction/verify/'))return Response.json({status:true,data:{id:123,reference:ref,amount:30000,currency:'NGN',domain:'live',status:'success',paid_at:paidAt,...txPatch}});
   if(['/refund','/dispute'].includes(u.pathname))return Response.json({status:true,data:[],meta:{total:0,page:1,pageCount:0}});
  }
  throw Error('Unexpected fixture request '+u.pathname);
 };
 async function run(method='GET',reference=ref,version=5){let status,body;const response={setHeader(){},status(n){status=n;return this},json(v){body=v}};await handleReceiptVerification({method,headers:{authorization:'Bearer fixture-token-abcdefghijklmnopqrstuvwxyz1234567890'},query:{reference},body:{reference,version}},response,providerEnv,request);return {status,body};}
 async function runSigned(action,version=5,patch={}){
  let status,body;const response={setHeader(){},status(n){status=n;return this},json(v){body=v}};
  await handleReceiptVerification({method:'POST',headers:{authorization:'Bearer fixture-token-abcdefghijklmnopqrstuvwxyz1234567890'},body:{identityToken:signed.token,action,version,...patch}},response,identityEnv,request);
  return {status,body};
 }
 return {run,runSigned,calls,claims,insertions:()=>insertions,used:()=>used};
}
test('QR attendance: verify is read only, confirm records exactly one service, rescan shows timestamp and actor',async()=>{
 const f=fixture();const first=await f.run();assert.equal(first.status,200);assert.equal(first.body.verified,true);assert.equal(first.body.attended,false);assert.equal(first.body.canRedeem,true);assert.equal(f.insertions(),0);assert.ok(f.calls.every(c=>c.method==='GET'));
 const done=await f.run('POST');assert.equal(done.status,200);assert.equal(done.body.attended,true);assert.equal(done.body.redeemedAt,redeemedAt);assert.equal(done.body.attendedByStaffId,actor);assert.equal(done.body.canRedeem,false);assert.equal(f.claims.size,1);
 const repeat=await f.run();assert.equal(repeat.body.attended,true);assert.equal(repeat.body.redeemedAt,redeemedAt);assert.equal(repeat.body.canRedeem,false);assert.equal((await f.run('POST')).status,409);assert.equal(f.insertions(),1);assert.equal(f.claims.size,1);
});
test('QR attendance: parallel confirmation fixture produces exactly one acknowledged redemption',async()=>{
 const f=fixture();const results=await Promise.all(Array.from({length:16},()=>f.run('POST')));assert.equal(results.filter(x=>x.status===200&&x.body.attended).length,1);assert.equal(f.insertions(),1);assert.equal(f.claims.size,1);
});
test('QR attendance: lost write response recovers attendance from read-only rescan',async()=>{
 const f=fixture({lost:true});assert.equal((await f.run('POST')).status,503);const after=await f.run();assert.equal(after.status,200);assert.equal(after.body.attended,true);assert.equal(after.body.redeemedAt,redeemedAt);assert.equal(after.body.canRedeem,false);assert.equal(f.insertions(),1);
});
test('QR attendance: accountant can verify but cannot record service',async()=>{const f=fixture({role:'accountant'});const check=await f.run();assert.equal(check.status,200);assert.equal(check.body.verified,true);assert.equal(check.body.canRedeem,false);assert.equal((await f.run('POST')).status,403);assert.equal(f.insertions(),0);assert.equal(f.claims.size,0);});
for(const [name,opts,code] of [['foreign property',{rowPatch:{property_id:foreign}},503],['amount mismatch',{txPatch:{amount:1}},409],['refund claim',{conflict:true},409],['wrong department',{role:'front_desk'},403],['inactive session',{role:null},403]])test('QR attendance denies '+name,async()=>{const f=fixture(opts);assert.equal((await f.run('POST')).status,code);assert.equal(f.insertions(),0);assert.equal(f.claims.size,0);});
test('QR attendance: prior service remains attended even when current payment is reversed',async()=>{const f=fixture({historical:{reference:food,property_id:property,staff_user_id:actor,redeemed_at:redeemedAt},txPatch:{status:'reversed'}});const check=await f.run();assert.equal(check.status,200);assert.equal(check.body.verified,false);assert.equal(check.body.attended,true);assert.equal(check.body.canRedeem,false);});
test('QR attendance: room arrival record uses the original room receipt without changing reservation',async()=>{const f=fixture({ref:room,role:'front_desk'});const r=await f.run('POST');assert.equal(r.status,200);assert.equal(r.body.attended,true);assert.equal(r.body.reservationId,stay);assert.ok(!f.calls.some(c=>c.url.pathname.endsWith('/reservations')&&c.method!=='GET'));});
test('QR attendance: Stripe receipts fail closed rather than being verified using Paystack',async()=>{const f=fixture({ref:room,provider:'stripe'});const r=await f.run();assert.equal(r.status,200);assert.equal(r.body.verificationState,'provider_review_required');assert.equal(r.body.verified,false);assert.equal(r.body.canRedeem,false);assert.equal((await f.run('POST')).status,409);assert.ok(!f.calls.some(c=>c.url.hostname==='api.paystack.co'||c.url.pathname.endsWith('/paystack_verified_charges')));assert.equal(f.insertions(),0);});
test('QR attendance: invalid or foreign payloads are not receipt references',async()=>{const f=fixture();for(const value of ['food-'+'-'.repeat(36),'https://example.invalid/'+food,'hoteldemo-'+food.slice(5),food+'x']){assert.equal((await f.run('GET',value)).status,422);await assert.rejects(()=>renderReceiptQr(value),/Invalid receipt reference/);}assert.equal(f.calls.length,0);});
test('QR generation: reject signature-only or wrong-size images; no renderer invocation on invalid reference',async()=>{let renderCalls=0;assert.deepEqual(await receiptQrFields('invalid',async()=>{renderCalls++;return 'bad'}),{qrStatus:'unavailable'});assert.equal(renderCalls,0);const fake=Buffer.from([137,80,78,71,13,10,26,10]);assert.deepEqual(await receiptQrFields(food,async()=>`data:image/png;base64,${fake.toString('base64')}`),{qrStatus:'unavailable'});});


for(const [label,rowPatch,serviceState] of [
 ['before preparation',{preparation_status:'received',handoff_status:'waiting'},'preparation_required'],
 ['preparation exception',{preparation_status:'exception',handoff_status:'waiting'},'preparation_required'],
 ['ready but service not started',{handoff_status:'waiting'},'handoff_required'],
 ['delivery exception',{handoff_status:'exception'},'handoff_issue'],
 ['another assignee',{assigned_to:foreign},'assigned_elsewhere']
])test('Food attendance denies '+label+' without claiming fulfillment',async()=>{const f=fixture({role:'restaurant',rowPatch});const state=await f.run();assert.equal(state.body.verified,true);assert.equal(state.body.canRedeem,false);assert.equal(state.body.serviceState,serviceState);assert.equal((await f.run('POST')).status,409);assert.equal(f.claims.size,0);assert.equal(f.insertions(),0);});
test('Food attendance requires the exact previously verified version',async()=>{const f=fixture();assert.equal((await f.run()).body.workflowVersion,5);for(const version of [null,4,6,'5'])assert.equal((await f.run('POST',food,version)).status,409);assert.equal(f.claims.size,0);assert.equal(f.insertions(),0);assert.equal((await f.run('POST',food,5)).status,200);});

// Independent, synthetic QR fixture generated with Python qrcode and decoded with OpenCV.
// This exercises PNG validation, NOT the production bundled QR generation gate.
const knownPng='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAADwCAAAAAAbPrZOAAADW0lEQVR4nO2d224bMQwF7aL//8vpw7qAlZImRTlJcc7Mm73ay4CAtLpQe/+4efHrpx/gu0FYHYTVQVgdhNVBWB2E1UFYHYTVQVgdhNVBWB2E1fmdH7rvXOfj+ZzlR/fU9NZ7V0uv+cAuwgirg7A6L2rpi3L+OKg978+n5j+W0stfecU8eZwFuwgjrA7C6tgJl83Sg2YLEfwXtTfN++SlJw3WhV2EEVYHYXW6tXST/NU96C9ER758ratdhBFWB2F17ITf3CzljU9eOO8IBKNdx9hFGGF1EFanW0tvVZXRZEPQX8i7ENEExfxxFuwijLA6CKtjJ1w2S1urhaJlS80f5QUmjxNgF2GE1UFYnRe19JuGVqKOQNB5+ML+woJdhBFWB2F17ITLnIfoDT9oVcojW3PgzUW30dhZes0HdhFGWB2E1TnvPFRV6XIk+pEXmzxOhV2EEVYHYXXshO9VbZ+/oC80F8vmvYKldD7AVaZSVz52EUZYHYTVeVFLNzsCzfSxrfvkdXE5xEMt/QmE1UFYHTvh7rKl9+YuV72LZoejXBEVYBdhhNVBWJ3RbkvNGd2gQLmn0nE2RIVdhBFWB2F17IT3Og/lxEHA0vhMFhot98lbyWY2hF2EEVYHYXW688MXk3f2gxGarZGg8siFXYQRVgdhdeyEu995OJ72zs+s5rObY1p0HmIQVgdhdfZyHvaSn5fC1czD3pRw8FRsqB2DsDoIq2MnvJcwPdn4KJ9smKRF7907wC7CCKuDsDrlzMPfcv/+dfy9tkl/YW8eI8Auwgirg7A6dsLnW7VONmXKLxBcJt+7adKfsIswwuogrE6389C93O12a2eMHXQEtvIkFuwijLA6CKtjJ9xdtlRR5iJMBquCxznYVuTCLsIIq4OwOqOE6YWtzLT8zHK4pvkFCGYePoGwOgirYyfc/XZpc0I8H16afM1hSbJO71b/94xdhBFWB2F1urV0k639VJtDPAfZEAF2EUZYHYTVsRN+c7N0kTc+e1Pl1dUmbZRdhBFWB2F1urV089U8X086T4u+B0cmE8wXdhFGWB2E1bETPs95CEo3s+L2PiU03yx2wS7CCKuDsDpvznn4/7GLMMLqIKwOwuogrA7C6iCsDsLqIKwOwuogrA7C6iCszh8o0cz6+PwupwAAAABJRU5ErkJggg==';
test('QR generation: known valid QR PNG passes validation; truncated or resized PNG is refused',async()=>{
 assert.deepEqual(await receiptQrFields(food,async(ref)=>{assert.equal(ref,food);return knownPng;}),{qr:knownPng,qrStatus:'ready'});
 const png=Buffer.from(knownPng.split(',')[1],'base64');const cropped=png.subarray(0,png.length-12);assert.deepEqual(await receiptQrFields(food,async()=>"data:image/png;base64,"+cropped.toString('base64')),{qrStatus:'unavailable'});
 png.writeUInt32BE(100,16);assert.deepEqual(await receiptQrFields(food,async()=>"data:image/png;base64,"+png.toString('base64')),{qrStatus:'unavailable'});
});

test('signed food verification is read-only in Hotel OS, then explicit redemption is atomic and single use',async()=>{
 const f=fixture();const result=await f.runSigned('verify');
 assert.equal(result.status,200);assert.equal(result.body.verified,true);assert.equal(result.body.canRedeem,true);
 assert.equal(f.insertions(),0);assert.ok(f.calls.filter(c=>c.method==='POST').every(c=>c.url.pathname.includes('/identities/resolve')));
 const done=await f.runSigned('redeem');assert.equal(done.status,200);assert.equal(done.body.attended,true);
 assert.equal((await f.runSigned('redeem')).status,409);assert.equal(f.insertions(),1);
});
test('signed stay resolves property-scoped reservation before legacy payment validation',async()=>{
 const f=fixture({ref:room,role:'front_desk'});const result=await f.runSigned('verify');
 assert.equal(result.status,200);assert.equal(result.body.reservationId,stay);
 assert.ok(f.calls.some(c=>c.url.pathname.endsWith('/hotel_checkout_sessions')&&c.url.searchParams.get('reservation_id')==='eq.'+stay));
 assert.equal(f.insertions(),0);
});
test('signed identity never substitutes for successful payment or staff membership',async()=>{
 for(const [opts,status] of [[{txPatch:{amount:1}},409],[{role:'front_desk'},403],[{role:null},403],[{identityError:403},403],[{identityPatch:{tenantId:foreign}},503]]){
  const f=fixture(opts);assert.equal((await f.runSigned('redeem')).status,status);
  assert.equal(f.insertions(),0);assert.equal(f.claims.size,0);
  if(opts.role===null)assert.ok(!f.calls.some(c=>c.url.pathname.includes('/identities/resolve')));
 }
});
test('signed request rejects legacy reference override and requires explicit action',async()=>{
 const f=fixture();assert.equal((await f.runSigned('verify',5,{reference:room})).status,422);
 assert.equal((await f.runSigned('unknown')).status,422);assert.equal(f.calls.length,0);
});

test('Stripe room attendance independently verifies capture and complete adjustments without Paystack',async()=>{
 const f=fixture({ref:room,provider:'stripe',stripeAvailable:true,role:'front_desk'});
 const checked=await f.run();assert.equal(checked.status,200);assert.equal(checked.body.verified,true);
 const redeemed=await f.run('POST');assert.equal(redeemed.status,200);assert.equal(redeemed.body.attended,true);
 assert.equal((await f.run('POST')).status,409);assert.equal(f.insertions(),1);
 assert.ok(f.calls.every(c=>c.url.hostname!=='api.paystack.co'&&!c.url.pathname.endsWith('/paystack_verified_charges')));
});
test('Stripe adjustment uncertainty and disputes never permit attendance',async()=>{
 for(const stripeAdjustments of [{refunds:{has_more:true}},{charge:{disputed:true}},{charge:{amount_refunded:1}},{disputes:{has_more:true}}]){
  const f=fixture({ref:room,provider:'stripe',stripeAvailable:true,role:'front_desk',stripeAdjustments});
  assert.equal((await f.run('POST')).status,409);assert.equal(f.insertions(),0);assert.equal(f.claims.size,0);
 }
});
