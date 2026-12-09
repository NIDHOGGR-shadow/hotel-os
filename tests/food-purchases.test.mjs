import test from 'node:test';import assert from 'node:assert/strict';
import {handleFood,handleFoodReceipt,handleFoodProgress,foodReady,matchesFood} from '../server/food-purchases.js';
import {handleReceiptVerification} from '../server/receipt-verification.js';
import {receiptQrFields,renderReceiptQr} from '../server/receipt-qr.js';
const property='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002';
const env={SUPABASE_URL:'https://example.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_abcdefgh0123456789abcdefgh',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_abcdefgh0123456789abcdefgh',HOTEL_PROPERTY_ID:property,HOTEL_PAYMENTS_ENABLED:'true',PAYSTACK_SECRET_KEY:'sk_live_fake'};
function res(){let status,body;const headers={};return {headers,setHeader(k,v){headers[k]=v},status(v){status=v;return this},json(v){body=v;return this},get(){return {status,body}}}}
const payload={checkoutAttemptId:'00000000-0000-4000-8000-000000000003',itemId:id,quantity:1,quotedAmount:30000,deliveryKind:'room',deliveryLabel:'101',email:'test@example.invalid'};
const allowQuota=(url)=>url.endsWith('/rpc/hotel_consume_public_room_rate_limit')?Response.json(true):null;
test('only a live Paystack key enables real food checkout',()=>{assert.equal(foodReady(env),true);assert.equal(foodReady({...env,PAYSTACK_SECRET_KEY:'sk_test_fake'}),false)});
test('checkout uses server price, persists order before sending amount to Paystack',async()=>{const out=res();let saved;await handleFood({method:'POST',body:payload},out,env,async(url,opts)=>{const quota=allowQuota(url);if(quota)return quota;if(url.includes('/menu_items?'))return Response.json([{id,name:'Sweets',price_minor:30000}]);if(url.endsWith('/hotel_food_purchases')){saved=JSON.parse(opts.body);return new Response(null,{status:204})}const body=JSON.parse(opts.body);assert.equal(body.amount,'30000');assert.equal(body.reference,saved.reference);assert.equal(saved.unit_minor,30000);assert.equal(saved.delivery_label,'101');return Response.json({status:true,data:{reference:body.reference,authorization_url:'https://checkout.paystack.com/abc123'}})});assert.equal(out.get().status,200)});
test('rejects price changes before creating order or charge',async()=>{const out=res();let calls=0;await handleFood({method:'POST',body:{...payload,quotedAmount:1}},out,env,async(url)=>{const quota=allowQuota(url);if(quota)return quota;calls++;return Response.json([{id,name:'Sweets',price_minor:30000}])});assert.equal(out.get().status,409);assert.equal(calls,1)});
test('food checkout applies shared IP quota and fails closed before item lookup or charge',async()=>{
 const limited=res();let calls=0;
 await handleFood({method:'POST',body:payload,headers:{'x-vercel-forwarded-for':'203.0.113.8'}},limited,env,async(url)=>{calls++;assert.ok(url.endsWith('/rpc/hotel_consume_public_room_rate_limit'));return Response.json({message:'Public request rate exceeded',code:'P0001',details:'42'},{status:400});});
 assert.equal(limited.get().status,429);assert.equal(limited.headers['Retry-After'],'42');assert.equal(calls,1);
 const unavailable=res();calls=0;
 await handleFood({method:'POST',body:payload},unavailable,env,async()=>{calls++;return Response.json({message:'database unavailable'},{status:503});});
 assert.equal(unavailable.get().status,503);assert.match(unavailable.get().body.error,/No charge has been made/);assert.equal(calls,1);
});
test('only exact live charge matches food receipt',()=>{const row={reference:'food-'+id,amount_minor:30000},tx={reference:row.reference,amount:30000,currency:'NGN',status:'success',domain:'live'};assert.ok(matchesFood(row,tx));assert.ok(!matchesFood(row,{...tx,amount:1}));assert.ok(!matchesFood(row,{...tx,domain:'test'}));assert.ok(!matchesFood(row,{...tx,status:'reversed'}))});
test('receipt verification and redemption require an authorized staff session',async()=>{for(const method of ['GET','POST']){const out=res();await handleReceiptVerification({method,query:{reference:'food-'+id},body:{reference:'food-'+id},headers:{}},out,env,async()=>{throw Error('no network allowed')});assert.equal(out.get().status,403)}});
test('QR dependency produces a genuine local PNG without external services',async()=>{
 const reference='food-'+id;
 const expected=await renderReceiptQr(reference);
 assert.match(expected,/^data:image\/png;base64,/);
 const fields=await receiptQrFields(reference);
 assert.deepEqual(fields,{qr:expected,qrStatus:'ready'});
 const png=Buffer.from(fields.qr.split(',')[1],'base64');
 assert.deepEqual([...png.subarray(0,8)],[137,80,78,71,13,10,26,10]);
 assert.equal(png.readUInt32BE(16),240);assert.equal(png.readUInt32BE(20),240);
 // A real, verified receipt must return the actual local QR image using the bundled production encoder.
 const out=res();const paidAt='2026-11-27T10:00:00Z';
 const row={reference,property_id:property,amount_minor:30000,item_name:'Sweets',quantity:1,paid_at:paidAt};
 await handleFoodReceipt({method:'GET',query:{reference}},out,env,async(url)=>{
  if(url.includes('api.paystack.co'))return Response.json({status:true,data:{id:123,reference,domain:'live',currency:'NGN',status:'success',amount:30000,paid_at:paidAt}});
  if(url.endsWith('/rpc/hotel_settle_food_payment'))return Response.json({state:'settled',order:row});
  return Response.json([{...row,paid_at:null}]);
 });
 assert.equal(out.get().status,200);assert.equal(out.get().body.paymentStatus,'verified');
 assert.equal(out.get().body.receipt.qr,expected);assert.equal(out.get().body.receipt.qrStatus,'ready');
});


test('provider rejection reports safe failure stage without logging provider or customer data',async()=>{
 const out=res(),logs=[],original=console.error;console.error=(...args)=>logs.push(args);
 try{
  await handleFood({method:'POST',body:payload},out,env,async(url)=>{
   const quota=allowQuota(url);if(quota)return quota;
   if(url.includes('/menu_items?'))return Response.json([{id,name:'Sweets',price_minor:30000}]);
   if(url.endsWith('/hotel_food_purchases'))return new Response(null,{status:204});
   return Response.json({status:false,message:'private provider details '+payload.email},{status:403});
  });
 }finally{console.error=original}
 assert.equal(out.get().status,503);
 assert.equal(logs.length,1);
 assert.equal(logs[0][0],'food_checkout_failed');
 assert.deepEqual(JSON.parse(logs[0][1]),{stage:'provider_response',providerStatus:403,providerResult:'rejected',timeout:false});
 assert.doesNotMatch(JSON.stringify(logs),/private provider details|test@example|sk_live_/);
});

test('missing provider reference is pending, but authentication and merchant errors are not',async()=>{
 const ref='food-'+id;
 const original=console.error;console.error=()=>{};
 try{
  for(const [status,message,expected] of [[400,'Transaction reference not found',200],[401,'Invalid key',503],[403,'Integration has been deactivated',503]]){
   const out=res();
   await handleFoodReceipt({method:'GET',query:{reference:ref}},out,env,async(url)=>{
    if(url.includes('/rest/v1/'))return Response.json([{reference:ref,property_id:property,amount_minor:30000,paid_at:null}]);
    return Response.json({status:false,message},{status});
   });
   assert.equal(out.get().status,expected);
   if(expected===200)assert.equal(out.get().body.paymentStatus,'pending');
  }
 }finally{console.error=original}
});

test('production-style empty 201 order insert reaches Paystack with authoritative price',async()=>{
 const out=res();let reference,initialized=false;
 await handleFood({method:'POST',body:payload},out,env,async(url,opts)=>{
  const quota=allowQuota(url);if(quota)return quota;
  if(url.includes('/menu_items?'))return Response.json([{id,name:'Sweets',price_minor:30000}]);
  if(url.endsWith('/hotel_food_purchases')){
   assert.equal(opts.headers.Prefer,'return=minimal');
   reference=JSON.parse(opts.body).reference;
   return new Response(null,{status:201});
  }
  assert.equal(url,'https://api.paystack.co/transaction/initialize');
  const body=JSON.parse(opts.body);assert.equal(body.amount,'30000');assert.equal(body.reference,reference);
  initialized=true;
  return Response.json({status:true,data:{reference,authorization_url:'https://checkout.paystack.com/abc123'}});
 });
 assert.equal(initialized,true);assert.equal(out.get().status,200);
 assert.equal(out.get().body.authorizationUrl,'https://checkout.paystack.com/abc123');
});
test('verified food receipt calls atomic settlement and confirms exact paid row',async()=>{
 const out=res(),ref='food-'+id,row={reference:ref,property_id:property,amount_minor:30000,item_name:'Sweets',quantity:1,paid_at:null};
 let saved=false,updated=false;
 await handleFoodReceipt({method:'GET',query:{reference:ref}},out,env,async(url,opts={})=>{
  if(url.includes('api.paystack.co'))return Response.json({status:true,data:{id:123,reference:ref,domain:'live',currency:'NGN',status:'success',amount:30000,paid_at:'2026-11-27T10:00:00Z'}});
  if(url.endsWith('/rpc/hotel_settle_food_payment')){saved=true;updated=true;assert.equal(JSON.parse(opts.body).p_reference,ref);return Response.json({state:'settled',order:{...row,paid_at:'2026-11-27T10:00:00Z'}})}
  return Response.json([row]);
 });
 assert.equal(saved,true);assert.equal(updated,true);assert.equal(out.get().status,200);assert.equal(out.get().body.paymentStatus,'verified');
 const receipt=out.get().body.receipt;assert.equal(receipt.reference,ref);assert.equal(receipt.itemLabel,'Sweets');assert.equal(receipt.quantity,1);assert.equal(receipt.amountMinor,30000);assert.equal(receipt.currency,'NGN');assert.equal(receipt.paidAt,'2026-11-27T10:00:00Z');
});

test('B08 live food checkout and verification are disabled in preview',async()=>{
 const preview={...env,VERCEL_ENV:'preview'};
 assert.equal(foodReady(preview),false);
 const out=res();await handleFoodReceipt({method:'GET',query:{reference:'food-'+id}},out,preview,async()=>{throw Error('Unexpected upstream request')});assert.equal(out.get().status,503);
});
test('B08 reversed food payment never produces or rewrites a receipt',async()=>{
 const out=res(),ref='food-'+id,calls=[];
 await handleFoodReceipt({method:'GET',query:{reference:ref}},out,env,async(url,opts)=>{
  calls.push({url,opts});
  if(url.includes('hotel_food_purchases'))return Response.json([{reference:ref,property_id:property,amount_minor:30000,paid_at:'2026-11-27T10:00:00Z'}]);
  return Response.json({status:true,data:{reference:ref,status:'reversed',domain:'live'}});
 });
 assert.deepEqual(out.get(),{status:200,body:{paymentStatus:'reversed'}});assert.equal(calls.length,2);assert.ok(calls.every(x=>x.opts.method==='GET'));
});
test('B08 same amount with conflicting transaction ID cannot produce a food receipt',async()=>{
 const out=res(),ref='food-'+id,calls=[];
 await handleFoodReceipt({method:'GET',query:{reference:ref}},out,env,async(url,opts)=>{
  calls.push({url,opts});
  if(url.includes('api.paystack.co'))return Response.json({status:true,data:{id:123,reference:ref,domain:'live',currency:'NGN',status:'success',amount:30000,paid_at:'2026-11-27T10:00:00Z'}});
  if(url.endsWith('/rpc/hotel_settle_food_payment'))return Response.json({state:'review'});
  return Response.json([{reference:ref,property_id:property,amount_minor:30000,paid_at:null}]);
 });
 assert.equal(out.get().status,200);assert.equal(out.get().body.paymentStatus,'review');assert.equal(out.get().body.receipt,undefined);assert.ok(calls.every(x=>x.opts.method!=='PATCH'));
});

test('guest dining progress returns only the property-scoped stage and respects redemption',async()=>{
 const reference='food-'+id;
 for(const [handoff,deliveryKind,delivered,expected] of [['waiting','room',false,'preparing'],['in_progress','room',false,'on_the_way'],['in_progress','table',false,'being_served'],['exception','room',false,'delivery_issue'],['exception','room',true,'delivered']]){
  const out=res(),calls=[];
  await handleFoodProgress({method:'GET',query:{reference}},out,env,async(url)=>{
   const uri=new URL(url);
   assert.equal(uri.hostname,'example.supabase.co');
   assert.equal(uri.searchParams.get('property_id'),'eq.'+property);
   calls.push(uri.pathname);
   if(uri.pathname.endsWith('/hotel_food_purchases')){
    assert.equal(uri.searchParams.get('paid_at'),'not.is.null');
    return Response.json([{reference,property_id:property,preparation_status:'preparing',handoff_status:handoff,delivery_kind:deliveryKind,guest_email:'excluded@example.invalid'}]);
   }
   if(uri.pathname.endsWith('/hotel_receipt_redemptions'))return Response.json(delivered?[{reference,property_id:property}]:[]);
   return Response.json([]);
  });
  assert.deepEqual(out.get(),{status:200,body:{status:expected}});
  assert.equal(calls.length,3);
 }
 const absent=res();
 await handleFoodProgress({method:'GET',query:{reference}},absent,env,async()=>Response.json([]));
 assert.equal(absent.get().status,404);
});

test('concurrent food retries share one durable checkout and send one provider initialization',async()=>{
 let stored,initializations=0;
 const adapter=async(url,options)=>{
  const quota=allowQuota(url);if(quota)return quota;
  if(url.includes('/menu_items?'))return Response.json([{id,name:'Fixture meal',price_minor:30000}]);
  if(url.endsWith('/hotel_food_purchases')){
   const row=JSON.parse(options.body);
   if(stored){assert.equal(row.reference,stored.reference);return Response.json({code:'23505'},{status:409});}
   stored=row;
   return new Response(null,{status:201});
  }
  initializations++;
  const body=JSON.parse(options.body);
  assert.equal(body.reference,stored.reference);
  return Response.json({status:true,data:{reference:body.reference,authorization_url:'https://checkout.paystack.com/fixture'}});
 };
 const replies=await Promise.all(Array.from({length:12},async()=>{
  const out=res();await handleFood({method:'POST',body:payload},out,env,adapter);return out.get();
 }));
 assert.equal(initializations,1);
 assert.equal(replies.filter(reply=>reply.status===200).length,1);
 assert.equal(replies.filter(reply=>reply.status===409&&reply.body.recoveryRequired).length,11);
 assert.ok(replies.every(reply=>reply.body.reference===stored.reference));
 const changed=res();
 await handleFood({method:'POST',body:{...payload,quantity:2,quotedAmount:60000}},changed,env,adapter);
 assert.equal(changed.get().status,409);
 assert.equal(changed.get().body.reference,stored.reference);
 assert.equal(initializations,1);
});

test('a lost food initialization response recovers the original reference without charging again',async()=>{
 let stored,initializations=0;
 const adapter=async(url,options)=>{
  const quota=allowQuota(url);if(quota)return quota;
  if(url.includes('/menu_items?'))return Response.json([{id,name:'Fixture meal',price_minor:30000}]);
  if(url.endsWith('/hotel_food_purchases')){
   if(stored)return Response.json({code:'23505'},{status:409});
   stored=JSON.parse(options.body);
   return new Response(null,{status:201});
  }
  initializations++;
  throw new DOMException('Synthetic timeout','TimeoutError');
 };
 const first=res(),retry=res();
 const original=console.error;console.error=()=>{};
 try{await handleFood({method:'POST',body:payload},first,env,adapter);}finally{console.error=original;}
 await handleFood({method:'POST',body:payload},retry,env,adapter);
 assert.equal(first.get().status,503);
 assert.equal(retry.get().status,409);
 assert.deepEqual(retry.get().body,first.get().body);
 assert.equal(initializations,1);
});
