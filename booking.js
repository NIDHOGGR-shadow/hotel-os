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
const providerInputs=[...document.querySelectorAll('input[name="paymentProvider"]')];
const checkInInput=form.elements.namedItem('checkIn');
const checkOutInput=form.elements.namedItem('checkOut');
const guestsInput=form.elements.namedItem('guests');
const money=n=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0}).format(n/100);
function renderQuoteSummary(room=null,query=null){
 const quote=document.getElementById('bookingQuote');
 if(!quote)return;
 const total=room&&query?room.nightlyRateMinor*query.nights:0;
 const visible=!!(room&&query&&Number.isSafeInteger(total)&&total>0);
 quote.hidden=!visible;
 document.getElementById('summaryPrompt').hidden=visible;
 document.getElementById('summaryRecheck').hidden=!visible;
 const values={
  summaryRoom:visible?room.name:'',
  summaryArrival:visible?query.checkIn:'',
  summaryDeparture:visible?query.checkOut:'',
  summaryGuests:visible?String(query.guests)+' guest'+(query.guests===1?'':'s'):'',
  summaryRate:visible?money(room.nightlyRateMinor)+' / night':'',
  summaryTotal:visible?money(total):''
 };
 for(const [id,value] of Object.entries(values))document.getElementById(id).textContent=value;
}
let selected=null;
let selectedQuery=null;
const providerReady={paystack:false,stripe:false};
let readinessChecked=false;
let requestNumber=0;
let checkoutInFlight=false;
let activeAttemptId=null;
const attemptStorageKey='hotel-os.room-checkout-attempt.v1';
const attemptPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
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

function note(target,message,error=false){
 target.replaceChildren();
 const div=document.createElement('div');
 div.className='note'+(error?' error':'');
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

function currentSelection(){
 const checkIn=checkInInput.value;
 const checkOut=checkOutInput.value;
 const guests=Number(guestsInput.value);
 const start=dateNumber(checkIn),end=dateNumber(checkOut);
 const today=Date.parse(new Date().toISOString().slice(0,10)+'T00:00:00Z');
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<today||end<=start||
    end-start>30*86400000||!Number.isInteger(guests)||guests<1||guests>8)return null;
 return {checkIn,checkOut,guests,nights:Math.round((end-start)/86400000)};
}

function applyCheckoutState(){
 // Server-readiness is informational. The POST endpoint independently enforces
 // the same conditions; changing a browser button can never bypass them.
 const provider=providerInputs.find(input=>input.checked)?.value||'paystack';
 const checkoutReady=providerReady[provider]===true;
 guestFields.hidden=!Object.values(providerReady).some(Boolean);
 alternative.hidden=Object.values(providerReady).some(Boolean);
 for(const input of providerInputs)input.disabled=checkoutInFlight||!providerReady[input.value];
 payButton.disabled=!checkoutReady||checkoutInFlight;
 payButton.textContent=checkoutReady?'Continue to '+(provider==='stripe'?'Stripe':'Paystack')+' →':'Selected payment unavailable';
 if(selected){
  note(readinessStatus,checkoutReady?
   (provider==='stripe'?'Pay by card through Stripe. The hotel price is charged in NGN.':'Pay through Paystack in NGN.'):
   readinessChecked?'This payment method is currently unavailable. Choose another enabled method.':'Checking secure checkout availability…',!checkoutReady&&readinessChecked);
 }
}

async function fetchCheckoutReadiness(){
 providerReady.paystack=false;providerReady.stripe=false;
 readinessChecked=false;
 applyCheckoutState();
 const methods=[['paystack','/api/paystack-checkout'],['stripe','/api/stripe?action=checkout']];
 await Promise.all(methods.map(async([provider,url])=>{try{const response=await fetch(url,{method:'GET',cache:'no-store'});if(!response.ok)throw Error('unavailable');const data=await response.json();providerReady[provider]=data?.checkoutAvailable===true;}catch{providerReady[provider]=false;}}));
 if(!providerReady.paystack&&providerReady.stripe)providerInputs.find(input=>input.value==='stripe').checked=true;
 for(const input of providerInputs){const label=input.closest('label');if(label)label.dataset.unavailable=String(!providerReady[input.value]);}
 providerAvailability.textContent=providerReady.paystack&&providerReady.stripe?'Paystack and card checkout are available.':providerReady.stripe?'Card checkout is available through Stripe.':providerReady.paystack?'Paystack checkout is available.':'No online payment method is currently enabled.';
 readinessChecked=true;applyCheckoutState();
}
providerInputs.forEach(input=>input.addEventListener('change',applyCheckoutState));
fetchCheckoutReadiness();

// Room quotes belong to the exact dates and guest count that produced them.
function invalidateAvailability(){
 if(checkoutInFlight)return;
 const hadQuery=selectedQuery!==null;
 ++requestNumber;
 selected=null;
 selectedQuery=null;
 renderQuoteSummary();
 results.replaceChildren();
 payForm.hidden=true;
 if(hadQuery)note(status,'Dates or guests changed. Check availability again.');
}
form.addEventListener('input',invalidateAvailability);
form.addEventListener('change',invalidateAvailability);

