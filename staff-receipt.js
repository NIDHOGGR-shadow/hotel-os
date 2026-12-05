'use strict';(()=>{const $=id=>document.getElementById(id);let selected=null,busy=false,stream=null,scanTimer=null;const result=$('receiptResult');const embedded=!!$('financePanel');let role=null,serial=0;const token=async()=>{if(embedded)return withToken();try{return JSON.parse(sessionStorage.getItem('hotel_os_finance_session_v1')||'null')?.token}catch{return null}};
function stop(){if(scanTimer)clearInterval(scanTimer);scanTimer=null;stream?.getTracks().forEach(t=>t.stop());stream=null;$('receiptCamera').hidden=true;$('scanReceipt').textContent='Scan QR'}
async function verify(redeem=false){if(busy)return;const run=serial;const ref=redeem?selected:$('receiptId').value.trim();if(!ref)return;busy=true;$('redeemReceipt').hidden=true;result.textContent='Checking the payment provider…';try{const headers={Authorization:'Bearer '+((await token())||'')};let url='/api/admin-reconciliation?service=receipt';let opts={headers,cache:'no-store'};if(redeem){opts={...opts,method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({reference:ref})}}else url+='&reference='+encodeURIComponent(ref);const r=await fetch(url,opts);const d=await r.json();if(run!==serial)return;if(!r.ok)throw Error(d.error||'Verification unavailable');selected=d.reference;result.textContent=(d.verified?'PAYMENT VERIFIED':'PAYMENT NOT VERIFIED')+' • '+new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(d.amountMinor/100)+(d.item?' • '+d.quantity+' × '+d.item+' • '+d.delivery:'')+(d.redeemedAt?' • Already served / checked in at '+new Date(d.redeemedAt).toLocaleString():' • Not yet redeemed');$('redeemReceipt').hidden=!d.verified||!!d.redeemedAt||d.canRedeem===false}catch(e){if(run===serial){result.textContent=e.message;selected=null}}finally{if(run===serial)busy=false}}
$('verifyReceipt').onsubmit=e=>{e.preventDefault();verify()};$('redeemReceipt').onclick=()=>{if(selected&&confirm('Mark this verified receipt as redeemed?'))verify(true)};
$('scanReceipt').onclick=async()=>{if(stream){stop();return}try{if(!('BarcodeDetector'in window))throw Error('Camera QR scanning is not supported here. Use your phone camera or enter the receipt ID.');const detector=new BarcodeDetector({formats:['qr_code']});stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});const video=$('receiptCamera');video.srcObject=stream;video.hidden=false;await video.play();$('scanReceipt').textContent='Stop camera';let detecting=false;scanTimer=setInterval(async()=>{if(detecting)return;detecting=true;try{for(const code of await detector.detect(video)){if(/^(food-|hotel-)[a-f0-9-]{36}$/.test(code.rawValue)){$('receiptId').value=code.rawValue;stop();verify();break}}}catch{}finally{detecting=false}},400)}catch(e){stop();result.textContent=e.message}};$('signOut')?.addEventListener('click',clear);window.addEventListener('pagehide',stop);
const foodStages={received:'Awaiting preparation',preparing:'Preparing',ready:'Ready for service'};
function preparationButton(order,run,status){
 const next=order.preparation_status==='received'?'preparing':order.preparation_status==='preparing'?'ready':null;
 if(!embedded||!['owner','manager','restaurant'].includes(role)||order.redeemedAt||!next)return null;
 const button=document.createElement('button');
 button.type='button';button.className='button outline';
 button.textContent=next==='preparing'?'Start preparing':'Mark ready for service';
 button.onclick=async()=>{
  if(serial!==run||button.disabled)return;
  button.disabled=true;
  try{
   await operations('update_food_preparation',{p_property:config.propertyId,p_reference:order.reference,p_status:next});
   if(serial===run)await orders();
  }catch(error){if(serial===run)status.textContent=error.message||'Could not update preparation.';}
  finally{button.disabled=false;}
 };
 return button;
}
function handoffButton(order,run,status){
 if(!embedded||!['owner','manager','restaurant'].includes(role)||order.redeemedAt||order.preparation_status!=='ready'||!['waiting','in_progress','exception'].includes(order.handoff_status))return null;
 const wrap=document.createElement('div');wrap.style.cssText='display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:8px';
 if(order.handoff_status==='in_progress'){
  const form=document.createElement('form');form.style.cssText='display:flex;gap:8px;flex-wrap:wrap;align-items:flex-end';
  const label=document.createElement('label');label.textContent='Delivery issue';
  const note=document.createElement('input');note.type='text';note.maxLength=1000;note.minLength=10;note.required=true;note.placeholder='Describe the handoff issue';note.setAttribute('aria-label','Delivery issue details');
  const button=document.createElement('button');button.type='submit';button.className='button outline';button.textContent='Report issue';
  label.append(note);form.append(label,button);form.onsubmit=async event=>{event.preventDefault();if(serial!==run||button.disabled)return;button.disabled=true;try{await operations('update_food_handoff',{p_property:config.propertyId,p_reference:order.reference,p_status:'exception',p_note:note.value.trim(),p_version:order.handoff_version});await orders()}catch(error){status.textContent=(error.message||'Could not report the delivery issue.')+' Refresh orders and try again.'}finally{button.disabled=false}};wrap.append(form);
 }else{
  const button=document.createElement('button');button.type='button';button.className='button outline';button.textContent=order.handoff_status==='exception'?'Resume handoff':'Start handoff';
  button.onclick=async()=>{if(serial!==run||button.disabled)return;button.disabled=true;try{await operations('update_food_handoff',{p_property:config.propertyId,p_reference:order.reference,p_status:'in_progress',p_note:'',p_version:order.handoff_version});await orders()}catch(error){status.textContent=(error.message||'Could not update the handoff.')+' Refresh orders and try again.'}finally{button.disabled=false}};wrap.append(button);
 }
 return wrap;
}
async function orders(){const run=serial;if(embedded&&!['owner','manager','accountant','restaurant'].includes(role))return;const target=$('foodOrdersList'),status=$('foodOrdersStatus');try{const r=await fetch('/api/admin-reconciliation?service=food-orders',{headers:{Authorization:'Bearer '+((await token())||'')},cache:'no-store'});const d=await r.json();if(run!==serial)return;if(!r.ok)throw Error(d.error);target.replaceChildren();for(const x of d.orders){const row=document.createElement('div');row.style.cssText='padding:12px 0;border-bottom:1px solid #ddd';const p=document.createElement('p');const stage=x.redeemedAt||x.handoff_status==='delivered'?'Delivered':x.handoff_status==='exception'?'Delivery issue — '+(x.handoff_issue_note||'follow up required'):x.handoff_status==='in_progress'?'Handoff in progress':foodStages[x.preparation_status]||'Awaiting service';p.textContent=x.quantity+' × '+x.item_name+' • '+x.delivery_kind+' '+x.delivery_label+' • '+stage;const btn=document.createElement('button');btn.type='button';btn.className='button outline';btn.textContent=x.reference;btn.style.cssText='overflow-wrap:anywhere;white-space:normal;text-transform:none';btn.onclick=()=>{$('receiptId').value=x.reference;$('verifyReceipt').scrollIntoView({behavior:'smooth'});verify()};row.append(p,btn);const prep=preparationButton(x,run,status);if(prep)row.append(prep);const handoff=handoffButton(x,run,status);if(handoff)row.append(handoff);target.append(row)}status.textContent=d.orders.length?d.orders.length+' recorded paid orders':'No paid food orders yet.'}catch(e){if(run===serial)status.textContent=e.message||'Unable to load orders'}}
$('refreshFoodOrders').onclick=orders;if(!embedded)new MutationObserver(()=>{if(!$('staffReport').hidden)orders()}).observe($('staffReport'),{attributes:true,attributeFilter:['hidden']});
function clear(){serial++;busy=false;role=null;stop();selected=null;result.textContent='';$('receiptId').value='';$('redeemReceipt').hidden=true;$('foodOrdersList').replaceChildren();$('foodOrdersStatus').textContent=''}
function open(nextRole){clear();role=nextRole;if(['owner','manager','accountant','restaurant'].includes(role))void orders();$('receiptId').placeholder=role==='restaurant'?'food-…':role==='front_desk'?'hotel-…':'food-… or hotel-…'}
window.HotelReceiptTools={open,clear};
})();
