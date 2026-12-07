(() => {
'use strict';
const listEl=document.getElementById('receiptList');
const status=document.getElementById('receiptStatus');
function el(tag,cls,text) {
 const node=document.createElement(tag);
 if(cls)node.className=cls;
 if(text!==undefined)node.textContent=text;
 return node;
}
function label(r) {
 if(r.demoPurchase)return 'Sandbox test — no room reserved';
 return ({cancelled:'Cancelled · historical payment',no_show:'No-show · historical payment',checked_out:'Stay completed · historical payment'}[r.bookingStatus])||(r.bookingConfirmed?'Confirmed at last check · verify current status':'Verified payment · booking processing');
}
function render(){
 listEl.replaceChildren();
 const all=window.HotelReceipts?.list?.()||[];
 if(!all.length){
  const empty=el('section','receipt-empty');
  empty.append(el('h2','', 'No saved receipts yet.'),el('p','', 'When a payment is verified, your receipt can be saved here on this device.'));
  const link=el('a','button','Check room availability →');link.href='/book.html';
  empty.append(link);listEl.append(empty);
  return;
 }
 for(const r of all){
   const card=el('article','receipt-card');
   const head=el('div','receipt-head');
   head.append(el('strong','',window.HotelReceipts.format(r.amountMinor)),el('span','',r.demoPurchase?'Test payment receipt':'Payment receipt'));
   const meta=el('div','receipt-meta');
   meta.append(el('span','', 'Reference: '+r.reference),
     el('span','', 'Payment date: '+(r.paidAt||'Not provided')));
   const actions=el('div','receipt-actions');
   const download=el('button','', 'Download copy');
   download.type='button';
   download.addEventListener('click',()=>window.HotelReceipts.download(r));
   const check=el('button','','Verify with hotel');
   check.type='button';
   const message=el('div','receipt-state',label(r));
   message.setAttribute('role','status');
   const provider=window.HotelReceipts.providerFor(r.provider);
   check.addEventListener('click',async()=>{
     if(check.disabled)return;
     check.disabled=true;message.textContent='Checking the server…';
     try{
       const response=await fetch(window.HotelReceipts.statusUrl(r.reference,provider),{cache:'no-store',signal:AbortSignal.timeout(20000)});
       if(!response.ok)throw Error('Server verification unavailable');
       const data=await response.json();
       if(data.paymentStatus==='verified' && data.receipt){
         const updated=window.HotelReceipts.saveVerified(data,r.reference,provider);
         if(!updated)throw Error('Receipt mismatch');
         message.textContent=data.demoPurchase?'Verified Paystack sandbox payment':data.bookingConfirmed?'Verified payment and reservation':'Payment verified; booking awaiting confirmation';
         render();
       }else if(data.paymentStatus==='failed')message.textContent='Provider reports payment was not completed. Contact the hotel.';
       else if(data.paymentStatus==='reversed')message.textContent='Provider reports reversal. This saved receipt is historical, not proof of current payment.';
       else if(['review','manual_review'].includes(data.paymentStatus))message.textContent='Payment records require staff review. Contact the hotel before paying again.';
       else message.textContent='Payment or booking confirmation still pending. Contact the hotel before paying again.';
     }catch{message.textContent='Unable to reach the server. The saved local copy remains unverified.'}
     finally{check.disabled=false}
   });
   const ref=el('a','','Open payment status');
   ref.href=window.HotelReceipts.callbackUrl(r.reference,provider);
   actions.append(download,check,ref);card.append(head,meta,message,actions);listEl.append(card);
 }
}
const recoverForm=document.getElementById('recoverReceiptForm');
const recoverButton=document.getElementById('recoverButton');
const recoverInput=document.getElementById('recoverReference');
const recoverStatus=document.getElementById('recoverStatus');
const recoverProvider=document.getElementById('recoverProvider');
const VALID_REF=/^(hotel|hoteldemo)-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const recoveredDownload=document.createElement('button');
recoveredDownload.type='button';
recoveredDownload.textContent='Download recovered receipt';
recoveredDownload.hidden=true;
recoverForm.append(recoveredDownload);
let latestRecovered=null;
recoveredDownload.addEventListener('click',()=>{
 if(latestRecovered)window.HotelReceipts.download(latestRecovered);
});
recoverForm.addEventListener('submit',async event=>{
 event.preventDefault();
 if(recoverButton.disabled)return;
 const reference=recoverInput.value.trim();
 const provider=window.HotelReceipts.providerFor(recoverProvider.value);
 const providerName=provider==='stripe'?'Stripe':'Paystack';
 if(/^food-[a-f0-9-]{36}$/.test(reference)){location.assign('/food-receipt.html?reference='+encodeURIComponent(reference));return;}
 latestRecovered=null;recoveredDownload.hidden=true;
 if(!VALID_REF.test(reference)){
   recoverStatus.textContent='Enter a valid Hotel OS payment reference.';
   return;
 }
 if(provider==='stripe'&&reference.startsWith('hoteldemo-')){recoverStatus.textContent='Choose the payment method used in the original checkout.';return;}
 recoverButton.disabled=true;recoverInput.disabled=true;recoverProvider.disabled=true;recoverStatus.textContent='Checking '+providerName+' and the hotel payment record…';
 try{
   const response=await fetch(window.HotelReceipts.statusUrl(reference,provider),{cache:'no-store',signal:AbortSignal.timeout(20000)});
   if(!response.ok)throw new Error('The payment verification service is unavailable. Please try again later.');
   const result=await response.json();
   if(result.paymentStatus==='failed'){
     recoverStatus.textContent='This payment was not completed. A verified receipt cannot be recovered.';
   }else if(result.paymentStatus==='reversed'||result.paymentStatus==='review'||result.paymentStatus==='manual_review'){
     recoverStatus.textContent='Payment was reversed or requires staff review. A current verified receipt cannot be recovered. Contact the hotel.';
   }else if(result.paymentStatus!=='verified'){
     recoverStatus.textContent='Payment is still pending. Please check '+providerName+' or contact the hotel before paying again.';
   }else if(!result.receipt){
     recoverStatus.textContent=providerName+' confirmed a charge, but a matching verified receipt is not yet on record. Please contact the hotel with this reference.';
   }else{
     const recovered=window.HotelReceipts?.saveVerified?.(result,reference,provider);
     if(!recovered)throw new Error('The returned receipt could not be matched to this reference.');
     latestRecovered=recovered;
     recoveredDownload.hidden=false;
     recoverStatus.textContent=result.demoPurchase?
       'Verified sandbox receipt recovered. This is not a real booking.':
       ['cancelled','no_show','checked_out'].includes(result.bookingStatus)?
         'Historical payment recovered. This is not an active reservation or evidence of a refund.':result.bookingConfirmed?
         'Verified payment and confirmed reservation recovered.':
         'Verified payment recovered. Your room reservation is still processing.';
     render();
   }
 }catch(error){
   recoverStatus.textContent=error.message||'Unable to retrieve a verified receipt. No receipt has been created.';
 }finally{recoverButton.disabled=false;recoverInput.disabled=false;recoverProvider.disabled=false;}
});
render();
try{const refs=JSON.parse(localStorage.getItem('hotel_food_receipts')||'[]');if(refs.length){const section=el('section','receipt-card');section.append(el('h2','','Food receipts'));for(const id of refs.filter(v=>/^food-[a-f0-9-]{36}$/.test(v))){const a=el('a','button outline','Open '+id);a.href='/food-receipt.html?reference='+encodeURIComponent(id);section.append(a)}listEl.before(section)}}catch{}
})();