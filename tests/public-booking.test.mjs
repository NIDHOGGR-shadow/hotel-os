import test from 'node:test';
import assert from 'node:assert/strict';
import {handlePublicAvailability,handlePaystackCheckout,hotelPaymentCallback} from '../server/public-booking.js';
const env={SUPABASE_URL:'https://demo.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'test-only-service-key-xxxxxxxx',HOTEL_PROPERTY_ID:'00000000-0000-4000-8000-000000000001',PAYSTACK_SECRET_KEY:'sk_test_abcdef',HOTEL_PAYMENTS_ENABLED:'true'};
const roomId='00000000-0000-4000-8000-000000000002';
const data={checkIn:'2030-11-13',checkOut:'2030-11-15',guests:2,roomTypeId:roomId,guestName:'Guest Example',guestEmail:'guest@example.com',guestPhone:''};
function response(){let code=200,body;const headers={};return {setHeader(k,v){headers[k]=v},status(n){code=n;return this},json(v){body=v;return this},get(){return {code,body,headers}}};}
test('public availability and payment checkout fail closed at their per-IP request limits',async()=>{
 const limit=async()=>Response.json({message:'Public request rate exceeded',code:'P0001',details:'55'},{status:400});
 const available=response(),availabilityCalls=[];
 await handlePublicAvailability({method:'GET',headers:{},query:{checkIn:data.checkIn,checkOut:data.checkOut,guests:'2'}},
  available,env,async(url,options)=>{availabilityCalls.push(String(url));return limit();},Date.parse('2030-11-12T12:00:00Z'));
 assert.equal(available.get().code,429);assert.equal(available.get().headers['Retry-After'],'55');assert.equal(availabilityCalls.length,1);
 const checkout=response(),checkoutCalls=[];
 await handlePaystackCheckout({method:'POST',headers:{},body:data},checkout,env,async(url,options)=>{checkoutCalls.push(String(url));return limit();},Date.parse('2030-11-12T12:00:00Z'));
 assert.equal(checkout.get().code,429);assert.equal(checkout.get().headers['Retry-After'],'55');assert.equal(checkoutCalls.length,1);
 assert.ok(!checkoutCalls.some(url=>url.includes('transaction/initialize')));
});
test('Live checkout is disabled unless the hotel is deliberately enabled',async()=>{
 for(const extra of [{HOTEL_PAYMENTS_ENABLED:'false'},{HOTEL_PROPERTY_ID:undefined},{PAYSTACK_SECRET_KEY:undefined}]){
  const res=response(),calls=[];
  await handlePaystackCheckout({method:'POST',body:data},res,{...env,...extra},async(...args)=>{calls.push(args);throw Error('Should not call upstream')});
  assert.equal(res.get().code,503);
  assert.equal(calls.length,0);
 }
});
test('Checkout validates stay dates and rejects client supplied fake room types',async()=>{
 const res=response();
 await handlePaystackCheckout({method:'POST',body:{...data,roomTypeId:'classic'}},res,env);
 assert.equal(res.get().code,422);
});
test('Authoritative room quote controls full Paystack amount and return URL',async()=>{
 const res=response(),calls=[],now=Date.parse('2030-11-12T12:00:00Z');
 const mock=async(url,options)=>{
  calls.push({url:String(url),options});
  if(String(url).endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);
  if(String(url).endsWith('hotel_create_checkout')){
   const sent=JSON.parse(options.body);
   return Response.json([{reference:sent.p_reference,amount_minor:7800000,currency:'NGN'}]);
  }
  if(String(url).includes('api.paystack.co/transaction/initialize')){
   const sent=JSON.parse(options.body);
   return Response.json({status:true,data:{authorization_url:'https://checkout.paystack.com/checkout123',reference:sent.reference}});
  }
  if(String(url).includes('hotel_checkout_sessions?reference='))return Response.json([{reference:new URL(String(url)).searchParams.get('reference').slice(3),status:'initialized'}]);
  throw Error('Unexpected URL '+url);
 };
 await handlePaystackCheckout({method:'POST',body:{...data,amountMinor:1,currency:'USD'}},res,env,mock,now);
 assert.equal(res.get().code,200);
 assert.match(res.get().body.authorizationUrl,/^https:\/\/checkout\.paystack\.com\//);
 assert.equal(calls.length,4);
 const paystackCall=calls.find(x=>x.url.includes('api.paystack.co/transaction/initialize'));
 const allocateCall=calls.find(x=>x.url.endsWith('hotel_create_checkout'));
 const paystackPayload=JSON.parse(paystackCall.options.body);
 assert.equal(paystackPayload.amount,'7800000');
 assert.equal(paystackPayload.currency,'NGN');
 assert.equal(paystackPayload.callback_url,'https://hotel-os-livid.vercel.app/payment-callback.html');
 assert.equal(paystackPayload.reference,JSON.parse(allocateCall.options.body).p_reference);
 assert.equal(paystackCall.options.headers.Authorization,'Bearer sk_test_abcdef');
});
test('Availability returns actual room categories from the database',async()=>{
 const res=response();let called=0;
 await handlePublicAvailability({method:'GET',query:{checkIn:data.checkIn,checkOut:data.checkOut,guests:'2'}},res,env,async (url,options)=>{
  if(String(url).endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);
  called++;assert.match(String(url),/hotel_public_availability/);return Response.json([{id:roomId,name:'Deluxe',capacity:2,nightly_rate_minor:4500000,available_rooms:2}]);
 },Date.parse('2030-11-12T12:00:00Z'));
 assert.equal(res.get().code,200);assert.equal(called,1);
 assert.deepEqual(res.get().body.rooms,[{id:roomId,name:'Deluxe',capacity:2,nightlyRateMinor:4500000,availableRooms:2}]);
});
test('Invalid dates and unavailable hotel configuration never start a charge',async()=>{
 const res=response();
 await handlePublicAvailability({method:'GET',query:{checkIn:'2030-11-15',checkOut:'2030-11-14',guests:'2'}},res,env,fetch,Date.parse('2030-11-12T12:00:00Z'));
 assert.equal(res.get().code,422);
});

test('hotel-specific HTTPS callback URL is validated and never taken from guest headers',async()=>{
 assert.equal(hotelPaymentCallback(env),'https://hotel-os-livid.vercel.app/payment-callback.html');
 assert.equal(hotelPaymentCallback({...env,HOTEL_PUBLIC_BASE_URL:'https://stay.hotel.example'}),'https://stay.hotel.example/payment-callback.html');
 assert.equal(hotelPaymentCallback({...env,HOTEL_PUBLIC_BASE_URL:'https://stay.hotel.example/'}),'https://stay.hotel.example/payment-callback.html');
 for(const unsafe of ['http://stay.hotel.example','https://stay.hotel.example/evil','https://stay.hotel.example?redirect=evil',
  'https://stay.hotel.example#malicious','https://guest@stay.hotel.example','https://localhost:3000','https://localhost',
  'https://stay.hotel.example:444','https://stay.hotel.example@evil.example','javascript:alert(1)',' https://stay.hotel.example']){
  assert.equal(hotelPaymentCallback({...env,HOTEL_PUBLIC_BASE_URL:unsafe}),null,unsafe);
  const res=response(),calls=[];
  await handlePaystackCheckout({method:'POST',body:data,headers:{host:'evil.example'}},res,
   {...env,HOTEL_PUBLIC_BASE_URL:unsafe},async(...args)=>{calls.push(args);throw Error('Must not call external providers');},
   Date.parse('2030-11-12T12:00:00Z'));
  assert.equal(res.get().code,503,unsafe);
  assert.equal(calls.length,0,unsafe);
 }
});

test('checkout passes a configured hotel callback rather than the shared demo hostname',async()=>{
 const res=response(),now=Date.parse('2030-11-12T12:00:00Z'),calls=[];
 const mock=async(url,options)=>{
  calls.push({url:String(url),options});
  if(String(url).endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);
  if(String(url).endsWith('hotel_create_checkout')){
   return Response.json([{reference:JSON.parse(options.body).p_reference,amount_minor:1500000,currency:'NGN'}]);
  }
  if(String(url).includes('api.paystack.co/transaction/initialize')){
   const data=JSON.parse(options.body);
   assert.equal(data.callback_url,'https://hotel.example/payment-callback.html');
   return Response.json({status:true,data:{authorization_url:'https://checkout.paystack.com/secure123',reference:data.reference}});
  }
  if(String(url).includes('hotel_checkout_sessions?reference='))return Response.json([{reference:new URL(String(url)).searchParams.get('reference').slice(3),status:'initialized'}]);
  throw Error('Unexpected '+url);
 };
 await handlePaystackCheckout({method:'POST',body:data,headers:{host:'attacker.example'}},res,
  {...env,HOTEL_PUBLIC_BASE_URL:'https://hotel.example/'},mock,now);
 assert.equal(res.get().code,200);
 assert.equal(calls.length,4);
});

test('Public inventory rejects malformed prices, duplicate room types, and invalid counts',async()=>{
 const valid={id:roomId,name:' Deluxe ',capacity:2,nightly_rate_minor:150000,available_rooms:0};
 const alternate={...valid,id:'00000000-0000-4000-8000-000000000003',available_rooms:2};
 const invalid=[
  null,{},[],{...valid,id:'not-a-uuid'},{...valid,name:''},{...valid,name:'X'.repeat(141)},
  {...valid,capacity:0},{...valid,capacity:31},{...valid,capacity:'2'},
  {...valid,nightly_rate_minor:0},{...valid,nightly_rate_minor:-1},{...valid,nightly_rate_minor:1.5},
  {...valid,nightly_rate_minor:String(Number.MAX_SAFE_INTEGER)},{...valid,available_rooms:-1},
  {...valid,available_rooms:2.5},{...valid,available_rooms:'3'}
 ];
 const when=Date.parse('2030-11-12T12:00:00Z');
 async function requestRooms(payload){
  const res=response();
  await handlePublicAvailability({method:'GET',query:{checkIn:data.checkIn,checkOut:data.checkOut,guests:'2'}},
   res,env,async url=>String(url).endsWith('/hotel_consume_public_room_rate_limit')?Response.json(true):Response.json(payload),when);
  return res.get();
 }
 for(const malformed of invalid){
  const reply=await requestRooms([malformed]);
  assert.equal(reply.code,503,'Malformed inventory row must fail closed: '+JSON.stringify(malformed));
  assert.ok(!JSON.stringify(reply.body).includes('nightlyRateMinor'));
 }
 assert.equal((await requestRooms({rooms:[valid]})).code,503);
 assert.equal((await requestRooms([valid,{...valid,id:valid.id.toUpperCase()}])).code,503);
 assert.equal((await requestRooms(Array.from({length:101},(_,i)=>({...valid,id:roomId})))).code,503);
 const allowed=await requestRooms([valid,alternate]);
 assert.equal(allowed.code,200);
 assert.deepEqual(allowed.body.rooms,[{id:roomId,name:'Deluxe',capacity:2,nightlyRateMinor:150000,availableRooms:0},
  {id:alternate.id,name:'Deluxe',capacity:2,nightlyRateMinor:150000,availableRooms:2}]);
 assert.deepEqual((await requestRooms([])).body,{rooms:[]});
});

test('Availability upstream failures are private and never interpreted as a room list',async()=>{
 const res=response();
 await handlePublicAvailability({method:'GET',query:{checkIn:data.checkIn,checkOut:data.checkOut,guests:'2'}},
  res,env,async url=>String(url).endsWith('/hotel_consume_public_room_rate_limit')?Response.json(true):Response.json({message:'private SQL stack trace'},{status:503}),
  Date.parse('2030-11-12T12:00:00Z'));
 assert.equal(res.get().code,503);
 assert.ok(!JSON.stringify(res.get().body).includes('SQL stack trace'));
});

test('B04 a verified settlement racing initialization returns the same reference without a stale authorization link',async()=>{
 const body={...data,checkoutAttemptId:'00000000-0000-4000-8000-000000000003',quotedRateMinor:3900000};
 const now=Date.parse('2030-11-12T12:00:00Z');
 let reference,session=null,initializations=0;
 const adapter=async(url,options)=>{
  const target=new URL(url);
  if(target.pathname.endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);
  if(target.pathname.endsWith('/hotel_create_quoted_checkout')){
   reference=JSON.parse(options.body).p_reference;
   session={reference,status:'pending'};
   return Response.json([{reference,amount_minor:7800000,currency:'NGN'}]);
  }
  if(target.pathname.endsWith('/transaction/initialize')){
   initializations++;
   session.status='verified';
   return Response.json({status:true,data:{reference,authorization_url:'https://checkout.paystack.com/fixture'}});
  }
  if(target.pathname.endsWith('/hotel_checkout_sessions')){
   if(options.method==='PATCH'){
    assert.equal(target.searchParams.get('status'),'eq.pending');
    assert.equal(target.searchParams.get('property_id'),'eq.'+env.HOTEL_PROPERTY_ID);
    assert.equal(session.status,'verified');
    return Response.json([]);
   }
   return Response.json(session?[session]:[]);
  }
  throw Error('Unexpected checkout adapter request');
 };
 const first=response(),retry=response();
 await handlePaystackCheckout({method:'POST',body},first,env,adapter,now);
 await handlePaystackCheckout({method:'POST',body},retry,env,adapter,now);
 assert.deepEqual(first.get(),retry.get());
 assert.equal(first.get().code,409);
 assert.equal(first.get().body.checkoutState,'verified');
 assert.equal(first.get().body.reference,reference);
 assert.equal(first.get().body.authorizationUrl,undefined);
 assert.equal(initializations,1);
});

test('B04 ambiguous initialization with unavailable storage retains the existing attempt',async()=>{
 const body={...data,checkoutAttemptId:'00000000-0000-4000-8000-000000000004',quotedRateMinor:3900000};
 let reference;
 const adapter=async(url,options)=>{
  if(url.endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);
  if(url.endsWith('/hotel_create_quoted_checkout')){
   reference=JSON.parse(options.body).p_reference;
   return Response.json([{reference,amount_minor:7800000,currency:'NGN'}]);
  }
  if(url.includes('/transaction/initialize'))throw new DOMException('Fixture timeout','TimeoutError');
  return reference?new Response(null,{status:503}):Response.json([]);
 };
 const out=response();
 await handlePaystackCheckout({method:'POST',body},out,env,adapter,Date.parse('2030-11-12T12:00:00Z'));
 assert.equal(out.get().code,503);
 assert.equal(out.get().body.checkoutState,'unknown');
 assert.equal(out.get().body.reference,reference);
 assert.equal(out.get().body.authorizationUrl,undefined);
});

test('USD Paystack checkout charges the authoritative total in cents and rejects a stale currency',async()=>{
 const usdEnv={...env,HOTEL_ROOM_CURRENCY:'USD'};
 const body={...data,checkoutAttemptId:'00000000-0000-4000-8000-000000000005',quotedRateMinor:50000,quotedCurrency:'USD'};
 const now=Date.parse('2030-11-12T12:00:00Z');
 const checkout=response(),stale=response();
 let initialized;
 const upstream=async(url,options)=>{
  if(url.endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);
  if(url.endsWith('/hotel_create_usd_quoted_checkout')){
   const params=JSON.parse(options.body);
   assert.equal(params.p_quoted_rate_minor,50000);
   return Response.json([{reference:params.p_reference,amount_minor:100000,currency:'USD'}]);
  }
  if(url.startsWith('https://api.paystack.co/')){
   initialized=JSON.parse(options.body);
   return Response.json({status:true,data:{authorization_url:'https://checkout.paystack.com/secure123',reference:initialized.reference}});
  }
  if(url.includes('hotel_checkout_sessions?'))return Response.json(options.method==='PATCH'?[{reference:initialized.reference,status:'initialized'}]:[]);
  throw Error('Unexpected upstream: '+url);
 };
 await handlePaystackCheckout({method:'POST',body:{...body,quotedCurrency:'NGN'}},stale,usdEnv,()=>assert.fail('Stale quote contacted upstream'),now);
 assert.equal(stale.get().code,422);
 await handlePaystackCheckout({method:'POST',body:{...body,amountMinor:1,currency:'NGN'}},checkout,usdEnv,upstream,now);
 assert.equal(checkout.get().code,200);
 assert.equal(initialized.currency,'USD');
 assert.equal(initialized.amount,'100000');
 assert.equal(checkout.get().body.amountMinor,100000);
});

test('Country availability returns the selected market and uses Vercel IP country only on Vercel',async()=>{
 const query={checkIn:data.checkIn,checkOut:data.checkOut,guests:'2',market:'GB'};
 const now=Date.parse('2030-11-12T12:00:00Z');
 for(const [trusted,expectedCountry] of [[true,'NG'],[false,null]]){
  const res=response();
  await handlePublicAvailability({method:'GET',query,headers:{'x-vercel-ip-country':'NG'}},res,
   {...env,HOTEL_ROOM_MARKET_PRICING:'true',...(trusted?{VERCEL:'1'}:{})},async(url,options)=>{
    if(url.endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);
    assert.ok(url.endsWith('/hotel_public_room_market_availability'));
    const params=JSON.parse(options.body);
    assert.equal(params.p_market,'GB');
    assert.equal(params.p_country,expectedCountry);
    return Response.json({market:'GB',currency:'USD',rooms:[{
     id:roomId,name:'Standard',capacity:2,nightly_rate_minor:30000,available_rooms:2
    }]});
   },now);
  assert.equal(res.get().code,200);
  assert.equal(res.get().body.market,'GB');
  assert.equal(res.get().body.currency,'USD');
  assert.equal(res.get().body.rooms[0].nightlyRateMinor,30000);
 }
});

test('Country checkout uses the configured dollar price and requires merchant USD availability',async()=>{
 const now=Date.parse('2030-11-12T12:00:00Z');
 const body={...data,checkoutAttemptId:'00000000-0000-4000-8000-000000000005',quotedRateMinor:30000,quotedCurrency:'USD',quotedMarket:'GB'};
 const marketEnv={...env,HOTEL_ROOM_MARKET_PRICING:'true'};
 const unavailable=response(),out=response();
 await handlePaystackCheckout({method:'POST',body},unavailable,marketEnv,()=>assert.fail('USD disabled contacted a gateway'),now);
 assert.equal(unavailable.get().code,503);
 let sent;
 await handlePaystackCheckout({method:'POST',body:{...body,currency:'NGN',amountMinor:1}},out,
  {...marketEnv,HOTEL_PAYSTACK_USD_ENABLED:'true'},async(url,options)=>{
   if(url.endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);
   if(url.endsWith('/hotel_create_market_quoted_checkout')){
    const params=JSON.parse(options.body);
    assert.equal(params.p_quoted_rate_minor,30000);
    assert.equal(params.p_market,'GB');
    assert.equal(params.p_quoted_currency,'USD');
    return Response.json([{reference:params.p_reference,amount_minor:60000,currency:'USD'}]);
   }
   if(url.startsWith('https://api.paystack.co/')){
    sent=JSON.parse(options.body);
    return Response.json({status:true,data:{authorization_url:'https://checkout.paystack.com/secure123',reference:sent.reference}});
   }
   if(url.includes('hotel_checkout_sessions?'))return Response.json(options.method==='PATCH'?[{reference:sent.reference,status:'initialized'}]:[]);
   throw Error('Unexpected upstream: '+url);
  },now);
 assert.equal(out.get().code,200);
 assert.equal(out.get().body.market,'GB');
 assert.deepEqual([sent.currency,sent.amount],['USD','60000']);
});
