'use strict';

// Guest booking: live inventory can be browsed without an enabled payment gateway.
// No guest contact details are requested until the server is configured to begin checkout.
const form=document.getElementById('availabilityForm');
const results=document.getElementById('availableRooms');
const status=document.getElementById('availabilityStatus');
const payForm=document.getElementById('payForm');
const payStatus=document.getElementById('paymentStatus');
const payButton=document.getElementById('payButton');
const guestFields=document.getElementById('guestContactFields');
const readinessStatus=document.getElementById('checkoutReadinessStatus');
const alternative=document.getElementById('checkoutAlternative');
const providerAvailability=document.getElementById('providerAvailability');
const providerChoice=document.getElementById('paymentProviderChoice');
const readinessRetry=document.getElementById('checkoutReadinessRetry');
const providerInputs=[...document.querySelectorAll('input[name="paymentProvider"]')];
const checkInInput=form.elements.namedItem('checkIn');
const checkOutInput=form.elements.namedItem('checkOut');
const guestsInput=form.elements.namedItem('guests');
const bookingContext=()=>window.HotelPropertyUI?.bookingContext?.()||null;
const canQuote=()=>['NGN','USD'].includes(bookingContext()?.currency);
const money=(minor,currency)=>new Intl.NumberFormat(currency==='USD'?'en-US':'en-NG',{style:'currency',currency}).format(minor/100);
let selected=null;
let lastRoomQuote=null;
let selectedQuery=null;
const providerReady={paystack:false,stripe:false};
const providerCurrencies={paystack:null,stripe:null};
const providerCanPay=(provider,context)=>providerReady[provider]===true&&!!context&&
 (context.market?providerCurrencies[provider]?.includes(context.currency)===true:context.currency!=='USD'||provider==='paystack');
let readinessChecked=false;
let readinessInFlight=false;
let requestNumber=0;
let availabilityInFlight=false;
let checkoutInFlight=false;
let checkoutGeneration=0;
let restoreCheckoutControls=null;
let activeAttemptId=null;
const attemptStorageKey='hotel-os.room-checkout-attempt.v1';
const attemptPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
// The summary reflects only the room quote for the current search. Never a payment receipt.
function renderQuoteSummary(room=null,query=null,estimate=false){
 const quote=document.getElementById('bookingQuote');
 if(!quote)return;
 const visible=!!(room&&query);
 quote.hidden=!visible;
 document.getElementById('summaryPrompt').hidden=visible;
 const recheck=document.getElementById('summaryRecheck');
 recheck.hidden=!visible;
 recheck.textContent=estimate?'Estimate only. Check availability again for the updated rate.':'Rates rechecked before payment.';
 const values={summaryRoom:visible?room.name:'',summaryArrival:visible?query.checkIn:'',summaryDeparture:visible?query.checkOut:'',summaryGuests:visible?String(query.guests)+' guest'+(query.guests===1?'':'s'):'',summaryRate:visible?money(room.nightlyRateMinor,query.currency)+' × '+query.nights+' night'+(query.nights===1?'':'s'):'',summaryTotal:visible?money(room.nightlyRateMinor*query.nights,query.currency):''};
 for(const [id,value] of Object.entries(values))document.getElementById(id).textContent=value;
}
function setBookingStep(current){
 for(const step of ['Dates','Room','Checkout']){
  const item=document.getElementById('bookingStep'+step);
  item?.setAttribute('aria-current',step===current?'step':'false');
 }
}
function checkoutAttemptId(){
 if(activeAttemptId)return activeAttemptId;
 try{const saved=sessionStorage.getItem(attemptStorageKey);if(attemptPattern.test(saved||''))activeAttemptId=saved;}catch{}
 if(!activeAttemptId)activeAttemptId=crypto.randomUUID();
 try{sessionStorage.setItem(attemptStorageKey,activeAttemptId);}catch{}
 return activeAttemptId;
}
function showCheckoutRecovery(reference,provider='paystack'){
 if(!/^hotel-[a-f0-9-]{36}$/.test(reference||''))return;
 const link=document.createElement('a');link.href='/payment-callback.html?reference='+encodeURIComponent(reference)+'&provider='+encodeURIComponent(provider);link.textContent='Check previous payment';
 const message=document.createElement('p');message.textContent='Only start a separate booking after checking the previous payment. This does not cancel an earlier reservation or payment.';
 const button=document.createElement('button');button.type='button';button.className='button';button.textContent='Start a separate booking';
 button.addEventListener('click',()=>{if(checkoutInFlight)return;activeAttemptId=null;try{sessionStorage.removeItem(attemptStorageKey);}catch{}note(payStatus,'Separate booking selected. Review the stay and submit checkout again.');});
 payStatus.append(link,message,button);
}

