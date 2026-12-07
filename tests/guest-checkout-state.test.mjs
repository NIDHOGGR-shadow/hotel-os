import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
const source=readFileSync(new URL('../booking.js',import.meta.url),'utf8');
const page=readFileSync(new URL('../book.html',import.meta.url),'utf8');
const room={id:'00000000-0000-4000-8000-000000000001',name:'King room',capacity:2,availableRooms:1,nightlyRateMinor:100000};
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
function harness(execute,stripeEnabled=false){
 const ids={};
 const make=(tag='div')=>({
  tag,children:[],listeners:{},attrs:{},hidden:false,disabled:false,value:'',textContent:'',
  classList:{add(){}},append(...children){this.children.push(...children)},appendChild(child){this.children.push(child)},
  replaceChildren(...children){this.children=children},reportValidity(){return true},scrollIntoView(){},
  setAttribute(k,v){this.attrs[k]=String(v)},addEventListener(k,fn){(this.listeners[k]??=[]).push(fn)},
  querySelectorAll(selector){return this.children.flatMap(n=>[...(selector.split(',').includes(n.tag)?[n]:[]),...n.querySelectorAll(selector)])}
 });
 const get=id=>ids[id]??=make();
 for(const id of ['bookingQuote','summaryRecheck'])get(id).hidden=true;
 get('summaryPrompt').hidden=false;
 const form=get('availabilityForm'),payForm=get('payForm'),rooms=get('availableRooms');
 const date=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const arrival=make('input'),departure=make('input'),guests=make('select');
 arrival.value=date(4);departure.value=date(6);guests.value='2';
 form.append(arrival,departure,guests,make('button'));
 form.elements={namedItem:k=>({checkIn:arrival,checkOut:departure,guests})[k]};
 const payButton=ids.payButton=make('button');
 for(const id of ['guestName','guestEmail','guestPhone']){ids[id]=make('input');payForm.append(ids[id]);}
 ids.guestName.value='Test guest';ids.guestEmail.value='guest@example.invalid';payForm.append(payButton);
 const providerInputs=['paystack','stripe'].map((value,index)=>Object.assign(make('input'),{value,checked:index===0,closest:()=>({dataset:{}})}));
 const document={getElementById:get,createElement:make,querySelectorAll:selector=>selector==='input[name="paymentProvider"]'?providerInputs:[]};
 const location={search:'',redirect:null,assign(url){this.redirect=url}};
 const requests=[],availability=deferred(),checkout=deferred();
 const fetch=async(url,opts={})=>{
  requests.push({url,opts});
  if(url==='/api/paystack-checkout'&&opts.method==='GET')return {ok:true,json:async()=>({checkoutAvailable:true})};
  if(url==='/api/stripe?action=checkout'&&opts.method==='GET')return {ok:true,json:async()=>({checkoutAvailable:stripeEnabled})};
  if(url.startsWith('/api/public-availability?'))return availability.promise;
  if((url==='/api/paystack-checkout'||url==='/api/stripe?action=checkout')&&opts.method==='POST')return checkout.promise;
  throw Error('Unexpected request: '+url);
 };
 const storage=new Map();
 execute({document,window:{},location,fetch,URL,URLSearchParams,AbortSignal,crypto:{randomUUID},sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
 const fire=(node,k)=>Promise.all((node.listeners[k]??[]).map(fn=>fn({preventDefault(){}})));
 const ready=async()=>{for(let i=0;i<10;i++)await Promise.resolve()};
 const search=async()=>{const pending=fire(form,'submit');availability.resolve({ok:true,json:async()=>({rooms:[room]})});await pending;await ready()};
 const select=async()=>fire(rooms.children[0].children[1],'click');
 const posts=()=>requests.filter(r=>r.opts.method==='POST');
 return {ids,form,payForm,rooms,arrival,departure,guests,date,payButton,providerInputs,location,requests,availability,checkout,fire,ready,search,select,posts};
}
const create=()=>harness(globals=>vm.runInNewContext(source,globals));
test('Stay summary follows the selected quote and clears when dates change',async()=>{
 const h=create();await h.ready();await h.search();
 assert.equal(h.ids.bookingQuote.hidden,true);
 await h.select();
 assert.equal(h.ids.bookingQuote.hidden,false);
 assert.equal(h.ids.summaryRoom.textContent,room.name);
 assert.equal(h.ids.summaryArrival.textContent,h.date(4));
 assert.equal(h.ids.summaryDeparture.textContent,h.date(6));
 assert.equal(h.ids.summaryGuests.textContent,'2 guests');
 assert.match(h.ids.summaryRate.textContent,/\/ night$/);
 assert.equal(h.ids.summaryTotal.textContent,h.ids.amount.textContent);
 assert.equal(h.ids.summaryRecheck.hidden,false);
 h.departure.value=h.date(7);await h.fire(h.form,'input');
 assert.equal(h.ids.bookingQuote.hidden,true);
 assert.equal(h.ids.summaryTotal.textContent,'');
 assert.equal(h.ids.summaryRoom.textContent,'');
 assert.equal(h.ids.summaryPrompt.hidden,false);
});
test('Booking summary labels show a quote and a pre-checkout recheck',()=>{
 assert.match(page,/Estimated room total/);
 assert.match(page,/Availability and room rates are checked again before checkout/);
 assert.match(page,/Paystack checkout \(NGN\)/);
 assert.match(page,/Card checkout through Stripe \(NGN\)/);
 assert.doesNotMatch(page,/Paystack for Nigerian guests|Stripe card checkout for international guests/);
});
test('Changing dates invalidates displayed availability and checkout',async()=>{
 const h=create();await h.ready();await h.search();await h.select();
 assert.equal(h.payForm.hidden,false);
 h.departure.value=h.date(7);await h.fire(h.form,'input');
 assert.equal(h.payForm.hidden,true);assert.equal(h.rooms.children.length,0);
 await h.fire(h.payForm,'submit');assert.equal(h.posts().length,0);
});
test('An old availability response cannot restore a changed selection',async()=>{
 const h=create();await h.ready();const pending=h.fire(h.form,'submit');
 h.guests.value='1';await h.fire(h.form,'change');
 h.availability.resolve({ok:true,json:async()=>({rooms:[room]})});await pending;
 assert.equal(h.rooms.children.length,0);assert.equal(h.payForm.hidden,true);
});
test('Checkout rechecks stay details even if a field changed without an event',async()=>{
 const h=create();await h.ready();await h.search();await h.select();
 h.guests.value='1';await h.fire(h.payForm,'submit');
 assert.equal(h.posts().length,0);assert.equal(h.payForm.hidden,true);
});
test('Concurrent checkout submits issue one POST and preserve selected dates',async()=>{
 const h=create();await h.ready();await h.search();await h.select();
 const first=h.fire(h.payForm,'submit');await h.fire(h.payForm,'submit');await h.fire(h.form,'submit');
 assert.equal(h.posts().length,1);assert.equal(h.arrival.disabled,true);assert.equal(h.payButton.disabled,true);
 const body=JSON.parse(h.posts()[0].opts.body);assert.equal(body.roomTypeId,room.id);assert.equal(body.checkOut,h.date(6));
 h.checkout.resolve({ok:true,json:async()=>({authorizationUrl:'https://checkout.paystack.com/abc123'})});await first;
 assert.equal(h.location.redirect,'https://checkout.paystack.com/abc123');
});
test('International card selection uses the Stripe route and accepts only its hosted checkout URL',async()=>{
 const h=harness(globals=>vm.runInNewContext(source,globals),true);await h.ready();
 assert.equal(h.providerInputs[1].disabled,false);h.providerInputs[0].checked=false;h.providerInputs[1].checked=true;await h.fire(h.providerInputs[1],'change');
 await h.search();await h.select();const pending=h.fire(h.payForm,'submit');
 const post=h.posts()[0];assert.equal(post.url,'/api/stripe?action=checkout');
 h.checkout.resolve({ok:true,json:async()=>({provider:'stripe',authorizationUrl:'https://checkout.stripe.com/c/pay/cs_test_Abc123#secure-token'})});await pending;
 assert.equal(h.location.redirect,'https://checkout.stripe.com/c/pay/cs_test_Abc123#secure-token');
});
test('Unconfirmed checkout restores controls and warns before retry',async()=>{
 const h=create();await h.ready();await h.search();await h.select();
 const pending=h.fire(h.payForm,'submit');h.checkout.reject(Error('Connection lost'));await pending;
 assert.equal(h.arrival.disabled,false);assert.equal(h.payButton.disabled,false);
 assert.equal(h.payForm.attrs['aria-busy'],'false');assert.equal(h.location.redirect,null);
 assert.match(h.ids.paymentStatus.children[0].textContent,/Check any existing payment or receipt before starting another booking/);
});

test('B03 retry preserves the client attempt ID and displayed quote',async()=>{
 const h=create();await h.ready();await h.search();await h.select();
 const first=h.fire(h.payForm,'submit');h.checkout.reject(Error('Connection lost'));await first;
 await h.fire(h.payForm,'submit');
 const [a,b]=h.posts().map(p=>JSON.parse(p.opts.body));assert.match(a.checkoutAttemptId,/^[a-f0-9-]{36}$/);assert.equal(a.checkoutAttemptId,b.checkoutAttemptId);assert.equal(a.quotedRateMinor,room.nightlyRateMinor);assert.equal(b.quotedRateMinor,a.quotedRateMinor);
});
test('B04 existing payment recovery presents a local status link without redirecting to a new charge',async()=>{
 const h=create();await h.ready();await h.search();await h.select();
 const pending=h.fire(h.payForm,'submit'),reference='hotel-00000000-0000-4000-8000-000000000005';
 h.checkout.resolve({ok:false,json:async()=>({error:'Check prior payment',reference,recoveryRequired:true})});await pending;
 assert.equal(h.location.redirect,null);assert.equal(h.ids.paymentStatus.children[1].href,'/payment-callback.html?reference='+reference+'&provider=paystack');
 assert.equal(h.ids.paymentStatus.children[3].textContent,'Start a separate booking');
});
