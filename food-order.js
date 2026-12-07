'use strict';
(()=>{
 const $=id=>document.getElementById(id),dialog=$('foodOrder');if(!dialog)return;
 const form=$('foodForm'),pay=$('foodPay'),fields=$('foodFields'),close=$('closeFood'),status=$('foodStatus'),readiness=$('foodReadiness'),readinessRetry=$('foodReadinessRetry');
 let item=null,busy=false,ready=false,readinessVersion=0;
 const attemptKey='hotel-os.food-checkout-attempt.v1',recoveryKey='hotel-os.food-checkout-recovery.v1';
 const attemptPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const referencePattern=/^food-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
 let attempt=null,pendingReference=null;
 try{const saved=sessionStorage.getItem(attemptKey);if(attemptPattern.test(saved||''))attempt=saved;const recovery=JSON.parse(sessionStorage.getItem(recoveryKey)||'null');if(attempt&&recovery?.attempt===attempt&&referencePattern.test(recovery.reference||''))pendingReference=recovery.reference;}catch{}
 function checkoutAttempt(){
  attempt||=crypto.randomUUID();try{sessionStorage.setItem(attemptKey,attempt);}catch{}return attempt;
 }
 function rememberReference(reference){
  pendingReference=reference;
  try{sessionStorage.setItem(recoveryKey,JSON.stringify({attempt,reference}));localStorage.setItem('hotel_food_last_reference',reference);}catch{}
 }
 const money=n=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(n/100);
 const total=()=>{const count=Number($('foodQty').value),amount=item?.priceMinor*count;return Number.isInteger(count)&&count>=1&&count<=20&&Number.isSafeInteger(amount)&&amount>0?amount:null;};
 function sync(){
  const amount=total();pay.textContent=amount===null?'Review quantity':'Pay '+money(amount);
  pay.disabled=busy||!ready||!!pendingReference||amount===null;fields.disabled=busy||!!pendingReference;fields.setAttribute('aria-busy',String(busy));close.disabled=busy;
  $('foodLocationLabel').textContent=$('foodKind').value==='room'?'Room number':'Table number';
 }
 function showRecovery(reference){
  rememberReference(reference);status.textContent='A previous payment attempt exists. Check its status before starting another order.';
  const link=document.createElement('a');link.className='button outline';link.href='/food-receipt.html?reference='+encodeURIComponent(reference);link.textContent='Check payment status';
  const separate=document.createElement('button');separate.type='button';separate.className='button outline';separate.textContent='Start a separate order';
  separate.onclick=()=>{
   if(busy||!confirm('Start a separate order? Only continue if you have checked the previous payment. This does not cancel that payment.'))return;
   attempt=null;pendingReference=null;try{sessionStorage.removeItem(attemptKey);sessionStorage.removeItem(recoveryKey);}catch{}
   status.textContent='Separate order selected. Review your details before paying.';sync();$('foodQty').focus();
  };
  status.append(document.createElement('br'),link,separate);sync();
 }
 async function checkReadiness(){
  const version=++readinessVersion;ready=false;readinessRetry.hidden=true;readiness.textContent='Checking online ordering availability…';sync();
  try{const response=await fetch('/api/food-checkout',{method:'GET',cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(10000)});const data=await response.json();
   if(version!==readinessVersion||!dialog.open)return;
   ready=response.ok&&data.checkoutAvailable===true;readiness.textContent=ready?'Secure online ordering is available.':'Online ordering is temporarily unavailable. Contact the hotel or check again.';readinessRetry.hidden=ready;
  }catch{if(version===readinessVersion&&dialog.open){readiness.textContent='Could not check ordering availability. Check your connection and try again.';readinessRetry.hidden=false;}}
  finally{if(version===readinessVersion)sync();}
 }
 readinessRetry.onclick=()=>{if(!busy)void checkReadiness();};
 window.HotelFood={open(value){if(busy||!value||!Number.isSafeInteger(value.priceMinor)||value.priceMinor<=0)return;item=value;form.reset();$('foodTitle').textContent=value.name;$('foodUnit').textContent=money(value.priceMinor)+' each';status.textContent='';dialog.showModal();if(pendingReference)showRecovery(pendingReference);void checkReadiness();}};
 close.onclick=()=>{if(!busy)dialog.close();};dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});dialog.addEventListener('close',()=>{readinessVersion++;ready=false;sync();});$('foodQty').oninput=sync;$('foodKind').onchange=sync;
 form.onsubmit=async event=>{
  event.preventDefault();const amount=total();if(busy||!ready||pendingReference||!item||amount===null||!form.reportValidity())return;
  const payload={checkoutAttemptId:checkoutAttempt(),itemId:item.id,quantity:Number($('foodQty').value),quotedAmount:amount,deliveryKind:$('foodKind').value,deliveryLabel:$('foodLocation').value.trim(),email:$('foodEmail').value.trim()};
  busy=true;sync();status.textContent='Opening secure checkout…';
  try{
   const response=await fetch('/api/food-checkout',{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},signal:AbortSignal.timeout(25000),body:JSON.stringify(payload)});
   const data=await response.json().catch(()=>({}));
   if(data.recoveryRequired===true&&referencePattern.test(data.reference||'')){showRecovery(data.reference);return;}
   if(!response.ok||!referencePattern.test(data.reference||'')||!/^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9]+\/?$/.test(data.authorizationUrl||''))throw Error(data.error||'Could not confirm checkout.');
   rememberReference(data.reference);location.assign(data.authorizationUrl);
  }catch(error){status.textContent=(error.name==='TimeoutError'||error.name==='AbortError'?'Checkout could not be confirmed.':error.message||'Checkout could not be confirmed.')+' Retry this same order to recover its payment status. Do not start a second payment.';if(pendingReference)showRecovery(pendingReference);}
  finally{busy=false;sync();}
 };
})();
