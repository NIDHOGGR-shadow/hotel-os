/* Payment verification is read only; attendance requires a separate, explicit staff action. */
'use strict';(()=>{
const $=id=>document.getElementById(id);
const REF=/^(?:hotel|food)-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const SIGNED=/^WK1\.[A-Za-z0-9_-]{138}$/;
const accepted=value=>REF.test(value)||SIGNED.test(value);
const embedded=!!$('financePanel');
const result=$('receiptResult'),input=$('receiptId'),camera=$('receiptCamera'),scan=$('scanReceipt'),mark=$('redeemReceipt'),check=$('checkReceipt'),payment=$('receiptPaymentState'),attendance=$('receiptAttendanceState');
let selected=null,busy=false,stream=null,scanTimer=null,starting=false,scanEpoch=0,lookupEpoch=0,role=null,serial=0,controller=null;
const token=async()=>{if(embedded)return withToken();try{return JSON.parse(sessionStorage.getItem('hotel_os_finance_session_v1')||'null')?.token}catch{return null}};
const reference=()=>input.value.trim();
const validDate=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const status=(message)=>{result.textContent=message};
const format=(n,currency='NGN')=>new Intl.NumberFormat('en-NG',{style:'currency',currency}).format(n/100);
function stop(){
 scanEpoch++;starting=false;if(scanTimer!==null)clearTimeout(scanTimer);scanTimer=null;
 stream?.getTracks().forEach(t=>t.stop());stream=null;
 camera.pause();camera.srcObject=null;camera.hidden=true;scan.textContent='Scan QR';scan.setAttribute('aria-pressed','false');
}
function invalidate(){
 lookupEpoch++;controller?.abort();controller=null;busy=false;selected=null;
 check.disabled=false;input.disabled=false;mark.disabled=false;mark.hidden=true;
 payment.textContent='Not checked';attendance.textContent='Not checked';
}
function setBusy(value){busy=value;check.disabled=value;mark.disabled=value;input.disabled=value;scan.disabled=value;}
function clearSelection(){selected=null;mark.hidden=true;}
function validRecord(d,expected){
 return d&&typeof d.reference==='string'&&REF.test(d.reference)&&(!expected||d.reference===expected)&&d.kind===(d.reference.startsWith('food-')?'food':'room')&&typeof d.verified==='boolean'&&
  typeof d.canRedeem==='boolean'&&Number.isSafeInteger(d.amountMinor)&&d.amountMinor>0&&
  (d.redeemedAt===null||validDate(d.redeemedAt))&&
  (d.attended===undefined||d.attended===Boolean(d.redeemedAt))&&
  (d.kind!=='food'||((!d.canRedeem||Number.isSafeInteger(d.workflowVersion)&&d.workflowVersion>=1)&&typeof d.item==='string'&&d.item.length>0&&Number.isSafeInteger(d.quantity)&&d.quantity>0&&typeof d.delivery==='string'));
}
function showRecord(d,lookup){
 const used=Boolean(d.redeemedAt);
 payment.textContent=d.verified?'Verified • '+format(d.amountMinor,d.currency):'Not currently verified • '+format(d.amountMinor,d.currency);
 attendance.textContent=used?'Attended • '+new Date(d.redeemedAt).toLocaleString():'Not yet attended';
 if(used&&typeof d.attendedByStaffId==='string'&&/^[a-f0-9-]{36}$/i.test(d.attendedByStaffId))attendance.textContent+=' • Staff ID '+d.attendedByStaffId;
 const detail=d.kind==='food'?d.quantity+' × '+d.item+' • '+d.delivery:'Room reservation '+(d.reservationId||'');
 status(detail+(used?' • Service already recorded. Do not attend again.':d.verified?' • '+(d.canRedeem?(d.kind==='food'?'Confirm only after the food has actually been served.':'Record attendance after arrival. Complete reservation check-in separately.'):'Verification only. Your role cannot record attendance.'):' • Do not fulfill until payment and eligibility are verified.'));
 if(d.verificationState==='provider_review_required')status(detail+' • Stripe staff verification is not yet available. Do not mark attendance from this receipt.');
 selected=d.verified&&!used&&d.canRedeem?{reference:d.reference,lookup,kind:d.kind,detail,version:d.workflowVersion}:null;
 if(d.kind==='food'&&d.verified&&!used&&!d.canRedeem){const reasons={preparation_required:'Preparation must be completed first.',handoff_required:'Start table service or room delivery first.',handoff_issue:'Resolve the handoff issue before recording attendance.',assigned_elsewhere:'This order is assigned to another staff member.',review:'Order workflow needs review.'};if(reasons[d.serviceState])status(detail+' • '+reasons[d.serviceState]);}
 mark.hidden=!selected;mark.textContent=d.kind==='food'?'Mark as served':'Mark arrival attended';
}
async function verify(redeem=false){
 if(busy)return;
 const ref=reference();
 if(!accepted(ref)){invalidate();scan.disabled=false;status('Enter a valid receipt ID or signed hotel identifier.');return;}
 const signed=SIGNED.test(ref),expected=redeem?selected?.reference:signed?null:ref;
 if(redeem&&(!selected||selected.lookup!==ref)){invalidate();scan.disabled=false;status('Verify this exact receipt before marking attendance.');return;}
 const version=selected?.version,kind=selected?.kind;const run=serial,epoch=++lookupEpoch;const abort=new AbortController();controller=abort;
 const current=()=>run===serial&&epoch===lookupEpoch&&reference()===ref&&!abort.signal.aborted;
 stop();clearSelection();setBusy(true);
 payment.textContent='Checking…';attendance.textContent='Status not confirmed';
 status(redeem?'Recording attendance…':'Checking payment and attendance…');
 const deadline=setTimeout(()=>{
  if(!current())return;
  lookupEpoch++;abort.abort();controller=null;clearSelection();setBusy(false);
  payment.textContent='Verification required';attendance.textContent='Status not confirmed';
  status(redeem?'Attendance result uncertain. Check this same receipt again before doing anything else. Do not deliver twice.':'Receipt check timed out. Try again before fulfilling.');
 },15000);
 try{
  const credential=await token();if(!current())return;
  if(!credential)throw Error('Sign in again to verify a receipt.');
  const headers={Authorization:'Bearer '+credential};let url='/api/admin-reconciliation?service=receipt';
  let opts={headers,cache:'no-store',signal:abort.signal};
  if(signed){opts={...opts,method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({identityToken:ref,action:redeem?'redeem':'verify',...(redeem&&kind==='food'?{version}:{})})};}
  else if(redeem){opts={...opts,method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({reference:ref,...(ref.startsWith('food-')?{version}:{})})};}
  else url+='&reference='+encodeURIComponent(ref);
  const response=await fetch(url,opts);const data=await response.json();if(!current())return;
  if(!response.ok){const messages={401:'Sign in again to verify a receipt',403:'You do not have permission to verify this receipt',404:'Receipt not found',409:'Receipt status changed; check the same receipt again',422:'Enter a valid receipt ID or signed hotel identifier'};throw Error(messages[response.status]||'Verification unavailable');}
  if(!validRecord(data,expected)||(redeem&&(!data.verified||!data.redeemedAt||data.kind!==kind)))throw Error('Receipt response could not be confirmed');
  showRecord(data,ref);
  if(redeem){status('Attendance recorded for '+data.reference+'. Do not fulfill again.');void orders();}
 }catch(error){
  if(current()){
   clearSelection();payment.textContent='Verification required';attendance.textContent='Status not confirmed';
   status(redeem?'Attendance result uncertain. Check this same receipt again before doing anything else. Do not deliver twice.':(error.message||'Verification unavailable')+'. Do not fulfill until verified.');
  }
 }finally{clearTimeout(deadline);if(run===serial&&epoch===lookupEpoch){controller=null;setBusy(false);}}
}
input.addEventListener('input',()=>{if(stream||starting)stop();invalidate();scan.disabled=false;status('Verify the entered receipt before recording attendance.');});
$('verifyReceipt').onsubmit=e=>{e.preventDefault();void verify();};
mark.onclick=()=>{if(!busy&&selected&&selected.lookup===reference()&&confirm('Confirm that '+selected.detail+' has actually been attended to for receipt '+selected.reference+'? This cannot be recorded twice.'))void verify(true);};
scan.onclick=async()=>{
 if(busy)return;if(stream||starting){stop();status('Camera stopped. Scan again or enter the receipt ID.');return;}
 invalidate();scan.disabled=false;const epoch=++scanEpoch,run=serial;
 const current=()=>epoch===scanEpoch&&run===serial&&!document.hidden;
 starting=true;scan.textContent='Cancel camera';scan.setAttribute('aria-pressed','true');
 status('Opening camera. Scanning only checks the receipt; it never records attendance.');
 try{
  if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw Error('Camera access requires a secure browser. Enter the receipt ID instead.');
  if(!window.HotelReceiptDecoder)throw Error('QR decoder unavailable. Enter the receipt ID instead.');
  const detector=await window.HotelReceiptDecoder.create();if(!current())return;
  const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}},audio:false});
  if(!current()){next.getTracks().forEach(t=>t.stop());return;}
  stream=next;starting=false;camera.srcObject=stream;camera.hidden=false;
  next.getVideoTracks?.().forEach(track=>track.addEventListener('ended',()=>{if(current()){stop();status('Camera disconnected. Scan again or enter the receipt ID.');}},{once:true}));
  await camera.play();if(!current())return;
  scan.textContent='Stop camera';status('Point the camera at the receipt QR code.');
  const loop=async()=>{
   if(!current())return;
   try{
    const codes=await detector.detect(camera);if(!current())return;
    const ref=codes.find(code=>typeof code.rawValue==='string'&&accepted(code.rawValue))?.rawValue;
    if(ref){input.value=ref;stop();void verify();return;}
    if(codes.length)status('This is not a Hotel OS receipt QR. Scan the correct receipt or enter its ID.');
   }catch{if(current()){stop();status('QR decoding failed. Enter the receipt ID instead.');}return;}
   if(current())scanTimer=setTimeout(loop,400);
  };
  scanTimer=setTimeout(loop,150);
 }catch(error){if(current()){stop();status(error.name==='NotAllowedError'?'Camera permission denied. Enter the receipt ID instead.':error.message||'Camera unavailable. Enter the receipt ID instead.');}}
};
$('signOut')?.addEventListener('click',clear);window.addEventListener('pagehide',clear);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&(stream||starting)){stop();status('Camera stopped. Scan again or enter the receipt ID.');}});
function verifyFromQueue(ref){if(busy)return;invalidate();scan.disabled=false;input.value=ref;$('verifyReceipt').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});void verify();}
function orders(){return window.HotelFoodQueue?.refresh();}
function openQueue(){
 const run=serial,scope=embedded?staffScope():null;
 if(embedded&&!['owner','manager','accountant','restaurant'].includes(role))return;
 window.HotelFoodQueue?.open({scope,role,token,current:()=>serial===run&&(!embedded||staffCurrent(scope)),verify:verifyFromQueue,...(embedded?{mutate:operations,members:()=>operations('staff_memberships')}:{})});
}
if(!embedded)new MutationObserver(()=>{if($('staffReport').hidden)clear();else openQueue()}).observe($('staffReport'),{attributes:true,attributeFilter:['hidden']});
function clear(){serial++;role=null;stop();invalidate();scan.disabled=false;result.textContent='';input.value='';window.HotelFoodQueue?.clear();}
function open(nextRole){clear();role=nextRole;openQueue();$('receiptId').placeholder=role==='restaurant'?'Food receipt or signed identifier':role==='front_desk'?'Room receipt or stay identifier':'Receipt ID or signed identifier';}
window.HotelReceiptTools={open,clear};
})();
