import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {randomUUID} from 'node:crypto';
const source=readFileSync(new URL('../booking.js',import.meta.url),'utf8');
const room={id:'00000000-0000-4000-8000-000000000001',name:'King room',capacity:2,availableRooms:1,nightlyRateMinor:100000};
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
function harness(execute,stripeEnabled=false,paystackEnabled=true,query="",metadataOverride=undefined,catalogFixture=null,providerCurrencyFixture=null){
 const ids={};
 let focused;
 const make=(tag='div')=>({
  tag,children:[],listeners:{},attrs:{},hidden:false,disabled:false,value:'',textContent:'',
  classList:{add(){},remove(){}},append(...children){this.children.push(...children)},appendChild(child){this.children.push(child)},
  replaceChildren(...children){this.children=children},reportValidity(){return true},scrollIntoView(){},focus(){focused=this},
  setAttribute(k,v){this.attrs[k]=String(v)},removeAttribute(k){delete this.attrs[k];if(k==='src')delete this.src;},getAttribute(k){return this.attrs[k]??null},removeEventListener(k,fn){this.listeners[k]=(this.listeners[k]||[]).filter(v=>v!==fn)},addEventListener(k,fn){(this.listeners[k]??=[]).push(fn)},
  querySelectorAll(selector){return this.children.flatMap(n=>[...(selector.split(',').includes(n.tag)?[n]:[]),...n.querySelectorAll(selector)])}
 });
 const get=id=>ids[id]??=make();
 const form=get('availabilityForm'),payForm=get('payForm'),rooms=get('availableRooms');
 const date=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
 const arrival=make('input'),departure=make('input'),guests=make('select');
 arrival.value=date(4);departure.value=date(6);guests.value='2';
 form.append(arrival,departure,guests,make('button'));
 form.elements={namedItem:k=>({checkIn:arrival,checkOut:departure,guests})[k]};
 const payButton=ids.payButton=make('button');
 for(const id of ['guestName','guestEmail','guestPhone']){ids[id]=make('input');payForm.append(ids[id]);}
 ids.guestName.value='Test guest';ids.guestEmail.value='guest@example.invalid';payForm.append(payButton);
 const providerInputs=['paystack','stripe'].map((value,index)=>{const label={dataset:{},hidden:false};return Object.assign(make('input'),{value,checked:index===0,closest:()=>label});});
 const document={body:make('body'),get activeElement(){return focused??this.body},getElementById:get,createElement:make,querySelectorAll:selector=>selector==='input[name="paymentProvider"]'?providerInputs:[]};
 const location={search:query,redirect:null,assign(url){this.redirect=url}};
 const windowEvents={};
 let automaticSearch;
 form.requestSubmit=()=>{automaticSearch=Promise.all((form.listeners.submit??[]).map(fn=>fn({preventDefault(){}})));};
 const requests=[],availability=deferred(),checkout=deferred();
 const fetch=async(url,opts={})=>{
  requests.push({url,opts});
  if(url==='/api/paystack-checkout'&&opts.method==='GET')return {ok:true,json:async()=>({checkoutAvailable:paystackEnabled,...(providerCurrencyFixture?{currencies:providerCurrencyFixture.paystack}:{})})};
  if(url==='/api/stripe?action=checkout'&&opts.method==='GET')return {ok:true,json:async()=>({checkoutAvailable:stripeEnabled,...(providerCurrencyFixture?{currencies:providerCurrencyFixture.stripe}:{})})};
  if(url.startsWith('/api/public-availability?'))return availability.promise;
  if((url==='/api/paystack-checkout'||url==='/api/stripe?action=checkout')&&opts.method==='POST')return checkout.promise;
  throw Error('Unexpected request: '+url);
 };
 const storage=new Map();
 let metadata=metadataOverride===undefined?{propertyId:'00000000-0000-4000-8000-000000000009',currency:'NGN',today:date(0),timeZone:'Africa/Lagos'}:metadataOverride;
 execute({document,window:{HotelPropertyUI:{bookingContext:()=>metadata,catalogData:catalogFixture?.data},HotelCatalogUI:catalogFixture?.ui,addEventListener:(name,fn)=>{windowEvents[name]=fn;}},location,fetch,URL,URLSearchParams,AbortSignal,crypto:{randomUUID},sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}});
 const fire=(node,k)=>Promise.all((node.listeners[k]??[]).map(fn=>fn({preventDefault(){}})));
 const ready=async()=>{for(let i=0;i<10;i++)await Promise.resolve()};
 const search=async()=>{const pending=fire(form,'submit');availability.resolve({ok:true,json:async()=>({rooms:[room]})});await pending;await ready()};
 const select=async()=>{const button=rooms.children[0].querySelectorAll('button')[0];assert.ok(button,'Room booking action is present');return fire(button,'click');};
 const posts=()=>requests.filter(r=>r.opts.method==='POST');
 return {document,ids,form,payForm,rooms,arrival,departure,guests,date,payButton,providerInputs,location,requests,availability,checkout,fire,ready,search,select,posts,windowEvents,automaticSearch,setMetadata(value){metadata=value;}};
}
const create=()=>harness(globals=>vm.runInNewContext(source,globals));
test('Changing dates invalidates displayed availability and checkout',async()=>{
 const h=create();await h.ready();await h.search();await h.select();
 assert.equal(h.payForm.hidden,false);
 assert.equal(h.document.activeElement,h.ids.selectedRoom);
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
test('Card selection uses the Stripe route and accepts only its hosted checkout URL',async()=>{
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

 test('Availability pending state ignores duplicate requests and clears when the request settles',async()=>{
  const h=create();await h.ready();
  const pending=h.fire(h.form,'submit');await h.fire(h.form,'submit');
  assert.equal(h.requests.filter(r=>r.url.startsWith('/api/public-availability?')).length,1);
  assert.equal(h.rooms.attrs['aria-busy'],'true');
  assert.match(h.ids.availabilityStatus.children[0].className,/stay-signal/);
  h.availability.resolve({ok:true,json:async()=>({rooms:[room]})});await pending;
  assert.equal(h.rooms.attrs['aria-busy'],'false');
  assert.doesNotMatch(h.ids.availabilityStatus.children[0].className,/stay-signal/);
 });
 test('Availability failure clears pending state and displays a recoverable error',async()=>{
  const h=create();await h.ready();const pending=h.fire(h.form,'submit');
  h.availability.reject(Error('Network error'));await pending;
  assert.equal(h.rooms.attrs['aria-busy'],'false');
  assert.match(h.ids.availabilityStatus.children[0].textContent,/Please try again/);
  assert.equal(h.rooms.children.length,0);assert.equal(h.posts().length,0);
 });
 test('Invalidating availability immediately clears busy and ignores the stale response',async()=>{
  const h=create();await h.ready();const pending=h.fire(h.form,'submit');
  h.guests.value='1';await h.fire(h.form,'change');
  assert.equal(h.rooms.attrs['aria-busy'],'false');
  h.availability.resolve({ok:true,json:async()=>({rooms:[room]})});await pending;
  assert.equal(h.rooms.children.length,0);assert.equal(h.rooms.attrs['aria-busy'],'false');
 });

test('A selected room shows the total immediately and changed dates show an estimate',async()=>{
 const h=create();await h.ready();await h.search();
 assert.equal(h.ids.bookingQuote.hidden,true);
 await h.select();
 assert.equal(h.ids.bookingQuote.hidden,false);
 assert.equal(h.ids.summaryRoom.textContent,room.name);
 assert.equal(h.ids.summaryArrival.textContent,h.date(4));
 assert.equal(h.ids.summaryDeparture.textContent,h.date(6));
 assert.equal(h.ids.summaryGuests.textContent,'2 guests');
 assert.equal(h.ids.summaryTotal.textContent,h.ids.amount.textContent);
 h.departure.value=h.date(7);await h.fire(h.form,'input');
 assert.equal(h.ids.bookingQuote.hidden,false);
 assert.equal(h.ids.summaryTotal.textContent,new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(room.nightlyRateMinor*3/100));
 assert.match(h.ids.summaryRecheck.textContent,/Estimate only/);
 assert.equal(h.payForm.hidden,true);
});

for(const paystack of [false,true])for(const stripe of [false,true])test(`Provider visibility follows actual readiness: paystack=${paystack}, stripe=${stripe}`,async()=>{
 const h=harness(globals=>vm.runInNewContext(source,globals),stripe,paystack);await h.ready();await h.search();await h.select();
 assert.equal(h.providerInputs[0].closest('label').hidden,!paystack);
 assert.equal(h.providerInputs[1].closest('label').hidden,!stripe);
 assert.equal(h.providerInputs[0].disabled,!paystack);assert.equal(h.providerInputs[1].disabled,!stripe);
 assert.equal(h.ids.paymentProviderChoice.hidden,!(paystack&&stripe));
 assert.equal(h.ids.guestContactFields.hidden,!(paystack||stripe));
 assert.equal(h.payButton.hidden,!(paystack||stripe));
 assert.equal(h.payButton.disabled,!(paystack||stripe));
 assert.equal(h.ids.checkoutAlternative.hidden,paystack||stripe);
 if(!paystack&&!stripe){await h.fire(h.payForm,'submit');assert.equal(h.posts().length,0);}
});

test('Malformed or duplicate availability rows never create selectable rooms',async()=>{
 for(const rows of [[{...room,nightlyRateMinor:-1}],[{...room,id:'invalid'}],[room,{...room}],[{...room,nightlyRateMinor:Number.MAX_SAFE_INTEGER}],[{...room,availableRooms:-1}]]){
  const h=create();await h.ready();const pending=h.fire(h.form,'submit');h.availability.resolve({ok:true,json:async()=>({rooms:rows})});await pending;
  assert.equal(h.rooms.children.length,0);assert.equal(h.payForm.hidden,true);assert.match(h.ids.availabilityStatus.children[0].textContent,/Could not reach/);assert.equal(h.posts().length,0);
 }
});


test('Forwarded valid dates automatically perform only a read-only availability search',async()=>{
 const arrival=new Date(Date.now()+4*86400000).toISOString().slice(0,10),departure=new Date(Date.now()+6*86400000).toISOString().slice(0,10);
 const h=harness(globals=>vm.runInNewContext(source,globals),false,true,'?checkIn='+arrival+'&checkOut='+departure+'&guests=2');
 assert.ok(h.automaticSearch);assert.equal(h.requests.filter(r=>r.url.startsWith('/api/public-availability?')).length,1);
 h.availability.resolve({ok:true,json:async()=>({rooms:[room]})});await h.automaticSearch;await h.ready();
 assert.equal(h.posts().length,0);assert.equal(h.payForm.hidden,true);assert.equal(h.rooms.children.length,1);
});
test('Returning from checkout restores controls, clears the old quote and retains the attempt identity',async()=>{
 const h=create();await h.ready();await h.search();await h.select();const pending=h.fire(h.payForm,'submit');
 const first=JSON.parse(h.posts()[0].opts.body).checkoutAttemptId;
 h.checkout.resolve({ok:true,json:async()=>({authorizationUrl:'https://checkout.paystack.com/abc123'})});await pending;
 assert.equal(h.arrival.disabled,true);h.windowEvents.pageshow({persisted:true});await h.ready();
 assert.equal(h.arrival.disabled,false);assert.equal(h.payForm.hidden,true);assert.equal(h.rooms.children.length,0);assert.equal(h.posts().length,1);
 assert.match(h.ids.availabilityStatus.children[0].textContent,/Check any existing payment/);
 await h.search();await h.select();await h.fire(h.payForm,'submit');assert.equal(JSON.parse(h.posts()[1].opts.body).checkoutAttemptId,first);
});
test('An outstanding checkout response cannot redirect a restored tab',async()=>{
 const h=create();await h.ready();await h.search();await h.select();const pending=h.fire(h.payForm,'submit');
 h.windowEvents.pageshow({persisted:true});h.checkout.resolve({ok:true,json:async()=>({authorizationUrl:'https://checkout.paystack.com/abc123'})});await pending;
 assert.equal(h.location.redirect,null);assert.equal(h.posts().length,1);assert.equal(h.payForm.hidden,true);
});


test('Booking departure bounds follow arrival and permit no more than 30 nights',async()=>{
 const h=create();await h.ready();assert.equal(h.departure.min,h.date(5));assert.equal(h.departure.max,h.date(34));
 h.arrival.value=h.date(10);await h.fire(h.arrival,'change');assert.equal(h.departure.min,h.date(11));assert.equal(h.departure.max,h.date(40));assert.equal(h.departure.value,h.date(11));
 h.departure.value=h.date(15);h.arrival.value=h.date(12);await h.fire(h.arrival,'change');assert.equal(h.departure.value,h.date(15));
 assert.equal(h.posts().length,0);
});
test('Forwarded reversed dates are not silently repaired or searched',async()=>{
 const start=new Date(Date.now()+8*86400000).toISOString().slice(0,10),end=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
 const h=harness(globals=>vm.runInNewContext(source,globals),false,true,'?checkIn='+start+'&checkOut='+end+'&guests=2');await h.ready();
 assert.equal(h.departure.value,end);assert.equal(h.departure.min,h.date(9));assert.equal(h.automaticSearch,undefined);assert.equal(h.requests.filter(r=>r.url.startsWith('/api/public-availability?')).length,0);assert.equal(h.posts().length,0);
});

for(const metadata of [null,{propertyId:'00000000-0000-4000-8000-000000000009',currency:'GBP',today:'2030-01-01',timeZone:'Africa/Lagos'}])test('Unverified or unsupported currency cannot create an online quote or checkout: '+(metadata?.currency||'missing'),async()=>{
 const h=harness(globals=>vm.runInNewContext(source,globals),true,true,'',metadata);await h.ready();await h.fire(h.form,'submit');await h.fire(h.payForm,'submit');
 assert.equal(h.requests.filter(r=>r.url.startsWith('/api/public-availability?')).length,0);assert.equal(h.posts().length,0);assert.equal(h.rooms.children.length,0);assert.equal(h.payButton.disabled,true);assert.match(h.ids.availabilityStatus.children[0].textContent,/configuration|currency/);
});
test('Changed or unavailable hotel metadata invalidates selected quote and disables checkout',async()=>{
 const h=create();await h.ready();await h.search();await h.select();assert.equal(h.payButton.disabled,false);
 h.setMetadata(null);h.windowEvents['hotel:property-unavailable']();await h.fire(h.payForm,'submit');assert.equal(h.payForm.hidden,true);assert.equal(h.rooms.children.length,0);assert.equal(h.payButton.disabled,true);assert.equal(h.posts().length,0);
});
test('A property switch cannot resurrect an in-flight quote or post checkout',async()=>{
 const h=create();await h.ready();const pending=h.fire(h.form,'submit');h.setMetadata({propertyId:'00000000-0000-4000-8000-000000000010',currency:'NGN',today:h.date(0),timeZone:'Africa/Lagos'});h.windowEvents['hotel:property-updated']();h.availability.resolve({ok:true,json:async()=>({rooms:[room]})});await pending;assert.equal(h.rooms.children.length,0);assert.equal(h.posts().length,0);
});

// Hotel-local bounds and quote validation must consume the same authoritative context.
test('Hotel date limits stay unset until authoritative metadata arrives',async()=>{
 const h=harness(globals=>vm.runInNewContext(source,globals),false,true,'',null);await h.ready();
 assert.equal(h.arrival.min,'');assert.equal(h.departure.min,'');assert.equal(h.departure.max,'');
 h.setMetadata({propertyId:'00000000-0000-4000-8000-000000000009',currency:'NGN',today:h.date(2),timeZone:'Pacific/Kiritimati'});
 h.windowEvents['hotel:property-updated']();assert.equal(h.arrival.min,h.date(2));assert.equal(h.departure.min,h.date(5));
 h.setMetadata(null);h.windowEvents['hotel:property-unavailable']();
 assert.equal(h.arrival.min,'');assert.equal(h.departure.min,'');assert.equal(h.departure.max,'');assert.equal(h.payButton.disabled,true);
 assert.equal(h.posts().length,0);
});

test('Room cards show only property-matched published photos and keep the quote selectable',async()=>{
 const propertyId='00000000-0000-4000-8000-000000000009';
 const sourceUi=readFileSync(new URL('../public-catalog-ui.js',import.meta.url),'utf8');
 const context={window:{},URL,Intl};vm.runInNewContext(sourceUi,context);
 const image='https://hotel.supabase.co/storage/v1/object/public/hotel-media/'+propertyId+'/room-types/'+room.id+'/00000000-0000-4000-8000-000000000003.jpg';
 for(const [property,url,expected] of [[propertyId,image,true],[propertyId,'https://untrusted.example/photo.jpg',false],['00000000-0000-4000-8000-000000000010',image,false]]){
  const h=harness(globals=>vm.runInNewContext(source,globals),false,true,'',undefined,{data:{propertyId:property,roomTypes:[{id:room.id,imageUrl:url}]},ui:context.window.HotelCatalogUI});
  await h.search();const card=h.rooms.children[0];assert.ok(card);
  assert.equal(card.querySelectorAll('img').length,expected?1:0);
  if(expected)assert.equal(card.querySelectorAll('img')[0].src,image);
  const book=card.querySelectorAll('button')[0];assert.equal(book.textContent,'Book now');assert.equal(book.disabled,false);
  await h.select();assert.equal(h.payForm.hidden,false);assert.equal(h.ids.summaryTotal.textContent,h.ids.amount.textContent);assert.equal(h.posts().length,0);
 }
});

test('USD booking shows the nightly calculation and blocks a mismatched checkout amount',async()=>{
 const h=harness(globals=>vm.runInNewContext(source,globals),true,true,'',{
  propertyId:'00000000-0000-4000-8000-000000000009',currency:'USD',
  today:new Date().toISOString().slice(0,10),timeZone:'Africa/Lagos'
 });
 await h.ready();
 const search=h.fire(h.form,'submit');
 h.availability.resolve({ok:true,json:async()=>({currency:'USD',rooms:[{...room,nightlyRateMinor:50000}]})});
 await search;
 await h.select();
 assert.equal(h.ids.summaryRate.textContent,'$500.00 × 2 nights');
 assert.equal(h.ids.summaryTotal.textContent,'$1,000.00');
 assert.equal(h.providerInputs[1].disabled,true);
 const payment=h.fire(h.payForm,'submit');
 const [post]=h.posts();
 assert.equal(JSON.parse(post.opts.body).quotedCurrency,'USD');
 h.checkout.resolve({ok:true,json:async()=>({authorizationUrl:'https://checkout.paystack.com/secure123',currency:'USD',amountMinor:50000})});
 await payment;
 assert.equal(h.location.redirect,null);
});

test('Changing country within the same currency invalidates the quote and refreshes the displayed total',async()=>{
 const context={propertyId:'00000000-0000-4000-8000-000000000009',currency:'USD',market:'GB',
  today:new Date().toISOString().slice(0,10),timeZone:'Africa/Lagos'};
 const h=harness(globals=>vm.runInNewContext(source,globals),true,true,'',context,null,{paystack:['NGN','USD'],stripe:['NGN']});
 await h.ready();
 const search=h.fire(h.form,'submit');
 assert.match(h.requests.find(r=>r.url.startsWith('/api/public-availability?')).url,/market=GB/);
 h.availability.resolve({ok:true,json:async()=>({market:'GB',currency:'USD',rooms:[{...room,nightlyRateMinor:30000}]})});
 await search;
 await h.select();
 assert.equal(h.ids.summaryTotal.textContent,'$600.00');
 assert.equal(h.providerInputs[1].disabled,true);
 h.setMetadata({...context,market:'US'});
 h.windowEvents['hotel:property-updated']();
 assert.equal(h.payForm.hidden,true);
 assert.equal(h.rooms.children.length,0);
 await h.fire(h.payForm,'submit');
 assert.equal(h.posts().length,0);
});
