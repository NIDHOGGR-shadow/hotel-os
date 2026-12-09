import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePaystackCheckout,handlePublicAvailability} from '../server/public-booking.js';

const property='00000000-0000-4000-8000-000000000001';
const env={SUPABASE_URL:'https://isolated.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_test_fixture_not_a_real_key',HOTEL_PROPERTY_ID:property,PAYSTACK_SECRET_KEY:'sk_test_fixture',HOTEL_PAYMENTS_ENABLED:'true',HOTEL_PUBLIC_BASE_URL:'https://staging.example',VERCEL_ENV:'preview'};
const now=Date.parse('2030-11-12T12:00:00Z');
const body={checkIn:'2030-11-13',checkOut:'2030-11-15',guests:2,roomTypeId:'00000000-0000-4000-8000-000000000002',guestName:'Test Guest',guestEmail:'test@example.invalid'};
function response(){let status=200,body;return {setHeader(){},status(n){status=n;return this},json(v){body=v;return this},get(){return {status,body}}}}
async function run(input,overrides={},options={}){
 const out=response(),calls=[];let reference;
 const upstream=async(url,opts)=>{
  calls.push({url,opts});
  if(url.endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);
  if(url.endsWith('/hotel_create_checkout')){
   reference=JSON.parse(opts.body).p_reference;
   if(options.rpc)return options.rpc(reference);
   return Response.json([{reference,amount_minor:150000,currency:'NGN'}]);
  }
  if(url.endsWith('/transaction/initialize')){
   if(options.gateway)return options.gateway(reference);
   return Response.json({status:true,data:{reference,authorization_url:'https://checkout.paystack.com/test123'}});
  }
  if(url.includes('/hotel_checkout_sessions?')){
   if(options.patch)return options.patch(reference,opts,url);
   return Response.json([{reference,status:'initialized'}]);
  }
  throw Error('Unexpected upstream request: '+url);
 };
 await handlePaystackCheckout({method:'POST',body:input,...overrides},out,env,upstream,now);
 return {...out.get(),calls,reference};
}
function noLink(result,code,count){assert.equal(result.status,code);assert.equal(result.calls.length,count);assert.equal(result.body.authorizationUrl,undefined);}
for(const [label,value] of [['boolean',true],['array',[2]],['object',{}],['hex','0x2'],['exponent','2e0'],['whitespace',' 2 '],['empty',''],['null',null],['fraction',1.5],['zero',0],['above limit',9]]){
 test('B01 invalid guest count: '+label,async()=>noLink(await run({...body,guests:value}),422,0));
}
for(const [label,fields] of [['past date',{checkIn:'2030-11-11'}],['invalid calendar date',{checkIn:'2030-11-31'}],['reversed dates',{checkOut:'2030-11-12'}],['over 30 nights',{checkOut:'2031-01-01'}],['invalid room',{roomTypeId:'fake'}],['invalid email',{guestEmail:'not-an-email'}],['missing name',{guestName:undefined}]]){
 test('B01 '+label,async()=>noLink(await run({...body,...fields}),422,0));
}
for(const [label,input] of [['malformed JSON','{'],['array body',[]],['null body','null'],['oversized UTF8 body',{...body,padding:'é'.repeat(5000)}]]){
 test('B01 '+label,async()=>noLink(await run(input),400,0));
}
test('B01 valid raw Buffer JSON is accepted',async()=>{const result=await run(Buffer.from(JSON.stringify(body)));assert.equal(result.status,200);assert.equal(result.calls.length,4)});
test('B01 availability rejects coercion and accepts canonical query strings',async()=>{
 for(const guests of [true,[2],'2e0',' 2 ','0x2','2']){
  const res=response();let calls=0;
  await handlePublicAvailability({method:'GET',query:{...body,guests}},res,env,async url=>{calls++;return String(url).endsWith('/hotel_consume_public_room_rate_limit')?Response.json(true):Response.json([])},now);
  assert.equal(res.get().status,guests==='2'?200:422);assert.equal(calls,guests==='2'?2:0);
 }
});
for(const [label,value] of [['boolean',true],['array',[100]],['exponent','1e5'],['whitespace',' 100 '],['fraction',1.5],['zero',0],['negative',-10],['unsafe integer',Number.MAX_SAFE_INTEGER+1],['above database limit',100000000001]]){
 test('B02 invalid authoritative amount: '+label,async()=>noLink(await run(body,{}, {rpc:ref=>Response.json([{reference:ref,amount_minor:value,currency:'NGN'}])}),503,2));
}
for(const [label,quote] of [['wrong reference',ref=>[{reference:'unknown',amount_minor:150000,currency:'NGN'}]],['wrong currency',ref=>[{reference:ref,amount_minor:150000,currency:'USD'}]],['no rows',()=>[]],['multiple rows',ref=>Array.from({length:2},()=>({reference:ref,amount_minor:150000,currency:'NGN'}))]]){
 test('B02 '+label,async()=>noLink(await run(body,{}, {rpc:ref=>Response.json(quote(ref))}),503,2));
}
test('B02 only the canonical server quote can determine Paystack amount',async()=>{
 const result=await run({...body,amountMinor:1,currency:'USD',propertyId:'untrusted'}, {}, {rpc:ref=>Response.json([{reference:ref,amount_minor:'150000',currency:'NGN'}])});
 assert.equal(result.status,200);assert.equal(result.calls.length,4);const first=JSON.parse(result.calls.find(x=>x.url.endsWith('hotel_create_checkout')).opts.body),second=JSON.parse(result.calls.find(x=>x.url.includes('/transaction/initialize')).opts.body);
 assert.equal(first.p_property,property);assert.equal(second.amount,'150000');assert.equal(second.currency,'NGN');assert.equal(second.reference,first.p_reference);
});
test('B03 room conflict never calls Paystack',async()=>noLink(await run(body,{}, {rpc:()=>Response.json({message:'No available room for these dates'},{status:400})}),409,2));
test('B03 database failure never calls Paystack or leaks SQL errors',async()=>{const r=await run(body,{}, {rpc:()=>Response.json({message:'private SQL stack'},{status:503})});noLink(r,503,2);assert.doesNotMatch(JSON.stringify(r.body),/private SQL/)});
for(const [label,gateway] of [['rate limit',()=>Response.json({}, {status:429})],['server error',()=>Response.json({}, {status:500})],['malformed response',()=>new Response('invalid JSON')],['wrong reference',()=>Response.json({status:true,data:{reference:'wrong',authorization_url:'https://checkout.paystack.com/test123'}})],['untrusted redirect',ref=>Response.json({status:true,data:{reference:ref,authorization_url:'https://evil.example/checkout'}})],['timeout',()=>{throw Error('provider timeout')} ]]){
 test('B04 '+label,async()=>noLink(await run(body,{}, {gateway}),503,3));
}
test('B04 failed initialization write does not return an authorization link',async()=>noLink(await run(body,{}, {patch:()=>Response.json({}, {status:503})}),503,4));
test('B04 initialization is a scoped compare-and-set; zero rows must not expose checkout URL',async()=>{
 const r=await run(body,{}, {patch:()=>Response.json([])});noLink(r,503,4);
 const {url,opts}=r.calls[3],q=new URL(url).searchParams;assert.equal(q.get('property_id'),'eq.'+property);assert.equal(q.get('reference'),'eq.'+r.reference);assert.equal(q.get('status'),'eq.pending');assert.equal(q.get('expires_at'),'gt.now');assert.equal(opts.headers.Prefer,'return=representation');
});
test('B04 mismatched persisted state must not expose checkout URL',async()=>noLink(await run(body,{}, {patch:ref=>Response.json([{reference:ref,status:'verified'}])}),503,4));
test('B04 success requires exactly one matching initialized row',async()=>{const r=await run(body,{}, {patch:(ref,opts,url)=>{assert.match(url,/status=eq\.pending/);assert.equal(opts.headers.Prefer,'return=representation');return Response.json([{reference:ref,status:'initialized'}])}});assert.equal(r.status,200);assert.equal(r.body.reference,r.reference)});