function note(target,message,error=false,pending=false){
 target.replaceChildren();
 const div=document.createElement('div');
 div.className='note'+(error?' error':'')+(pending?' stay-signal':'');
 div.textContent=message;
 target.appendChild(div);
}

function trustedStripeCheckoutUrl(value){
 try{const url=new URL(value);return url.origin==='https://checkout.stripe.com'&&!url.username&&!url.password&&
  /^\/c\/pay\/[A-Za-z0-9_-]+$/.test(url.pathname)&&url.search.length<2048&&url.hash.length<4096;}catch{return false;}
}

function dateNumber(value){
 if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return NaN;
 const date=Date.parse(value+'T00:00:00Z');
 return Number.isFinite(date)&&new Date(date).toISOString().slice(0,10)===value?date:NaN;
}

function validateAvailability(data,query){
 if(!Array.isArray(data?.rooms)||data.rooms.length>100)return false;
 const ids=new Set(),uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 for(const room of data.rooms){
  if(!room||!uuid.test(room.id||'')||ids.has(room.id.toLowerCase())||typeof room.name!=='string'||!room.name.trim()||room.name.trim().length>140||!Number.isSafeInteger(room.capacity)||room.capacity<1||room.capacity>30||!Number.isSafeInteger(room.availableRooms)||room.availableRooms<0||!Number.isSafeInteger(room.nightlyRateMinor)||room.nightlyRateMinor<=0||!Number.isSafeInteger(room.nightlyRateMinor*query.nights))return false;
  ids.add(room.id.toLowerCase());
 }
 return true;
}

function currentSelection(){
 const metadata=bookingContext();
 if(!metadata||!canQuote())return null;
 const checkIn=checkInInput.value;
 const checkOut=checkOutInput.value;
 const guests=Number(guestsInput.value);
 const start=dateNumber(checkIn),end=dateNumber(checkOut);
 const today=dateNumber(metadata.today);
 if(!Number.isFinite(today))return null;
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<today||end<=start||
    end-start>30*86400000||!Number.isInteger(guests)||guests<1||guests>8)return null;
 return {checkIn,checkOut,guests,nights:Math.round((end-start)/86400000),propertyId:metadata.propertyId,currency:metadata.currency,market:metadata.market};
}

function applyCheckoutState(){
 // Availability is read from the real server. POST still independently verifies eligibility.
 const enabled=canQuote()?providerInputs.filter(input=>providerCanPay(input.value,bookingContext())):[];
 const chosen=enabled.find(input=>input.checked)||enabled[0];
 for(const input of providerInputs){
  const available=enabled.includes(input);
  const label=input.closest('label');
  if(label){label.hidden=!available;label.dataset.unavailable=String(!available);}
  input.checked=input===chosen;
  input.disabled=checkoutInFlight||!available;
 }
 providerChoice.hidden=enabled.length<2;
 guestFields.hidden=enabled.length===0;
 alternative.hidden=!readinessChecked||enabled.length>0;
 readinessRetry.disabled=readinessInFlight||checkoutInFlight;
 payButton.hidden=enabled.length===0;
 payButton.disabled=!chosen||checkoutInFlight;
 payButton.textContent='Continue to payment →';
 providerAvailability.textContent=enabled.length>1?'Choose how you would like to pay.':'';
 if(selected){
  if(chosen)readinessStatus.replaceChildren();
  else note(readinessStatus,readinessChecked?
   'Online booking is currently unavailable. Contact the hotel for assistance.':
   'Checking payment availability…',false,!readinessChecked);
 }
}

