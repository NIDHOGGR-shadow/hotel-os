/* Optional authenticated stay services. No transferred access or automatic checkout. */
'use strict';(()=>{
const $=id=>document.getElementById(id);
const root=$('stay-online-folio'),identityRoot=$('stay-identity');
if(!root||!identityRoot)return;
const quote=$('stay-online-quote'),pay=$('stay-online-pay'),check=$('stay-online-status'),message=$('stay-online-folio-status'),balance=$('stay-online-folio-amount'),refText=$('stay-online-reference');
const identityButton=$('stay-identity-load'),identityMessage=$('stay-identity-status'),identityResult=$('stay-identity-result'),qr=$('stay-identity-qr'),identityToken=$('stay-identity-token');
const REF=/^folio-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const RECORD=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const SIGNED=/^WK1\.[A-Za-z0-9_-]{138}$/;
const KEY='hotel-os.folio-payment-attempt.v1';
const states={pending:'Payment is awaiting initialization.',initialized:'Payment is not yet confirmed. Do not pay again.',manual_review:'Payment requires staff review. Do not pay again.',verified:'Payment verified and recorded. Check the current balance again.',expired:'The provider confirmed the payment session expired. Check the current balance again.'};
const activeStates=['pending','initialized','manual_review'];
const amount=n=>Number.isSafeInteger(n)&&n>0&&n<=100000000000;
const money=n=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(n/100);
let scope=null,generation=0,task=null,identityTask=null,quoted=null,reference=null,pending=null,storageOK=true;
let callbackRef=null;
try{const p=new URLSearchParams(location.search),r=p.get('folio_payment');if(REF.test(r||''))callbackRef=r;if(p.has('folio_payment')||p.has('cancelled')){p.delete('folio_payment');p.delete('cancelled');history.replaceState(null,'',location.pathname+(p.size?'?'+p.toString():'')+location.hash);}}catch{}
const valid=()=>!!scope&&scope.current();
const isCurrent=(s,g,c)=>scope===s&&generation===g&&valid()&&!c.signal.aborted;
function readPending(){
 try{const raw=sessionStorage.getItem(KEY);if(!raw)return null;const p=JSON.parse(raw);if(!p||!UUID.test(p.booking||'')||!UUID.test(p.id||'')||!amount(p.amount)||!(p.reference===null||REF.test(p.reference)))throw Error('Invalid recovery record');return p.booking===scope.attempt?p:null;}catch{storageOK=false;return null;}
}
function persist(p){
 try{sessionStorage.setItem(KEY,JSON.stringify(p));if(sessionStorage.getItem(KEY)!==JSON.stringify(p))throw Error('Storage unavailable');pending=p;return true;}catch{storageOK=false;return false;}
}
function removePending(){
 if(!pending)return;
 try{const saved=JSON.parse(sessionStorage.getItem(KEY)||'null');if(saved?.booking===pending.booking&&saved?.id===pending.id)sessionStorage.removeItem(KEY);}catch{storageOK=false;return;}
 pending=null;
}
function clearIdentity(){identityResult.hidden=true;identityToken.value='';qr.removeAttribute('src');}
function clear(end=false){
 generation++;task?.abort();identityTask?.abort();task=null;identityTask=null;
 if(end){removePending();callbackRef=null;}
 scope=null;quoted=null;reference=null;pending=null;storageOK=true;
 root.hidden=true;identityRoot.hidden=true;message.textContent='';balance.textContent='';refText.textContent='';identityMessage.textContent='';
 clearIdentity();quote.disabled=false;pay.hidden=true;pay.disabled=true;check.hidden=true;check.disabled=true;identityButton.disabled=false;
}
function updateControls(){
 const inProgress=!!task||!valid(),resume=!!quoted&&!!pending&&pending.reference!==null&&pending.reference===quoted.activeReference&&pending.amount===quoted.amountMinor&&['pending','initialized'].includes(quoted.activeStatus);
 const fresh=!!quoted&&quoted.checkoutAvailable===true&&(!pending||(!pending.reference&&pending.amount===quoted.amountMinor));
 pay.hidden=!(storageOK&&(fresh||resume));pay.disabled=inProgress||pay.hidden;pay.textContent=resume?'Resume existing checkout':'Continue to secure checkout';
 quote.disabled=inProgress;check.hidden=!reference;check.disabled=inProgress||!reference;
 refText.textContent=reference?'Payment reference: '+reference:'';
}
function paymentRecord(d,expected){
 return d&&typeof d.reference==='string'&&REF.test(d.reference)&&(!expected||d.reference===expected)&&d.currency==='NGN'&&amount(d.amountMinor)&&d.paymentProvider==='stripe'&&Object.hasOwn(states,d.status)&&typeof d.recoveryRequired==='boolean';
}
function validQuote(d){
 return d&&d.currency==='NGN'&&typeof d.reviewRequired==='boolean'&&typeof d.checkoutAvailable==='boolean'&&
  (d.reviewRequired?d.amountMinor===null:Number.isSafeInteger(d.amountMinor)&&d.amountMinor>=0&&d.amountMinor<=100000000000)&&
  (d.activeReference===null?d.activeStatus===null:REF.test(d.activeReference||'')&&activeStates.includes(d.activeStatus))&&
  (!d.checkoutAvailable||(!d.reviewRequired&&amount(d.amountMinor)&&d.activeReference===null));
}
function stripeUrl(raw){
 try{if(typeof raw!=='string'||raw.length>8192)return null;const u=new URL(raw);return u.origin==='https://checkout.stripe.com'&&!u.username&&!u.password&&/^\/c\/pay\/[A-Za-z0-9_-]+$/.test(u.pathname)&&u.search.length<2048&&u.hash.length<4096?u.href:null;}catch{return null;}
}
async function request(action,fields,c,s){
 const res=await fetch('/api/public-availability?service=folio-payment',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({action,checkoutAttemptId:s.attempt,...fields}),signal:c.signal});
 return {ok:res.ok,status:res.status,data:await res.json().catch(()=>null)};
}
async function run(action,fields,handler,fallback){
 if(task||!valid())return;
 const c=new AbortController(),s=scope,g=generation;task=c;updateControls();
 const timer=setTimeout(()=>c.abort(),45000);
 try{const r=await request(action,fields,c,s);if(isCurrent(s,g,c))handler(r);}
 catch{if(scope===s&&generation===g&&valid())message.textContent=fallback;}
 finally{clearTimeout(timer);if(scope===s&&generation===g&&task===c){task=null;updateControls();}}
}
function readQuote(){
 if(task||!valid())return;quoted=null;balance.textContent='';message.textContent='Checking your current balance…';
 void run('quote',{},r=>{
  if(!r.ok||!validQuote(r.data)){message.textContent='Online balance is unavailable. Ask the front desk for your current balance.';return;}
  quoted=r.data;
  if(quoted.activeReference){reference=quoted.activeReference;message.textContent='An earlier payment needs checking. Do not start a new payment.';}
  else if(reference){message.textContent='Check the earlier payment status before starting another payment.';quoted=null;return;}
  else if(quoted.reviewRequired)message.textContent='Your balance requires staff review.';
  else if(quoted.amountMinor===0)message.textContent='No collectible balance is currently shown.';
  else if(!quoted.checkoutAvailable)message.textContent='Online payment is not currently available. Contact front desk.';
  else if(pending&&pending.amount!==quoted.amountMinor){message.textContent='An earlier payment attempt is unresolved and the balance changed. Contact front desk before paying.';}
  else if(!storageOK)message.textContent='This browser cannot safely retain payment recovery details. Contact front desk.';
  else message.textContent='Review the balance before continuing to secure checkout.';
  if(!quoted.reviewRequired)balance.textContent='Current collectible balance: '+money(quoted.amountMinor);
 },'Could not check the balance. No payment was initiated.');
}
function recordStatus(d){
 reference=d.reference;quoted=null;balance.textContent='';
 message.textContent=states[d.status];
 if(['verified','expired'].includes(d.status)){
  if(pending?.reference===reference)removePending();
  reference=null;
 }
}
function readStatus(){
 if(!reference||!REF.test(reference)||!valid()||task)return;
 const expected=reference;quoted=null;balance.textContent='';message.textContent='Checking the existing payment…';
 void run('status',{reference:expected},r=>{
  if(!r.ok||!paymentRecord(r.data,expected)){message.textContent='Payment status could not be verified. Do not pay again; contact front desk if this continues.';return;}
  recordStatus(r.data);
 },'Payment status could not be verified. Do not pay again.');
}
function begin(){
 if(task||!valid()||pay.hidden||pay.disabled||!quoted||!storageOK)return;
 const due=quoted.amountMinor,known=pending;
 if(!amount(due)||known&&known.amount!==due)return;
 if(!confirm('Continue to Stripe for '+money(due)+'?'))return;
 if(!known){let id;try{id=crypto.randomUUID();}catch{}if(!UUID.test(id||'')||!persist({booking:scope.attempt,id,amount:due,reference:null})){quoted=null;message.textContent='Payment recovery storage unavailable. No payment was started.';updateControls();return;}}
 const attempt=pending;quoted=null;balance.textContent='';message.textContent='Opening secure checkout…';
 void run('start',{paymentAttemptId:attempt.id,amountMinor:attempt.amount},r=>{
  if(paymentRecord(r.data,attempt.reference)&&r.data.amountMinor===attempt.amount){
   reference=r.data.reference;
   if(!persist({...attempt,reference})){message.textContent='Checkout recovery could not be saved. Check payment status; do not start another payment.';return;}
   if(r.ok&&r.data.status==='initialized'){
    const url=stripeUrl(r.data.authorizationUrl);
    if(url){message.textContent='Continuing to secure Stripe checkout.';location.assign(url);return;}
   }
   recordStatus(r.data);if(r.ok&&r.data.status==='initialized')message.textContent='Checkout link could not be verified. Check this payment before continuing.';
   return;
  }
  message.textContent='Checkout could not be confirmed. Check your balance and existing payment before retrying; the original attempt is retained.';
 },'Checkout could not be confirmed. Check your balance and existing payment before retrying; the original attempt is retained.');
}
async function loadIdentity(){
 if(!valid()||identityRoot.hidden||identityTask)return;
 const c=new AbortController(),s=scope,g=generation;identityTask=c;identityButton.disabled=true;clearIdentity();identityMessage.textContent='Checking your stay identifier…';
 const timer=setTimeout(()=>c.abort(),20000);
 try{
  const r=await fetch('/api/public-availability?service=stay-identity',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({checkoutAttemptId:s.attempt}),signal:c.signal}),d=await r.json();
  if(!isCurrent(s,g,c))return;
  if(!r.ok||d?.serviceIdentityStatus!=='ready'||d.identityPurpose!=='stay_identifier'||!RECORD.test(d.reservationId||'')||!SIGNED.test(d.serviceIdentityToken||'')||typeof d.serviceIdentityQr!=='string'||d.serviceIdentityQr.length>131072||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(d.serviceIdentityQr))throw Error('Unavailable');
  identityToken.value=d.serviceIdentityToken;qr.src=d.serviceIdentityQr;identityResult.hidden=false;
  identityMessage.textContent='Stay identifier ready. This is not proof of payment or permission to fulfill a service.';
 }catch{if(scope===s&&generation===g&&valid()){clearIdentity();identityMessage.textContent='Stay identifier unavailable. Use your booking receipt or contact front desk.';}}
 finally{clearTimeout(timer);if(scope===s&&generation===g&&identityTask===c){identityTask=null;identityButton.disabled=false;}}
}
function open(ctx){
 clear();if(!ctx||!UUID.test(ctx.attempt||'')||typeof ctx.current!=='function'||!ctx.current())return;
 scope=ctx;root.hidden=false;identityRoot.hidden=!['confirmed','checked_in'].includes(ctx.status);
 pending=readPending();reference=callbackRef||pending?.reference||null;callbackRef=null;
 updateControls();if(reference)void readStatus();
}
quote.addEventListener('click',readQuote);pay.addEventListener('click',begin);check.addEventListener('click',readStatus);identityButton.addEventListener('click',loadIdentity);
qr.addEventListener('error',()=>{clearIdentity();identityMessage.textContent='Identifier image unavailable. Use your booking receipt or contact front desk.';});
window.addEventListener('pagehide',()=>clear());
window.HotelStayExtras={open,clear};
})();
