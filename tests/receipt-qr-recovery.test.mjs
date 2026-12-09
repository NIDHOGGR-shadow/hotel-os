import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {handleFoodReceipt} from '../server/food-purchases.js';
import {handlePaystackStatus} from '../server/paystack-status.js';
import {handleStripePaymentStatus} from '../server/stripe-payment-status.js';
import {receiptQrFields} from '../server/receipt-qr.js';

// All network calls below are controlled contract fixtures. Never use real
// payment keys, initiate payments or issue refunds for these cases.
const property='00000000-0000-4000-8000-000000000001';
const ref='food-00000000-0000-4000-8000-000000000002';
const roomRef='hotel-00000000-0000-4000-8000-000000000003';
const reservationId='00000000-0000-4000-8000-000000000004';
const paidAt='2026-11-27T10:00:00Z';
const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_abcdefgh0123456789abcdefgh',
 SUPABASE_PUBLISHABLE_KEY:'sb_publishable_abcdefgh0123456789abcdefgh',HOTEL_PROPERTY_ID:property,
 HOTEL_PAYMENTS_ENABLED:'true',PAYSTACK_SECRET_KEY:'sk_live_fake'};
const row={reference:ref,property_id:property,amount_minor:30000,item_name:'Sweets',quantity:1,paid_at:paidAt};
const receipt={reference:ref,itemLabel:'Sweets',quantity:1,amountMinor:30000,currency:'NGN',paidAt};
function response(){let status,body;return{setHeader(){},status(n){status=n;return this;},json(v){body=v;return this;},get(){return{status,body};}};}
function foodFixture({payment={},settlement}={}){
 const calls=[];
 const request=async(url,opts={})=>{
  const u=new URL(url);calls.push({url:u,method:opts.method??'GET',body:opts.body});
  if(u.hostname==='api.paystack.co'){
   assert.equal(u.pathname,'/transaction/verify/'+ref);
   assert.equal(opts.method,'GET');
   return Response.json({status:true,data:{id:123,reference:ref,domain:'live',currency:'NGN',status:'success',amount:30000,paid_at:paidAt,...payment}});
  }
  if(u.pathname.endsWith('/rpc/hotel_settle_food_payment')){
   assert.equal(opts.method,'POST');assert.deepEqual(JSON.parse(opts.body),{p_property:property,p_reference:ref,p_transaction_id:'123',p_amount_minor:30000,p_currency:'NGN',p_environment:'live',p_paid_at:paidAt});
   return settlement??Response.json({state:'settled',order:row});
  }
  if(u.pathname.endsWith('/hotel_food_purchases')){
   assert.equal(u.searchParams.get('property_id'),'eq.'+property);assert.equal(u.searchParams.get('reference'),'eq.'+ref);
   return Response.json([{...row,paid_at:null}]);
  }
  throw Error('Unexpected request');
 };
 return {request,calls};
}
const failRender=async()=>{throw Object.assign(Error('private fixture '+ref+' sk_live_fake'),{code:'ERR_MODULE_NOT_FOUND'});};

test('QR outage after atomic food settlement preserves exact receipt and never initiates another payment',async()=>{
 const out=response(),{request,calls}=foodFixture();let renders=0;
 const logs=[],original=console.error;console.error=(...a)=>logs.push(a);
 try{
  await handleFoodReceipt({method:'GET',query:{reference:ref}},out,env,request,async(reference)=>{renders++;assert.equal(reference,ref);return failRender();});
 }finally{console.error=original;}
 assert.deepEqual(out.get(),{status:200,body:{paymentStatus:'verified',receipt:{...receipt,qrStatus:'unavailable'}}});
 assert.equal(renders,1);assert.equal(calls.length,3);assert.equal(calls.filter(c=>c.url.pathname.endsWith('/rpc/hotel_settle_food_payment')).length,1);
 assert.ok(calls.every(c=>!c.url.pathname.includes('/initialize')));
 assert.equal(logs.length,1);assert.deepEqual(logs[0],['receipt_qr_unavailable','{"reason":"dependency_unavailable"}']);
 assert.doesNotMatch(JSON.stringify(logs),/food-000|sk_live_|private fixture/);
});

test('QR failure cannot turn a rejected or unconfirmed settlement into a verified receipt',async()=>{
 for(const [fixture,expectedStatus,expectedState] of [
  [{payment:{status:'pending'}},200,'pending'],
  [{payment:{status:'reversed'}},200,'reversed'],
  [{settlement:Response.json({state:'review'})},200,'review'],
  [{settlement:Response.json({state:'settled',order:{...row,property_id:reservationId}})},200,'review'],
  [{settlement:Response.json({state:'settled',order:{...row,amount_minor:1}})},200,'review'],
  [{settlement:new Response(null,{status:503})},503,undefined],
 ]){
  const out=response(),{request,calls}=foodFixture(fixture);let renders=0;
  await handleFoodReceipt({method:'GET',query:{reference:ref}},out,env,request,async()=>{renders++;return failRender();});
  assert.equal(out.get().status,expectedStatus);assert.equal(out.get().body.paymentStatus,expectedState);assert.equal(out.get().body.receipt,undefined);assert.equal(renders,0);
  assert.ok(calls.every(c=>!c.url.pathname.includes('/initialize')));
 }
});