form.addEventListener('submit',async(event)=>{
 event.preventDefault();
 if(checkoutInFlight)return;
 const token=++requestNumber;
 results.replaceChildren();
 payForm.hidden=true;
 selected=null;
 selectedQuery=null;
 renderQuoteSummary();
 if(!form.reportValidity())return;
 const query=currentSelection();
 if(!query){note(status,'Choose valid dates (up to 30 nights) and a guest count.',true);return}
 selectedQuery=query;
 note(status,'Checking real room availability…');
 try{
  const params=new URLSearchParams({checkIn:query.checkIn,checkOut:query.checkOut,guests:String(query.guests)});
  const response=await fetch('/api/public-availability?'+params,{cache:'no-store'});
  const data=await response.json();
  if(token!==requestNumber)return;
  if(!response.ok){note(status,data.error||'Room availability is temporarily unavailable.',true);return}
  if(!Array.isArray(data.rooms))throw Error('Invalid inventory');
  if(!data.rooms.length){note(status,'No room types available for those dates. Try another date.',true);return}
  const available=data.rooms.filter(room=>room.availableRooms>0 && room.capacity>=query.guests);
  note(status,available.length?
    available.length+' room categories available for your stay. Select a room to see the total.':
    'No rooms are currently free for the selected dates.',!available.length);
  for(const room of data.rooms){
   const card=document.createElement('article');
   card.className='room-option';
   const body=document.createElement('div');
   const title=document.createElement('h3');
   title.textContent=room.name;
   const details=document.createElement('p');
   details.textContent='Up to '+room.capacity+' guests · '+room.availableRooms+' available · '+money(room.nightlyRateMinor)+' / night';
   body.append(title,details);
   const button=document.createElement('button');
   button.className='button';
   button.type='button';
   const canSelect=room.availableRooms>0&&room.capacity>=query.guests;
   button.disabled=!canSelect;
   button.textContent=canSelect?'Select room →':'Unavailable';
   button.addEventListener('click',()=>{
    if(token!==requestNumber||checkoutInFlight)return;
    selected=room;
    renderQuoteSummary(room,query);
    payForm.hidden=false;
    document.getElementById('selectedRoom').textContent=room.name;
    document.getElementById('selectedDetails').textContent='Check in '+query.checkIn+' · Check out '+query.checkOut+' · '+query.nights+' night'+(query.nights===1?'':'s');
    document.getElementById('amount').textContent=money(room.nightlyRateMinor*query.nights);
    payStatus.replaceChildren();
    applyCheckoutState();
    payForm.scrollIntoView({behavior:'smooth',block:'start'});
   });
   card.append(body,button);
   results.append(card);
   if(canSelect && new URLSearchParams(location.search).get('roomTypeId')===room.id){button.textContent='Select '+room.name+' →';card.classList.add('preferred-room');}
  }
 }catch{
  if(token===requestNumber)note(status,'Could not reach the live hotel availability service. Please try again.',true);
 }
});

payForm.addEventListener('submit',async(event)=>{
 event.preventDefault();
 if(checkoutInFlight)return;
 const provider=providerInputs.find(input=>input.checked)?.value||'paystack';
 if(!providerReady[provider]){note(payStatus,'That online payment method is not enabled for this property. No charge has been made.',true);return}
 if(!selected||!selectedQuery||!payForm.reportValidity())return;
 const current=currentSelection();
 if(!current||current.checkIn!==selectedQuery.checkIn||current.checkOut!==selectedQuery.checkOut||current.guests!==selectedQuery.guests){
  invalidateAvailability();
  note(status,'Your stay details changed. Check availability again before continuing.',true);
  return;
 }
 checkoutInFlight=true;
 const controls=[...form.querySelectorAll('input,select,button'),...results.querySelectorAll('button'),...payForm.querySelectorAll('input,select,textarea,button')];
 const prior=controls.map(control=>control.disabled);
 for(const control of controls)control.disabled=true;
 payButton.disabled=true;
 payForm.setAttribute('aria-busy','true');
 note(payStatus,'Preparing secure checkout…');
 let recoveryReference=null,recoveryProvider=provider;
 try{
  const payload={
   checkIn:selectedQuery.checkIn,checkOut:selectedQuery.checkOut,guests:selectedQuery.guests,
   roomTypeId:selected.id,
   checkoutAttemptId:checkoutAttemptId(),quotedRateMinor:selected.nightlyRateMinor,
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
  if(!response.ok){if(data?.recoveryRequired===true){recoveryReference=data.reference;if(['paystack','stripe'].includes(data.provider))recoveryProvider=data.provider;}throw Error(data.error||'Secure checkout is unavailable.');}
  const trustedUrl=provider==='stripe'?trustedStripeCheckoutUrl(data.authorizationUrl):/^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9]+\/?$/.test(data.authorizationUrl||'');
  if(!trustedUrl||data.provider&&data.provider!==provider)
   throw Error('Unexpected payment provider response.');
  location.assign(data.authorizationUrl);
 }catch(error){
  checkoutInFlight=false;
  controls.forEach((control,index)=>{control.disabled=prior[index]});
  payForm.setAttribute('aria-busy','false');
  const message=error.name==='TimeoutError'
   ?'Checkout could not be confirmed. Retry this same checkout to check whether a payment attempt already exists.'
   :error.message||'We could not confirm checkout initiation.';
  note(payStatus,recoveryReference?message:message+' Check any existing payment or receipt before starting another booking.',true);
  if(recoveryReference)showCheckoutRecovery(recoveryReference,recoveryProvider);
  payButton.disabled=!providerReady[provider];
 }
});

const params=new URLSearchParams(location.search);
if(params.has('checkIn')&&params.has('checkOut')){
 checkInInput.value=params.get('checkIn');
 checkOutInput.value=params.get('checkOut');
 if(params.has('guests'))guestsInput.value=params.get('guests');
}
