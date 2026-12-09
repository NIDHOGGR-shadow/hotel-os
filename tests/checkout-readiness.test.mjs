import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {handlePaystackCheckout} from '../server/public-booking.js';

const property='00000000-0000-4000-8000-000000000001';
const base={
 SUPABASE_URL:'https://demo.supabase.co',
 SUPABASE_SECRET_KEY:'sb_secret_abcdefgh0123456789abcdefgh',
 HOTEL_PROPERTY_ID:property,
 HOTEL_PAYMENTS_ENABLED:'true',
 PAYSTACK_SECRET_KEY:'sk_test_samplevalidkey',
 HOTEL_PUBLIC_BASE_URL:'https://staging.example',
 VERCEL_ENV:'preview'
};
function response(){
 let code=200,body,allow=null;
 return {setHeader(k,v){if(k==='Allow')allow=v;},status(n){code=n;return this;},
 json(v){body=v;return this},value(){return {code,body,allow}}};
}
async function readiness(env){
 const calls=[],res=response();
 await handlePaystackCheckout({method:'GET'},res,env,async()=>{
  calls.push(1);throw Error('GET must never contact a provider');
 });
 assert.equal(calls.length,0);
 assert.equal(res.value().code,200);
 assert.equal(typeof res.value().body.checkoutAvailable,'boolean');
 assert.equal(typeof res.value().body.message,'string');
 assert.doesNotMatch(JSON.stringify(res.value().body),/sk_(test|live)_|sb_secret_|service_role|PAYSTACK_/);
 return res.value().body.checkoutAvailable;
}
test('Read-only guest checkout readiness requires configured backend and explicit flags',async()=>{
 assert.equal(await readiness(base),true,'Preview test checkout can be developed without live money');
 assert.equal(await readiness({...base,HOTEL_PAYMENTS_ENABLED:'false'}),false);
 assert.equal(await readiness({...base,SUPABASE_SECRET_KEY:undefined}),false);
 assert.equal(await readiness({...base,HOTEL_PROPERTY_ID:undefined}),false);
 assert.equal(await readiness({...base,PAYSTACK_SECRET_KEY:undefined}),false);
});
test('A genuine production property requires both live Paystack and human verification',async()=>{
 assert.equal(await readiness({...base,VERCEL_ENV:'production'}),false,'Test keys must fail');
 assert.equal(await readiness({...base,VERCEL_ENV:'production',PAYSTACK_SECRET_KEY:'sk_live_samplevalidkey'}),false,
  'Unverified generic properties must not accept money');
 assert.equal(await readiness({...base,VERCEL_ENV:'production',PAYSTACK_SECRET_KEY:'sk_live_samplevalidkey',
   HOTEL_REAL_PROPERTY_VERIFIED:'true'}),true);
});
test('Production refuses an unverified property without creating a room hold',async()=>{
 const res=response(),calls=[];
 await handlePaystackCheckout({method:'POST',body:{}},res,{
  ...base,VERCEL_ENV:'production',PAYSTACK_SECRET_KEY:'sk_live_samplevalidkey'
 },async()=>{calls.push(1);throw Error('No backend call');});
 assert.equal(res.value().code,503);
 assert.equal(calls.length,0);
 assert.match(res.value().body.error,/not ready/i);
});
test('No unsupported methods and no fallback to secret disclosure',async()=>{
 const res=response();
 await handlePaystackCheckout({method:'PATCH'},res,base,async()=>{throw Error('No network');});
 assert.equal(res.value().code,405);
 assert.equal(res.value().allow,'GET, POST');
});
test('Guest booking page exposes the payment state before requesting contact details',()=>{
 const html=readFileSync(new URL('../book.html',import.meta.url),'utf8');
 const js=readFileSync(new URL('../booking.js',import.meta.url),'utf8');
 assert.match(html,/id="checkoutReadinessStatus"/);
 assert.match(html,/id="guestContactFields" hidden/);
 assert.match(html,/id="checkoutAlternative"/);
 assert.match(html,/id="payButton" type="submit" disabled/);
 assert.match(js,/\['paystack','\/api\/paystack-checkout'\]/);
 assert.match(js,/\['stripe','\/api\/stripe\?action=checkout'\]/);
 assert.match(js,/guestFields\.hidden=enabled\.length===0/);
 assert.match(js,/payButton\.disabled=!chosen\|\|checkoutInFlight/);
 assert.match(js,/providerChoice\.hidden=enabled\.length<2/);
 assert.match(js,/label\.hidden=!available/);
 assert.match(js,/payButton\.hidden=enabled\.length===0/);
 assert.match(js,/form\.elements\.namedItem\('checkIn'\)/);
 assert.doesNotMatch(js,/localStorage\.setItem/);
 execFileSync(process.execPath,['--check',new URL('../booking.js',import.meta.url).pathname]);
});

test('B04 preview and development fail closed without an explicit non-production callback',async()=>{
 for(const VERCEL_ENV of ['preview','development']){
  for(const HOTEL_PUBLIC_BASE_URL of [undefined,'','https://hotel-os-livid.vercel.app','https://hotel-os-livid.vercel.app.','https://production.example']){
   const env={...base,VERCEL_ENV,HOTEL_PUBLIC_BASE_URL,VERCEL_PROJECT_PRODUCTION_URL:'production.example'};
   assert.equal(await readiness(env),false);
   const calls=[],res=response();
   await handlePaystackCheckout({method:'POST',body:{}},res,env,async()=>{calls.push(1);throw Error('No external calls allowed');});
   assert.equal(res.value().code,503);
   assert.equal(calls.length,0);
  }
  assert.equal(await readiness({...base,VERCEL_ENV}),true);
 }
});
test('B03 live room checkout rejects legacy requests before any hold or provider call',async()=>{
 const env={...base,VERCEL_ENV:'production',PAYSTACK_SECRET_KEY:'sk_live_fixture',HOTEL_REAL_PROPERTY_VERIFIED:'true'};
 const body={checkIn:'2030-11-13',checkOut:'2030-11-15',guests:1,roomTypeId:'00000000-0000-4000-8000-000000000002',guestName:'Synthetic Guest',guestEmail:'guest@example.invalid'};
 const calls=[],res=response();
 await handlePaystackCheckout({method:'POST',body},res,env,async()=>{calls.push(1);throw Error('No external calls allowed');},Date.parse('2030-11-12T12:00:00Z'));
 assert.equal(res.value().code,422);
 assert.equal(res.value().body.authorizationUrl,undefined);
 assert.equal(calls.length,0);
});