test('malformed QR renderer output is rejected and not returned as an image',async()=>{
 for(const data of [null,'not a data URL','https://example.invalid/image.png','data:image/png;base64,ZmFrZQ==']){
  assert.deepEqual(await receiptQrFields(ref,async()=>data),{qrStatus:'unavailable'});
 }
});

test('confirmed Paystack room receipt survives QR renderer failure without changing booking or ledger',async()=>{
 const out=response(),calls=[];
 const request=async(url,opts={})=>{
  const u=new URL(url);calls.push({url:u,method:opts.method??'GET'});
  if(u.hostname==='api.paystack.co')return Response.json({status:true,data:{id:123,reference:roomRef,domain:'live',currency:'NGN',status:'success',amount:100000,paid_at:paidAt}});
  if(u.pathname.endsWith('/hotel_checkout_sessions'))return Response.json([{reference:roomRef,property_id:property,status:'verified',amount_minor:100000,currency:'NGN',reservation_id:reservationId}]);
  if(u.pathname.endsWith('/paystack_verified_charges'))return Response.json([{reference:roomRef,paystack_transaction_id:'123',amount_minor:100000,currency:'NGN',environment:'live'}]);
  if(u.pathname.endsWith('/reservations'))return Response.json([{id:reservationId,property_id:property,status:'confirmed',currency:'NGN',total_minor:100000}]);
  throw Error('Unexpected request');
 };
 await handlePaystackStatus({method:'GET',query:{reference:roomRef,qr:'1'}},out,env,request,failRender);
 assert.deepEqual(out.get(),{status:200,body:{paymentStatus:'verified',bookingConfirmed:true,receipt:{reference:roomRef,amountMinor:100000,currency:'NGN',paidAt,reservationId,qrStatus:'unavailable'}}});
 assert.equal(calls.length,4);assert.ok(calls.every(c=>c.method==='GET'));
});

test('confirmed Stripe room receipt survives QR renderer failure after the existing settlement call',async()=>{
 const out=response(),calls=[],sessionId='cs_live_Abc123',intent='pi_Abc123';
 const stripeEnv={...env,STRIPE_SECRET_KEY:'sk_live_fixture',HOTEL_STRIPE_CHECKOUT_ENABLED:'true',HOTEL_REAL_PROPERTY_VERIFIED:'true',VERCEL_ENV:'production'};
 const request=async(url,opts={})=>{
  const u=new URL(url);calls.push({url:u,method:opts.method??'GET',body:opts.body});
  if(u.hostname==='api.stripe.com')return Response.json({id:sessionId,object:'checkout.session',mode:'payment',payment_status:'paid',status:'complete',client_reference_id:roomRef,metadata:{hotel_reference:roomRef},amount_total:100000,currency:'ngn',livemode:true,payment_intent:{id:intent,object:'payment_intent',status:'succeeded',amount:100000,amount_received:100000,currency:'ngn',livemode:true,metadata:{hotel_reference:roomRef},capture_method:'automatic',latest_charge:{id:'ch_Abc123',object:'charge',payment_intent:intent,status:'succeeded',paid:true,captured:true,amount:100000,amount_captured:100000,currency:'ngn',livemode:true,amount_refunded:0,refunded:false,disputed:false,created:Date.parse(paidAt)/1000}},created:Date.parse(paidAt)/1000});
  if(u.pathname.endsWith('/hotel_checkout_sessions'))return Response.json([{reference:roomRef,property_id:property,payment_provider:'stripe',status:'initialized',amount_minor:100000,currency:'NGN',provider_session_id:sessionId,reservation_id:reservationId}]);
  if(u.pathname.endsWith('/reservations'))return Response.json([{id:reservationId,property_id:property,status:'confirmed',currency:'NGN',total_minor:100000}]);
  if(u.pathname.endsWith('/rpc/hotel_complete_stripe_checkout')){
   const b=JSON.parse(opts.body);assert.equal(b.p_reference,roomRef);assert.equal(b.p_payment_intent_id,intent);assert.equal(b.p_property,property);assert.equal(b.p_amount_minor,100000);
   return Response.json('confirmed');
  }
  throw Error('Unexpected request');
 };
 await handleStripePaymentStatus({method:'GET',query:{reference:roomRef,qr:'1'}},out,stripeEnv,request,failRender);
 assert.deepEqual(out.get(),{status:200,body:{paymentStatus:'verified',bookingConfirmed:true,bookingStatus:'confirmed',receipt:{reference:roomRef,amountMinor:100000,currency:'NGN',paidAt:new Date(paidAt).toISOString(),qrStatus:'unavailable'}}});
 assert.equal(calls.length,4);assert.equal(calls.filter(c=>c.method==='POST').length,1);assert.ok(calls.every(c=>!c.url.pathname.endsWith('/v1/checkout/sessions')));
});