async function fetchCheckoutReadiness(){
 if(readinessInFlight||checkoutInFlight)return;
 readinessInFlight=true;
 providerReady.paystack=false;providerReady.stripe=false;
 providerCurrencies.paystack=null;providerCurrencies.stripe=null;
 readinessChecked=false;
 applyCheckoutState();
 const methods=[['paystack','/api/paystack-checkout'],['stripe','/api/stripe?action=checkout']];
 const checks=await Promise.all(methods.map(async([provider,url])=>{try{const response=await fetch(url,{method:'GET',cache:'no-store',signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('unavailable');const data=await response.json();return [provider,data?.checkoutAvailable===true,Array.isArray(data?.currencies)?data.currencies:null];}catch{return [provider,false];}}));
 for(const [provider,available,currencies] of checks){
  providerReady[provider]=available;providerCurrencies[provider]=currencies;
 }
 readinessInFlight=false;readinessChecked=true;applyCheckoutState();
}
providerInputs.forEach(input=>input.addEventListener('change',applyCheckoutState));
readinessRetry.addEventListener('click',fetchCheckoutReadiness);
fetchCheckoutReadiness();

// Room quotes belong to the exact dates and guest count that produced them.
function invalidateAvailability(showEstimate=false){
 if(checkoutInFlight)return;
 const hadQuery=selectedQuery!==null;
 ++requestNumber;
 availabilityInFlight=false;
 results.setAttribute('aria-busy','false');
 selected=null;
 selectedQuery=null;
 const current=showEstimate?currentSelection():null;
 const previous=lastRoomQuote;
 if(current&&previous?.query.propertyId===current.propertyId&&previous.query.currency===current.currency&&previous.query.market===current.market){
  renderQuoteSummary(previous.room,current,true);
 }else{
  renderQuoteSummary();
 }
 if(!showEstimate)lastRoomQuote=null;
 setBookingStep('Dates');
 results.replaceChildren();
 payForm.hidden=true;
 if(hadQuery)note(status,'Dates or guests changed. Check availability again.');
}
form.addEventListener('input',()=>invalidateAvailability(true));
form.addEventListener('change',()=>invalidateAvailability(true));

form.addEventListener('submit',async(event)=>{
 event.preventDefault();
 if(checkoutInFlight||availabilityInFlight)return;
 const token=++requestNumber;
 results.replaceChildren();
 payForm.hidden=true;
 selected=null;
 selectedQuery=null;
 renderQuoteSummary();
 setBookingStep('Dates');
 if(!form.reportValidity())return;
 if(!bookingContext()){
  availabilityInFlight=true;results.setAttribute('aria-busy','true');note(status,'Checking hotel booking configuration…',false,true);
  try{await window.HotelGuest?.loadCatalog?.();}catch{}
  finally{if(token===requestNumber){availabilityInFlight=false;results.setAttribute('aria-busy','false');}}
  if(token!==requestNumber)return;
 }
 if(!bookingContext()){note(status,'Hotel booking configuration could not be verified. Check availability again or contact the hotel.',true);return;}
 if(!canQuote()){note(status,'Online booking is not available in this hotel currency. Contact the hotel to reserve.',true);return;}
 const query=currentSelection();
 if(!query){note(status,'Choose valid dates (up to 30 nights) and a guest count.',true);return}
 selectedQuery=query;
 availabilityInFlight=true;
 results.setAttribute('aria-busy','true');
 note(status,'Checking room availability…',false,true);
 try{
  const params=new URLSearchParams({checkIn:query.checkIn,checkOut:query.checkOut,guests:String(query.guests)});
  if(query.market)params.set('market',query.market);
  const response=await fetch('/api/public-availability?'+params,{cache:'no-store',signal:AbortSignal.timeout(15000)});
  const data=await response.json();
  if(token!==requestNumber)return;
  if(!canQuote()||bookingContext()?.propertyId!==query.propertyId||bookingContext()?.currency!==query.currency||bookingContext()?.market!==query.market){invalidateAvailability();note(status,'Hotel booking configuration changed. Check availability again.',true);return;}
  if(!response.ok){note(status,data.error||'Room availability is temporarily unavailable.',true);return}
  if((data.currency??'NGN')!==query.currency||data.market!==query.market||!validateAvailability(data,query))throw Error('Invalid inventory');
  if(!data.rooms.length){note(status,'No room types available for those dates. Try another date.',true);return}
  const available=data.rooms.filter(room=>room.availableRooms>0 && room.capacity>=query.guests);
  if(available.length)setBookingStep('Room');
  note(status,available.length?
    available.length+' room categories available.':
    'No rooms are currently free for the selected dates.',!available.length);
  for(const room of data.rooms){
   const card=document.createElement('article');
   card.className='room-option';card.setAttribute('data-room-type-id',room.id);
   const body=document.createElement('div');body.className='room-option-copy';
   const title=document.createElement('h3');
   title.textContent=room.name;
   const details=document.createElement('p');
   details.className='room-option-meta';for(const [name,label] of [['users','Up to '+room.capacity+' guests'],['bed',room.availableRooms+' available']]){const part=document.createElement('span');const icon=window.HotelGuestIcons?.create(name);if(icon)part.append(icon);const value=document.createElement('span');value.textContent=label;part.append(value);details.append(part);}
   const rate=document.createElement('p');rate.className='room-option-rate';rate.textContent=money(room.nightlyRateMinor,query.currency)+' / night';
   body.append(title,details,rate);
   const catalog=window.HotelPropertyUI?.catalogData;
   const entry=catalog?.propertyId===query.propertyId?catalog.roomTypes?.find(item=>item.id===room.id):null;
   const ui=window.HotelCatalogUI;
   const cover=entry&&ui&&(ui.photoUrl(catalog,'room-types',room.id,entry.imageUrl)||(Array.isArray(entry.gallery)?entry.gallery.map(photo=>ui.photoUrl(catalog,'room-types',room.id,photo?.url)).find(Boolean):null));
   const reference=!cover&&entry?window.HotelReferenceMedia?.roomSet(catalog,entry.name)?.[0]:null;
   if(cover||reference){const media=document.createElement('div');media.className='room-option-media';if(cover){const photo=document.createElement('img');photo.alt=room.name;photo.addEventListener('error',()=>{media.remove();card.classList.remove('room-option-with-photo');},{once:true});media.append(photo);ui.loadPhoto(photo,cover);}else media.append(window.HotelReferenceMedia.figure(reference));card.append(media);card.classList.add('room-option-with-photo');}
   const button=document.createElement('button');
   button.className='button';
   button.type='button';
   const canSelect=room.availableRooms>0&&room.capacity>=query.guests;
   button.disabled=!canSelect;
   button.textContent=canSelect?'Book now':'Unavailable';
   if(canSelect)button.setAttribute('aria-label','Select room: '+room.name);
   button.addEventListener('click',()=>{
    if(token!==requestNumber||checkoutInFlight||!canQuote()||bookingContext()?.propertyId!==query.propertyId||bookingContext()?.currency!==query.currency||bookingContext()?.market!==query.market)return;
    selected=room;
    lastRoomQuote={room,query};
    payForm.hidden=false;
    setBookingStep('Checkout');
    const selectedHeading=document.getElementById('selectedRoom');
    selectedHeading.textContent=room.name;
    document.getElementById('selectedDetails').textContent='Check in '+query.checkIn+' · Check out '+query.checkOut+' · '+query.nights+' night'+(query.nights===1?'':'s');
    document.getElementById('amount').textContent=money(room.nightlyRateMinor*query.nights,query.currency);
    renderQuoteSummary(room,query);
    payStatus.replaceChildren();
    applyCheckoutState();
    selectedHeading.focus({preventScroll:true});
    payForm.scrollIntoView({behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});
   });
   body.append(button);card.append(body);
   results.append(card);
   if(canSelect && new URLSearchParams(location.search).get('roomTypeId')===room.id){button.textContent='Book now';card.classList.add('preferred-room');}
  }
 }catch{
  if(token===requestNumber)note(status,'Could not reach the live hotel availability service. Please try again.',true);
 }finally{
  if(token===requestNumber){availabilityInFlight=false;results.setAttribute('aria-busy','false');}
 }
});

payForm.addEventListener('submit',async(event)=>{
 event.preventDefault();
 if(checkoutInFlight)return;
 const provider=providerInputs.find(input=>input.checked)?.value;
 if(!canQuote()||!provider||!providerCanPay(provider,bookingContext())){note(payStatus,'That online payment method is not enabled for this property. No charge has been made.',true);return}
 if(!selected||!selectedQuery||!payForm.reportValidity())return;
 const current=currentSelection();
 if(!current||current.checkIn!==selectedQuery.checkIn||current.checkOut!==selectedQuery.checkOut||current.guests!==selectedQuery.guests||current.propertyId!==selectedQuery.propertyId||current.currency!==selectedQuery.currency||current.market!==selectedQuery.market){
  invalidateAvailability();
  note(status,'Your stay details changed. Check availability again before continuing.',true);
  return;
 }
 checkoutInFlight=true;
 const generation=++checkoutGeneration;
 const controls=[...form.querySelectorAll('input,select,button'),...results.querySelectorAll('button'),...payForm.querySelectorAll('input,select,textarea,button')];
 const prior=controls.map(control=>control.disabled);
 restoreCheckoutControls=()=>{controls.forEach((control,index)=>{control.disabled=prior[index]});restoreCheckoutControls=null;};
 for(const control of controls)control.disabled=true;
 payButton.disabled=true;
 payForm.setAttribute('aria-busy','true');
 note(payStatus,'Preparing secure checkout…',false,true);
 let recoveryReference=null,recoveryProvider=provider;
 try{
  const payload={
   checkIn:selectedQuery.checkIn,checkOut:selectedQuery.checkOut,guests:selectedQuery.guests,
   roomTypeId:selected.id,
   checkoutAttemptId:checkoutAttemptId(),quotedRateMinor:selected.nightlyRateMinor,quotedCurrency:selectedQuery.currency,
   ...(selectedQuery.market?{quotedMarket:selectedQuery.market}:{}),
   guestName:document.getElementById('guestName').value.trim(),
   guestEmail:document.getElementById('guestEmail').value.trim(),
   guestPhone:document.getElementById('guestPhone').value.trim()
  };
  const attribution=window.HotelMarketing?.getAttribution?.();
  if(attribution)payload.attribution=attribution;
  const checkoutPath=provider==='stripe'?'/api/stripe?action=checkout':'/api/paystack-checkout';
  const response=await fetch(checkoutPath,{
   method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify(payload),signal:AbortSignal.timeout(55000)
  });
  const data=await response.json();
  if(generation!==checkoutGeneration)return;
  if(!response.ok){if(data?.recoveryRequired===true){recoveryReference=data.reference;if(['paystack','stripe'].includes(data.provider))recoveryProvider=data.provider;}throw Error(data.error||'Secure checkout is unavailable.');}
  const trustedUrl=provider==='stripe'?trustedStripeCheckoutUrl(data.authorizationUrl):/^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9]+\/?$/.test(data.authorizationUrl||'');
  if(!trustedUrl||data.provider&&data.provider!==provider||
    ((selectedQuery.market||selectedQuery.currency==='USD')&&(data.currency!==selectedQuery.currency||data.amountMinor!==selected.nightlyRateMinor*selectedQuery.nights||data.market!==selectedQuery.market)))
   throw Error('Unexpected payment provider response.');
  location.assign(data.authorizationUrl);
 }catch(error){
  if(generation!==checkoutGeneration)return;
  checkoutInFlight=false;
  restoreCheckoutControls?.();
  payForm.setAttribute('aria-busy','false');
  const message=error.name==='TimeoutError'
   ?'Checkout could not be confirmed. Retry this same checkout to check whether a payment attempt already exists.'
   :error.message||'We could not confirm checkout initiation.';
  note(payStatus,recoveryReference?message:message+' Check any existing payment or receipt before starting another booking.',true);
  if(recoveryReference)showCheckoutRecovery(recoveryReference,recoveryProvider);
  payButton.disabled=!canQuote()||!providerCanPay(provider,bookingContext());
  if(document.activeElement===document.body)payButton.focus({preventScroll:true});
 }
});

// A returned tab must never reuse an old displayed quote or start a new charge.
function updateBookingDateLimits(adjustDeparture=false){
 const hotelDay=bookingContext()?.today;
 const today=dateNumber(hotelDay);
 // Do not impose client-clock date bounds before the hotel context is known.
 if(!Number.isFinite(today)){checkInInput.min='';checkOutInput.min='';checkOutInput.max='';return;}
 checkInInput.min=hotelDay;
 const arrival=dateNumber(checkInInput.value);
 const validArrival=Number.isFinite(arrival)&&arrival>=today;
 const start=validArrival?arrival:today;
 checkOutInput.min=new Date(start+86400000).toISOString().slice(0,10);
 checkOutInput.max=validArrival?new Date(start+30*86400000).toISOString().slice(0,10):'';
 // Only correct a departure when a guest changes arrival. Never silently
 // rewrite invalid dates supplied in a shared link or restored by the browser.
 if(adjustDeparture&&validArrival&&checkOutInput.value&&
    (checkOutInput.value<checkOutInput.min||checkOutInput.value>checkOutInput.max)){
   checkOutInput.value=checkOutInput.min;
 }
}
updateBookingDateLimits();
window.addEventListener?.('hotel:property-updated',()=>{updateBookingDateLimits();const context=bookingContext();if(!selectedQuery&&context?.market)status.replaceChildren();if(selectedQuery&&(!currentSelection()||context?.propertyId!==selectedQuery.propertyId||context?.currency!==selectedQuery.currency||context?.market!==selectedQuery.market))invalidateAvailability();applyCheckoutState();});
window.addEventListener?.('hotel:market-changing',()=>{
 invalidateAvailability();applyCheckoutState();note(status,'Updating room prices…',false,true);
});
window.addEventListener?.('hotel:property-unavailable',()=>{updateBookingDateLimits();if(selectedQuery)invalidateAvailability();applyCheckoutState();});
checkInInput.addEventListener('change',()=>updateBookingDateLimits(true));
window.addEventListener?.('pageshow',event=>{
 if(!event.persisted)return;
 const hadCheckout=checkoutInFlight;
 ++checkoutGeneration;
 checkoutInFlight=false;
 restoreCheckoutControls?.();
 payForm.setAttribute('aria-busy','false');
 updateBookingDateLimits();
 invalidateAvailability();
 void fetchCheckoutReadiness();
 note(status,hadCheckout?'Check any existing payment or receipt before retrying. Search availability again.':'Your previous quote may have changed. Search availability again.',false);
});
const params=new URLSearchParams(location.search);
if(params.has('checkIn')&&params.has('checkOut')){
 checkInInput.value=params.get('checkIn');
 checkOutInput.value=params.get('checkOut');
 if(params.has('guests'))guestsInput.value=params.get('guests');
 updateBookingDateLimits();
 // Forwarded dates are an availability search, never a checkout or room hold.
 const searchForwarded=()=>{updateBookingDateLimits();if(currentSelection())form.requestSubmit?.();else note(status,'Review the selected dates and guests, then check availability.',true);};
 if(window.HotelGuest?.catalog)void window.HotelGuest.catalog.then(searchForwarded,searchForwarded);else searchForwarded();
}
