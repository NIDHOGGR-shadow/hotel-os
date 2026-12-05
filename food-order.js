'use strict';
(()=>{const $=id=>document.getElementById(id),dialog=$('foodOrder');if(!dialog)return;let item=null,busy=false;
const attemptKey='hotel-os.food-checkout-attempt.v1';
const attemptPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let attempt=null;
function checkoutAttempt(){
 if(attempt)return attempt;
 try{const saved=sessionStorage.getItem(attemptKey);if(attemptPattern.test(saved||''))attempt=saved;}catch{}
 attempt||=crypto.randomUUID();
 try{sessionStorage.setItem(attemptKey,attempt);}catch{}
 return attempt;
}
function showRecovery(reference){
 const area=$('foodStatus');
 const link=document.createElement('a');
 link.className='button outline';
 link.href='/food-receipt.html?reference='+encodeURIComponent(reference);
 link.textContent='Check payment status';
 const separate=document.createElement('button');
 separate.type='button';separate.className='button outline';separate.textContent='Start a separate order';
 separate.onclick=()=>{
  if(busy||!confirm('Start a separate order? Only continue if you have checked the previous payment.'))return;
  attempt=null;
  try{sessionStorage.removeItem(attemptKey);}catch{}
  area.textContent='Separate order selected. Review your details before paying.';
 };
 area.append(document.createElement('br'),link,separate);
}
const money=n=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(n/100);
const update=()=>{$('foodPay').textContent='Pay '+money((item?.priceMinor||0)*Number($('foodQty').value||1))+' with Paystack';$('foodLocationLabel').textContent=$('foodKind').value==='room'?'Room number':'Table number'};
window.HotelFood={open(value){if(busy)return;item=value;$('foodForm').reset();$('foodTitle').textContent=value.name;$('foodUnit').textContent=money(value.priceMinor)+' each';$('foodStatus').textContent='';update();dialog.showModal()}};
$('closeFood').onclick=()=>{if(!busy)dialog.close()};dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});$('foodQty').oninput=update;$('foodKind').onchange=update;
$('foodForm').onsubmit=async e=>{e.preventDefault();if(busy||!item||!$('foodForm').reportValidity())return;busy=true;$('foodPay').disabled=true;$('foodStatus').textContent='Opening secure checkout…';
try{const quantity=Number($('foodQty').value);const r=await fetch('/api/food-checkout',{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(25000),body:JSON.stringify({checkoutAttemptId:checkoutAttempt(),itemId:item.id,quantity,quotedAmount:item.priceMinor*quantity,deliveryKind:$('foodKind').value,deliveryLabel:$('foodLocation').value.trim(),email:$('foodEmail').value.trim()})});const data=await r.json();if(data.recoveryRequired===true&&/^food-[a-f0-9-]{36}$/.test(data.reference||'')){
 $('foodStatus').textContent=data.error||'Check the previous payment before ordering again.';
 showRecovery(data.reference);busy=false;$('foodPay').disabled=false;return;
}if(!r.ok||!/^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9]+\/?$/.test(data.authorizationUrl||''))throw Error(data.error||'Could not open checkout');try{localStorage.setItem('hotel_food_last_reference',data.reference)}catch{}location.assign(data.authorizationUrl)}catch(err){$('foodStatus').textContent=err.name==='TimeoutError'?'Checkout could not be confirmed. Retry this order to recover its payment status.':err.message;busy=false;$('foodPay').disabled=false}};
})();