const foodSource=readFileSync(new URL('../food-receipt.js',import.meta.url),'utf8');
function browserHarness(initial){
 const nodes=new Map(),storage=new Map(),requests=[];let payload=initial,prints=0;
 const node=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,disabled:false,textContent:'',removeAttribute(key){delete this[key];},addEventListener(event,fn){this['on'+event]=fn;}});return nodes.get(id);};
 const context=vm.createContext({document:{getElementById:node,hidden:false,addEventListener(){}},window:{print(){prints++;},addEventListener(){}},URLSearchParams,AbortSignal,Intl,Date,setTimeout:()=>1,clearTimeout:()=>{},
 location:{search:'?reference='+ref},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
 fetch:async(url,opts)=>{requests.push({url,method:opts.method??'GET'});return {ok:true,json:async()=>url.startsWith('/api/food-progress')?{status:'preparing'}:payload};}});
 vm.runInContext(foodSource,context);
 return {node,storage,requests,prints:()=>prints,setPayload(v){payload=v;},async ready(){await new Promise(resolve=>setImmediate(resolve));}};
}
test('food receipt browser keeps paid state, printable reference and tracking during QR outage',async()=>{
 const h=browserHarness({paymentStatus:'verified',receipt:{...receipt,qrStatus:'unavailable'}});await h.ready();
 assert.equal(h.node('receiptHeading').textContent,'Payment confirmed');assert.equal(h.node('foodReceipt').hidden,false);
 assert.equal(h.node('receiptQr').hidden,true);assert.equal(h.node('receiptQr').src,undefined);
 assert.match(h.node('receiptQrHelp').textContent,/Show the receipt ID.*staff.*Do not pay again/);
 assert.equal(h.node('receiptReference').textContent,ref);assert.equal(h.node('printReceipt').hidden,false);
 assert.match(h.node('foodProgress').textContent,/preparing/);assert.deepEqual(JSON.parse(h.storage.get('hotel_food_receipts')),[ref]);
 await h.node('retry').onclick();await h.ready();assert.deepEqual(JSON.parse(h.storage.get('hotel_food_receipts')),[ref]);
 assert.ok(h.requests.every(r=>r.method==='GET'));assert.ok(h.requests.every(r=>r.url.endsWith(ref)));
 h.setPayload({paymentStatus:'review'});await h.node('retry').onclick();await h.ready();
 assert.equal(h.node('foodReceipt').hidden,true);assert.equal(h.node('foodProgress').hidden,true);assert.equal(h.node('printReceipt').hidden,true);
 assert.match(h.node('receiptHeading').textContent,/staff review/);
});

test('food receipt browser rejects a missing QR without explicit unavailable status and malformed receipt data',async()=>{
 for(const r of [{...receipt},{...receipt,qrStatus:'ready'},{...receipt,qrStatus:'unavailable',qr:'data:image/png;base64,broken'},
 {...receipt,qrStatus:'unavailable',reference:roomRef},{...receipt,qrStatus:'unavailable',quantity:0},
 {...receipt,qrStatus:'unavailable',currency:'USD'},{...receipt,qrStatus:'unavailable',paidAt:'invalid'}]){
  const h=browserHarness({paymentStatus:'verified',receipt:r});await h.ready();assert.equal(h.node('foodReceipt').hidden,true);
  assert.equal(h.node('printReceipt').hidden,true);assert.equal(h.node('receiptQr').hidden,true);assert.equal(h.storage.get('hotel_food_receipts'),undefined);
  assert.match(h.node('receiptHeading').textContent,/could not be verified/);
 }
});

test('Print action is available only for a verified visible food receipt',async()=>{
 const h=browserHarness({paymentStatus:'verified',receipt:{...receipt,qrStatus:'unavailable'}});
 h.node('printReceipt').onclick();assert.equal(h.prints(),0);
 await h.ready();h.node('printReceipt').onclick();assert.equal(h.prints(),1);
 h.setPayload({paymentStatus:'review'});await h.node('retry').onclick();await h.ready();
 h.node('printReceipt').onclick();assert.equal(h.prints(),1);
});
