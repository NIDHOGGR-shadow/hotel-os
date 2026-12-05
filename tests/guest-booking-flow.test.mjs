import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {handlePaystackStatus} from '../server/paystack-status.js';

const reference = 'hotel-00000000-0000-4000-8000-000000000010';
const reservationId='00000000-0000-4000-8000-000000000090';
const env = {
  PAYSTACK_SECRET_KEY: 'sk_test_fake',
  HOTEL_PROPERTY_ID: '00000000-0000-4000-8000-000000000001',
  SUPABASE_URL: 'https://sample.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'test-service-secret-xxxxxxxxxxxxxxxxxxxxxxxx'
};
function response() {
  let code = 200, body;
  return {setHeader(){},status(n){code=n;return this;},json(data){body=data;return this;},get(){return {code,body};}};
}
function payment(override = {}) {
  return {status:true,data:{id:123,reference,status:'success',domain:'test',amount:100000,currency:'NGN',paid_at:'2030-10-01T10:00:00Z',...override}};
}
async function verifyPayment({session={status:'verified',amount_minor:100000,currency:'NGN',reservation_id:reservationId},transaction={},bookingStatus='confirmed'}={}) {
  const result=response(),calls=[];
  const request=async (url) => {
    calls.push(String(url));
    if(String(url).includes('api.paystack.co/')) return Response.json(payment(transaction));
    if(String(url).includes('/hotel_checkout_sessions?')) return Response.json(session===null?[]:[{reference,property_id:env.HOTEL_PROPERTY_ID,...session}]);
    if(String(url).includes('/paystack_verified_charges?')) return Response.json([{reference,paystack_transaction_id:'123',amount_minor:100000,currency:'NGN',environment:'test'}]);
    if(String(url).includes('/reservations?')) return Response.json([{id:reservationId,property_id:env.HOTEL_PROPERTY_ID,status:bookingStatus,currency:'NGN',total_minor:100000}]);
    throw Error('Unexpected URL');
  };
  await handlePaystackStatus({method:'GET',query:{reference}},result,env,request);
  return {...result.get(),calls};
}
test('A server-matched verified hotel payment returns an accurate NGN receipt',async()=>{
  const result=await verifyPayment();
  assert.equal(result.code,200);
  assert.equal(result.body.paymentStatus,'verified');
  assert.equal(result.body.bookingConfirmed,true);
  assert.deepEqual(result.body.receipt,{reference,amountMinor:100000,currency:'NGN',paidAt:'2030-10-01T10:00:00Z',reservationId});
  assert.equal(result.calls.length,4);
});
test('Paystack success cannot claim a room when database still processes the booking',async()=>{
  const result=await verifyPayment({session:{status:'initialized',amount_minor:100000,currency:'NGN'}});
  assert.equal(result.body.paymentStatus,'verified');
  assert.equal(result.body.bookingConfirmed,false);
  assert.equal(result.body.receipt.amountMinor,100000);
});
test('A mismatched or unknown database amount never produces a receipt',async()=>{
  for(const session of [{status:'verified',amount_minor:1,currency:'NGN'},
                       {status:'verified',amount_minor:100000,currency:'USD'},null]) {
    const result=await verifyPayment({session});
    assert.equal(result.body.bookingConfirmed,false);
    assert.equal(result.body.receipt,undefined);
  }
});
test('No verified receipt is shown for incomplete payments or reference mismatch',async()=>{
  for(const transaction of [{status:'failed'}, {reference:'hotel-00000000-0000-4000-8000-000000000099'}]) {
    const result=await verifyPayment({transaction});
    assert.equal(result.body.receipt,undefined);
    assert.notEqual(result.body.bookingConfirmed,true);
  }
});
test('Guest shell and callback expose responsive navigation and print only on verified receipt',()=>{
  const css=readFileSync(new URL('../site-shell.css',import.meta.url),'utf8');
  const js=readFileSync(new URL('../site-shell.js',import.meta.url),'utf8');
  const callback=readFileSync(new URL('../payment-callback.html',import.meta.url),'utf8');
  const booking=readFileSync(new URL('../book.html',import.meta.url),'utf8');
  const marketing=readFileSync(new URL('../marketing.js',import.meta.url),'utf8');
  assert.match(css,/max-width:1100px/);
  assert.match(css,/max-width:600px/);
  assert.match(css,/min-width:601px\) and \(max-width:1100px/);
  assert.match(css,/min-width:1101px/);
  assert.match(css,/@media\(max-width:600px\)\{[\s\S]*?mobile-toggle,.masthead \.menu-button\{display:none!important\}/);
  assert.match(css,/@media\(min-width:601px\) and \(max-width:1100px\)\{[\s\S]*?\.hotel-bottom-nav\{display:none!important\}/);
  assert.match(css,/@media\(min-width:601px\) and \(max-width:1100px\)\{[\s\S]*?mobile-toggle,.masthead \.menu-button\{display:inline-flex!important/);
  assert.match(css,/@media\(min-width:1101px\)\{[\s\S]*?\.nav-links,.masthead \.navlinks\{display:flex!important\}/);
  assert.match(js,/matchMedia\('\(min-width: 1101px\)'\)/);
  assert.match(js,/matchMedia\('\(max-width: 600px\)'\)/);
  assert.match(js,/aria-controls',drawer\.id/);
  
  assert.match(css,/hotel-bottom-nav/);
  assert.match(js,/hotel-mobile-drawer/);
  assert.match(js,/aria-expanded/);
  assert.match(js,/localStorage\.setItem/);
  assert.match(marketing,/site-shell\.js/);
  assert.match(booking,/booking-steps/);
  assert.match(callback,/data\.paymentStatus==='verified'/);
  assert.match(callback,/displayReceipt\(data\.receipt,confirmed\)/);
  assert.match(callback,/window\.print\(\)/);
  assert.doesNotMatch(callback,/PAYSTACK_SECRET_KEY/);
  const demo = readFileSync(new URL('../test-purchase.html',import.meta.url),'utf8');
  assert.match(demo,/SAMPLE — NO PAYMENT MADE/);
  assert.match(demo,/No booking created/);
  assert.match(demo,/No payment, no email and no booking/);
  assert.match(demo,/Print sample preview/);
  assert.match(demo,/\$?1,000/);
});

test('R19 payment status route distinguishes historical payment from cancelled reservation',async()=>{
 const result=await verifyPayment({bookingStatus:'cancelled'});
 assert.equal(result.code,200);assert.equal(result.body.bookingConfirmed,false);assert.equal(result.body.bookingStatus,'cancelled');assert.ok(result.body.receipt);assert.equal(result.body.receipt.qr,undefined);
});
