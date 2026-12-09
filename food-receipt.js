'use strict';(()=>{const $=id=>document.getElementById(id);const q=new URLSearchParams(location.search);let ref=q.get('reference')||q.get('trxref');if(!ref)try{ref=localStorage.getItem('hotel_food_last_reference')}catch{}let busy=false,progressVersion=0;
const stageLabels={received:'Order received',preparation_issue:'The kitchen is reviewing a preparation issue. Contact the hotel if you need help.',preparing:'The kitchen is preparing your order',ready:'Your order is ready for service',on_the_way:'Your order is on the way',being_served:'Your order is being brought to your table',delivery_issue:'The hotel team is following up on your delivery. Contact the hotel if you need help.',delivered:'Your order was handed to you',review:'Your order needs staff review. Contact the hotel.'};
let progressBusy=false,progressTimer=null;
function stopProgress(){clearTimeout(progressTimer);progressTimer=null;}
function scheduleProgress(){stopProgress();if(!$('foodReceipt').hidden&&!document.hidden)progressTimer=setTimeout(()=>void showProgress(),15000);}
async function showProgress(){
 if(progressBusy||$('foodReceipt').hidden||document.hidden)return;progressBusy=true;stopProgress();
 const version=progressVersion,output=$('foodProgress');
 output.hidden=false;
 output.textContent='Checking order progress…';
 try{
  const response=await fetch('/api/food-progress?reference='+encodeURIComponent(ref),{cache:'no-store',signal:AbortSignal.timeout(10000)});
  const data=await response.json();
  if(!response.ok||!Object.hasOwn(stageLabels,data.status))throw Error('Unavailable');
  if(version===progressVersion)output.textContent=stageLabels[data.status];
 }catch{if(version===progressVersion)output.textContent='Order progress is temporarily unavailable. Please check again.';}
 finally{progressBusy=false;if(version===progressVersion)scheduleProgress();else if(!$('foodReceipt').hidden)scheduleProgress();}
}
function showQrUnavailable() {
 $('receiptQr').hidden=true;
 $('receiptQr').removeAttribute('src');
 $('receiptQrHelp').textContent='QR image temporarily unavailable. Show the receipt ID above to staff for verification, or check again to recover the image. Do not pay again.';
}
async function check() {
 if(busy)return;
 busy=true;progressVersion++;stopProgress();
 $('retry').disabled=true;
 $('foodReceipt').hidden=true;
 $('foodProgress').hidden=true;
 if($('refreshFoodProgress'))$('refreshFoodProgress').hidden=true;
 $('printReceipt').hidden=true;
 $('receiptQr').hidden=true;
 $('receiptQr').removeAttribute('src');
 $('receiptQrHelp').textContent='Staff must verify your payment using the receipt ID before handing over the order.';
 $('receiptHeading').textContent='Checking payment…';
 $('receiptMessage').textContent='Checking the hotel payment record. Do not pay again while verification is pending.';
 try {
  if(!/^food-[a-f0-9-]{36}$/.test(ref||''))throw Error('Enter your receipt reference via My receipts.');
  const r=await fetch('/api/food-receipt?reference='+encodeURIComponent(ref),{cache:'no-store',signal:AbortSignal.timeout(20000)});
  const d=await r.json();
  if(!r.ok)throw Error(d.error||'Receipt unavailable');
  if(d.paymentStatus==='reversed'){
   $('receiptHeading').textContent='Payment reversed';
   $('receiptMessage').textContent='Contact the hotel before ordering or paying again.';return;
  }
  if(d.paymentStatus==='review'){
   $('receiptHeading').textContent='Payment requires staff review';
   $('receiptMessage').textContent='Keep your payment reference and contact the hotel. Do not pay again.';return;
  }
  if(d.paymentStatus==='failed'){
   $('receiptHeading').textContent='Payment not completed';
   $('receiptMessage').textContent='Check Paystack or contact the hotel before trying again.';return;
  }
  if(d.paymentStatus!=='verified'){
   $('receiptHeading').textContent='Payment processing';
   $('receiptMessage').textContent='Your receipt will appear after payment verification. Do not pay again.';return;
  }
  const x=d.receipt;
  // Older API versions returned qr without qrStatus; a missing QR is accepted
  // only when the server explicitly reports the rendering failure.
  const qrReady=typeof x?.qr==='string'&&x.qr.startsWith('data:image/png;base64,')&&(x.qrStatus===undefined||x.qrStatus==='ready');
  const qrUnavailable=x?.qrStatus==='unavailable'&&x.qr===undefined;
  if(!x||x.reference!==ref||x.currency!=='NGN'||!Number.isSafeInteger(x.amountMinor)||x.amountMinor<=0||
    !Number.isInteger(x.quantity)||x.quantity<1||x.quantity>20||typeof x.itemLabel!=='string'||!x.itemLabel.trim()||
    typeof x.paidAt!=='string'||!Number.isFinite(Date.parse(x.paidAt))||(!qrReady&&!qrUnavailable))
   throw Error('Receipt could not be validated. Contact the hotel.');
  $('receiptHeading').textContent='Payment confirmed';
  $('receiptMessage').textContent='Your food purchase has been recorded.';
  $('receiptItem').textContent=x.quantity+' × '+x.itemLabel;
  $('receiptAmount').textContent=new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(x.amountMinor/100);
  $('receiptDate').textContent=new Date(x.paidAt).toLocaleString('en-NG');
  $('receiptReference').textContent=x.reference;
  const signedReady=x.serviceIdentityStatus==='ready'&&typeof x.serviceIdentityToken==='string'&&/^WK1\.[A-Za-z0-9_-]{138}$/.test(x.serviceIdentityToken)&&typeof x.serviceIdentityQr==='string'&&x.serviceIdentityQr.length<=131072&&/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(x.serviceIdentityQr);
  if(signedReady){$('receiptQr').src=x.serviceIdentityQr;$('receiptQr').hidden=false;$('receiptQrHelp').textContent='Staff must verify the signed food identifier and payment before handing over your order. The receipt ID above remains available.';}
  else if(qrReady){$('receiptQr').src=x.qr;$('receiptQr').hidden=false;}else showQrUnavailable();
  $('foodReceipt').hidden=false;
  if($('refreshFoodProgress'))$('refreshFoodProgress').hidden=false;
  void showProgress();
  $('printReceipt').hidden=false;
  try{
   localStorage.setItem('hotel_food_last_reference',ref);
   const saved=JSON.parse(localStorage.getItem('hotel_food_receipts')||'[]');
   localStorage.setItem('hotel_food_receipts',JSON.stringify([ref,...saved.filter(v=>v!==ref)].slice(0,100)));
  }catch{}
 }catch(e){
  $('receiptHeading').textContent='Receipt could not be verified';
  $('receiptMessage').textContent=e.name==='TimeoutError'?'Verification took longer than expected. Check again using the same reference; do not pay again.':(e.message||'Receipt unavailable. Check again using the same reference.');
 }finally{busy=false;$('retry').disabled=false;}
}
$('receiptQr').onerror=()=>{if(!$('foodReceipt').hidden&&!$('receiptQr').hidden)showQrUnavailable();};
$('retry').onclick=check;
$('refreshFoodProgress')?.addEventListener('click',()=>void showProgress());
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopProgress();else if(!$('foodReceipt').hidden)void showProgress();});window.addEventListener('pagehide',stopProgress);
$('printReceipt').onclick=()=>{if(!busy&&!$('foodReceipt').hidden&&!$('printReceipt').hidden)window.print();};
check();})();
