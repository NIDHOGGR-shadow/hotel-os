import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../guest-receipts.js',import.meta.url),'utf8');
const callback=readFileSync(new URL('../payment-callback.html',import.meta.url),'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
const ref='hotel-12345678-1234-1234-1234-123456789abc';
const receipt={reference:ref,currency:'NGN',amountMinor:150025};
function harness(provider='stripe',response={paymentStatus:'pending'}){
 const storage=new Map(),nodes=new Map(),calls=[];
 const node=id=>{if(!nodes.has(id))nodes.set(id,{hidden:false,disabled:false,dataset:{},textContent:'',listeners:{},addEventListener(k,fn){this.listeners[k]=fn},removeAttribute(k){delete this[k]},focus(){}});return nodes.get(id)};
 const document={getElementById:node,querySelector:node,body:{}};
 const context=vm.createContext({window:{},document,URLSearchParams,AbortSignal,Intl,Date,location:{search:'?reference='+ref+'&provider='+provider},localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},fetch:async(url,options)=>{calls.push({url,options});return {ok:true,json:async()=>response}}});
 vm.runInContext(source,context);
 return {context,api:context.window.HotelReceipts,node,calls,storage};
}
test('Stripe and Paystack status and callback URLs preserve provider and reference',()=>{
 const {api}=harness();
 for(const provider of ['stripe','paystack']){
  const url=new URL(api.statusUrl(ref,provider,true),'https://hotel.example');
  assert.equal(url.pathname,provider==='stripe'?'/api/stripe':'/api/payment-status');
  assert.equal(url.searchParams.get('action'),provider==='stripe'?'status':null);
  assert.equal(url.searchParams.get('reference'),ref);
  assert.equal(url.searchParams.get('qr'),'1');
  assert.equal(new URL(api.callbackUrl(ref,provider),'https://hotel.example').searchParams.get('provider'),provider);
 }
 assert.throws(()=>api.statusUrl(ref,'unknown'));
 assert.throws(()=>api.statusUrl('bad','stripe'));
});
test('verified device receipt remembers Stripe, rejects mismatched or unverified receipt data',()=>{
 const {api}=harness();
 assert.equal(api.saveVerified({paymentStatus:'pending',receipt},ref,'stripe'),null);
 assert.equal(api.saveVerified({paymentStatus:'verified',receipt:{...receipt,reference:'wrong'}},ref,'stripe'),null);
 assert.equal(api.saveVerified({paymentStatus:'verified',receipt:{...receipt,currency:'USD'}},ref,'stripe'),null);
 assert.equal(api.saveVerified({paymentStatus:'verified',receipt,bookingConfirmed:true},ref,'stripe').provider,'stripe');
 assert.equal(api.list()[0].provider,'stripe');
 assert.equal(api.providerFor(undefined),'paystack');
});
for(const provider of ['stripe','paystack'])test('actual callback script uses correct status route for '+provider,async()=>{
 const {context,calls,node}=harness(provider,{paymentStatus:'manual_review'});
 vm.runInContext(callback,context);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(calls.length,1);
 const url=new URL(calls[0].url,'https://hotel.example');
 assert.equal(url.pathname,provider==='stripe'?'/api/stripe':'/api/payment-status');
 assert.equal(url.searchParams.get('action'),provider==='stripe'?'status':null);
 assert.equal(url.searchParams.get('reference'),ref);
 assert.equal(url.searchParams.get('qr'),'1');
 assert.equal(calls[0].options.method??'GET','GET');
 assert.match(node('heading').textContent,/staff review/);
 assert.equal(node('receipt').hidden,true);
 assert.equal(node('again').disabled,false);
});
test('actual verified Stripe callback retains provider for saved recovery',async()=>{
 const {context,api,node}=harness('stripe',{paymentStatus:'verified',bookingConfirmed:true,receipt});
 vm.runInContext(callback,context);
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(node('receipt').hidden,false);
 assert.equal(node('myStay').hidden,false);
 assert.equal(api.list()[0].provider,'stripe');
 assert.equal(node('symbol').dataset.busy,'false');
});

test('verified room callback keeps reservation and printable receipt when QR rendering is unavailable',async()=>{
 const {context,node,api}=harness('paystack',{paymentStatus:'verified',bookingConfirmed:true,receipt:{...receipt,qrStatus:'unavailable'}});
 vm.runInContext(callback,context);await new Promise(resolve=>setImmediate(resolve));
 assert.equal(node('receipt').hidden,false);assert.equal(node('print').hidden,false);assert.equal(node('myStay').hidden,false);
 assert.equal(node('roomReceiptQr').hidden,true);assert.equal(node('roomReceiptQr').src,undefined);assert.equal(node('roomReceiptQrHelp').hidden,false);
 assert.equal(api.list()[0].reference,ref);
});
