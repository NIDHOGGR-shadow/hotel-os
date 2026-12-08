import test from 'node:test';import assert from 'node:assert/strict';
import {handlePublicAvailability,handlePaystackCheckout} from '../server/public-booking.js';
import {handleStripeCheckout} from '../server/stripe-checkout.js';
const property='00000000-0000-4000-8000-000000000001',room='00000000-0000-4000-8000-000000000002';
const env={SUPABASE_URL:'https://qa.supabase.co',SUPABASE_SECRET_KEY:'sb_secret_fixture123456789012345678',HOTEL_PROPERTY_ID:property,HOTEL_PAYMENTS_ENABLED:'true',HOTEL_STRIPE_CHECKOUT_ENABLED:'true',PAYSTACK_SECRET_KEY:'sk_test_fixture',STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',HOTEL_PUBLIC_BASE_URL:'https://qa.example',VERCEL_ENV:'preview'};
const now=Date.parse('2030-11-12T02:00:00Z');
const body={checkIn:'2030-11-11',checkOut:'2030-11-13',guests:2,roomTypeId:room,guestName:'QA Guest',guestEmail:'qa@example.invalid',checkoutAttemptId:'00000000-0000-4000-8000-000000000003',quotedRateMinor:100000};
function response(){let status,data;return{setHeader(){},status(n){status=n;return this},json(v){data=v;return this},result(){return{status,data}}};}
const rejected=()=>Response.json({code:'22023',message:'Invalid hotel-local stay dates'},{status:400});
test('UTC yesterday is still sent to authoritative availability if possibly today at the property',async()=>{
 const res=response();let calls=0;
 await handlePublicAvailability({method:'GET',query:{...body,guests:'2'}},res,env,async(url,opts)=>{if(url.endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);calls++;assert.match(url,/hotel_public_availability/);assert.equal(JSON.parse(opts.body).p_check_in,body.checkIn);return Response.json([]);},now);
 assert.equal(calls,1);assert.equal(res.result().status,200);
});
test('hotel-local past arrival produces actionable 422 rather than a database outage',async()=>{
 const res=response();await handlePublicAvailability({method:'GET',query:{...body,guests:'2'}},res,env,async url=>url.endsWith('/hotel_consume_public_room_rate_limit')?Response.json(true):rejected(),now);
 assert.equal(res.result().status,422);assert.match(res.result().data.error,/today at the hotel/);
});
for(const [name,handler] of [['Paystack',handlePaystackCheckout],['Stripe',handleStripeCheckout]])test(name+' does not initialize provider for hotel-local invalid date',async()=>{
 const res=response(),calls=[];
 await handler({method:'POST',body},res,env,async(url,opts)=>{calls.push(url);if(url.endsWith('/hotel_consume_public_room_rate_limit'))return Response.json(true);if(url.includes('/hotel_checkout_sessions?'))return Response.json([]);if(url.endsWith('/hotel_create_quoted_checkout'))return rejected();throw Error('Provider must not be called');},now);
 assert.equal(res.result().status,422);assert.equal(calls.length,4);assert.equal(res.result().data.authorizationUrl,undefined);assert.ok(calls.every(url=>url.startsWith(env.SUPABASE_URL)));
});

test('Unsupported property currency refuses an availability quote with 422',async()=>{
 const res=response();await handlePublicAvailability({method:'GET',query:{...body,guests:'2'}},res,env,async url=>url.endsWith('/hotel_consume_public_room_rate_limit')?Response.json(true):Response.json({code:'22023',message:'Unsupported property currency'},{status:400}),now);
 assert.equal(res.result().status,422);assert.match(res.result().data.error,/hotel currency/);
});
