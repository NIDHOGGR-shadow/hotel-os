'use strict';
(() => {
 const status=document.getElementById('stay-status');
 const dates=document.getElementById('stay-dates');
 const retry=document.getElementById('stay-refresh');
 const form=document.getElementById('stay-change'),changeStatus=document.getElementById('stay-change-status');
 const replacement=document.getElementById('stay-replacement'),message=document.getElementById('stay-change-message');
 const replacementCheckIn=document.getElementById('stay-new-in'),replacementCheckOut=document.getElementById('stay-new-out');
 const quoteButton=document.getElementById('stay-price-quote-button'),quoteStatus=document.getElementById('stay-price-quote-status');
 const quoteConsent=document.getElementById('stay-price-consent'),quoteConsentCheck=document.getElementById('stay-price-consent-check');
 const quoteSummary=document.getElementById('stay-price-quote-summary');
 const handoff=document.getElementById('stay-handoff'),handoffButton=document.getElementById('stay-handoff-button');
 const handoffStatus=document.getElementById('stay-handoff-status');
 let handoffCategory=null,handoffKey=null;
 const folio=document.getElementById('stay-folio'),folioButton=document.getElementById('stay-folio-button');
 const folioStatus=document.getElementById('stay-folio-status'),folioEntries=document.getElementById('stay-folio-entries');
 const statementButton=document.getElementById('stay-statement-button'),statementStatus=document.getElementById('stay-statement-status');
 const profile=document.getElementById('stay-profile'),profileButton=document.getElementById('stay-profile-button');
 const profileStatus=document.getElementById('stay-profile-status'),profileDetails=document.getElementById('stay-profile-details');
 const consentForm=document.getElementById('stay-consent'),marketingConsent=document.getElementById('stay-marketing-consent');
 const consentStatus=document.getElementById('stay-consent-status'),contactForm=document.getElementById('stay-contact-change');
 const contactStatus=document.getElementById('stay-contact-status'),dataActions=document.getElementById('stay-data-actions');
 const dataStatus=document.getElementById('stay-data-status'),endAccess=document.getElementById('stay-end-access');
 const folioLabels={room_charge:'Room charge',restaurant_charge:'Restaurant charge',adjustment:'Adjustment',
  payment:'Payment',refund:'Refund',reversal:'Reversal'};
 let folioRequest=0;
 let statementRequest=0;
 const submit=form.querySelector('button[type="submit"]');
 let activeQuote=null,quoteSequence=0,changeInFlight=false;
 const clearQuote=()=>{
  activeQuote=null;quoteConsent.hidden=true;quoteConsentCheck.checked=false;quoteSummary.textContent='';quoteStatus.textContent='';
  quoteSequence++;syncSubmit();
 };
 const sameQuoteDates=()=>activeQuote&&activeQuote.checkIn===replacementCheckIn.value&&activeQuote.checkOut===replacementCheckOut.value;
 function syncSubmit(){submit.disabled=changeInFlight||(form.elements.kind.value==='reschedule'&&!(sameQuoteDates()&&quoteConsentCheck.checked));}
 const changeLabels={pending:'Awaiting hotel approval',executing:'Approved and being processed',executed:'Completed by the hotel',
  declined:'Declined by the hotel',expired:'Response window elapsed',review_required:'Hotel review required'};
 const showDates=()=>{
  replacement.hidden=form.elements.kind.value==='cancel';replacement.disabled=replacement.hidden;
  document.getElementById('stay-price-quote').hidden=replacement.hidden;
  clearQuote();
 };
 form.elements.kind.addEventListener('change',showDates);
 replacementCheckIn.addEventListener('input',clearQuote);
 replacementCheckOut.addEventListener('input',clearQuote);
 quoteConsentCheck.addEventListener('change',syncSubmit);
 showDates();
 const formatMoney=minor=>{
  const amount=BigInt(minor),whole=amount/100n,cents=(amount<0n?-amount:amount)%100n;
  return new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN',maximumFractionDigits:0}).format(whole)+'.'+String(cents).padStart(2,'0');
 };
 quoteButton.addEventListener('click',async()=>{
  if(!attempt||quoteButton.disabled||changeInFlight)return;
  if(!replacementCheckIn.value||!replacementCheckOut.value){
   quoteStatus.textContent='Choose both check-in and check-out dates before requesting the room-price estimate.';
   (!replacementCheckIn.value?replacementCheckIn:replacementCheckOut).focus?.();return;
  }
  if(replacementCheckOut.value<=replacementCheckIn.value){
   quoteStatus.textContent='Check-out must be later than check-in.';replacementCheckOut.focus?.();return;
  }
  clearQuote();const sequence=quoteSequence,epoch=accessEpoch;quoteButton.disabled=true;quoteStatus.textContent='Checking the current room-price estimate…';
  try{
   const response=await send({view:'quote',quote:{checkIn:replacementCheckIn.value,checkOut:replacementCheckOut.value}});
   const data=await response.json();
   if(epoch!==accessEpoch||sequence!==quoteSequence)return;
   if(!response.ok||data.currency!=='NGN'||data.checkIn!==replacementCheckIn.value||data.checkOut!==replacementCheckOut.value||
      !Number.isSafeInteger(data.originalTotalMinor)||!Number.isSafeInteger(data.replacementTotalMinor)||
      !Number.isSafeInteger(data.differenceMinor)||!Number.isSafeInteger(data.nightlyRateMinor)||!Number.isInteger(data.nights)||
      data.nights<1||data.nights>30||data.replacementTotalMinor!==data.nightlyRateMinor*data.nights||
      data.differenceMinor!==data.replacementTotalMinor-data.originalTotalMinor||data.availability!=='subject_to_hotel_approval')
    throw Error(data.error||'Could not estimate the replacement room price. Please try again.');
   if(sequence!==quoteSequence)return;
   activeQuote=data;quoteConsent.hidden=false;
   const delta=data.differenceMinor,comparison=delta>0?'increase of '+formatMoney(delta):delta<0?'decrease of '+formatMoney(-delta):'no price change';
   quoteSummary.textContent='Current booked total: '+formatMoney(data.originalTotalMinor)+'. Estimated replacement room total: '+formatMoney(data.replacementTotalMinor)+' ('+comparison+'). The hotel must confirm availability and approve the request.';
   quoteStatus.textContent='Estimate checked. Accept the amount to send the request.';
  }catch(error){if(epoch===accessEpoch&&sequence===quoteSequence)quoteStatus.textContent=error.message||'Could not estimate the replacement room price. Please try again.';}
  finally{if(epoch===accessEpoch){quoteButton.disabled=false;syncSubmit();}}
 });
 let submittedFingerprint=null,requestId=null;
 const labels={confirmed:'Confirmed',checked_in:'Checked in',checked_out:'Checked out',cancelled:'Cancelled',no_show:'Marked as no-show'};
 const transferForm=document.getElementById('stay-transfer-open'),transferInput=document.getElementById('stay-transfer-input');
 const transferCreate=document.getElementById('stay-transfer-create'),transferButton=document.getElementById('stay-transfer-button');
 const transferStatus=document.getElementById('stay-transfer-status'),transferOutput=document.getElementById('stay-transfer-output');
 const transferValue=document.getElementById('stay-transfer-value');
 const transferClose=document.getElementById('stay-transfer-close');
 const transferKey='hotel-os.read-only-stay-transfer.v1';
 const accessMode=document.getElementById('stay-access-mode');
 const activityKey='hotel-os.guest-access-last-active.v1',accessTtl=30*60*1000;
 let attempt=null,transferCode=null,createdTransferCode=null,accessEpoch=0,loadEpoch=0;
 let contactAttempt=null,lastActivity=Date.now();const dataRequestKeys=new Map();
 try{
  attempt=sessionStorage.getItem('hotel-os.room-checkout-attempt.v1');
  const last=Number(sessionStorage.getItem(activityKey));
  if(attempt&&last&&Date.now()-last>accessTtl){sessionStorage.removeItem('hotel-os.room-checkout-attempt.v1');sessionStorage.removeItem(activityKey);attempt=null;}
  else if(attempt)sessionStorage.setItem(activityKey,String(Date.now()));
  if(!attempt)transferCode=sessionStorage.getItem(transferKey);
 }catch{}
 transferForm.hidden=!!attempt;
 if(endAccess)endAccess.hidden=!attempt&&!transferCode;
 transferClose.addEventListener('click',()=>{
  const code=attempt?createdTransferCode:transferCode;
  if(!code||transferClose.disabled)return;
  const epoch=accessEpoch;transferClose.disabled=true;
  status.textContent='Revoking this access code…';
  void send({revokeTransfer:true},code).then(async response=>{
   const data=await response.json();
   if(epoch!==accessEpoch)return;
   if(!response.ok||data.revoked!==true)throw Error('Access could not be revoked. Try again.');
   if(attempt){
    createdTransferCode=null;transferClose.hidden=true;transferOutput.hidden=true;transferValue.value='';
    transferButton.disabled=false;
    status.textContent='Access code revoked. It can no longer view this stay.';
   }else{
    try{sessionStorage.removeItem(transferKey);}catch{}
    transferCode=null;
    location.reload();
   }
  }).catch(error=>{
   if(epoch!==accessEpoch)return;
   status.textContent=error.message||'Access could not be revoked. Try again.';
   transferClose.disabled=false;
  });
 });
 transferForm.addEventListener('submit',async event=>{
  event.preventDefault();
  if(retry.disabled||attempt)return;
  accessEpoch++;transferCode=transferInput.value.trim();
  transferInput.value='';
  if(endAccess)endAccess.hidden=false;
  await load();
 });
 transferButton.addEventListener('click',async()=>{
  if(!attempt||transferButton.disabled)return;
  const epoch=accessEpoch;transferButton.disabled=true;
  transferOutput.hidden=true;
  transferValue.value='';
  transferStatus.textContent='Creating access code…';
  try{
   const response=await send({view:'transfer'}),data=await response.json();
   if(epoch!==accessEpoch)return;
   if(!response.ok||typeof data.code!=='string'||!Number.isSafeInteger(data.expiresAt))throw Error('Unavailable');
   transferValue.value=data.code;
   createdTransferCode=data.code;
   transferOutput.hidden=false;
   transferClose.textContent='Revoke access code';
   transferClose.hidden=false;transferClose.disabled=false;
   transferStatus.textContent='Open My Stay on the other device and paste this code. It expires in 15 minutes. Creating another code replaces this one.';
   transferValue.focus();
   transferValue.select();
  }catch{
   if(epoch!==accessEpoch)return;
   if(createdTransferCode){transferValue.value=createdTransferCode;transferOutput.hidden=false;}
   transferStatus.textContent='Could not create an access code. Please try again.';
  }
  finally{if(epoch===accessEpoch)transferButton.disabled=false;}
 });
 const displayDate=value=>new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z'));
 const send=(fields,explicitTransferCode=null)=>fetch('/api/guest-stay',{
  method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Accept:'application/json'},
  body:JSON.stringify({...(explicitTransferCode?{transferCode:explicitTransferCode}:attempt?{checkoutAttemptId:attempt}:{transferCode}),...fields}),signal:AbortSignal.timeout(20000)
 });
 const expired=()=>!!attempt&&Date.now()-lastActivity>=accessTtl;
 const touch=()=>{
  if(!attempt)return;
  // An interaction after an idle/background period must not renew expired local access.
  if(expired()){endAccess?.click();return;}
  lastActivity=Date.now();try{sessionStorage.setItem(activityKey,String(lastActivity));}catch{}
 };
 for(const eventName of ['pointerdown','keydown'])document.addEventListener?.(eventName,touch,{passive:true});
 document.addEventListener?.('visibilitychange',()=>{if(document.visibilityState==='visible'&&expired())endAccess?.click();});
 const reviewPanel=document.getElementById('stay-review');
 const reviewForm=document.getElementById('stay-review-form'),reviewLoad=document.getElementById('stay-review-load'),reviewWithdraw=document.getElementById('stay-review-withdraw'),reviewStatus=document.getElementById('stay-review-status');
 let reviewGeneration=0,reviewBusy=false,reviewReady=false;
 function clearReview(){
  ++reviewGeneration;reviewReady=false;reviewBusy=false;if(!reviewPanel)return;
  reviewPanel.hidden=true;reviewForm.hidden=true;reviewForm.reset();reviewLoad.disabled=false;reviewWithdraw.disabled=false;reviewWithdraw.hidden=true;reviewStatus.textContent='';
  document.getElementById('stay-review-record').hidden=true;document.getElementById('stay-review-rating').textContent='';document.getElementById('stay-review-comment').textContent='';
  reviewForm.querySelector('button').disabled=false;
 }
 async function reviewOperation(fields){
  if(!attempt||expired()||!reviewPanel||reviewPanel.hidden||reviewBusy)return;
  const epoch=accessEpoch,id=++reviewGeneration;reviewBusy=true;reviewReady=false;
  const submit=reviewForm.querySelector('button');reviewLoad.disabled=true;reviewWithdraw.disabled=true;submit.disabled=true;
  reviewStatus.textContent='Checking review…';
  try{
   const response=await send(fields),data=await response.json();if(epoch!==accessEpoch||id!==reviewGeneration)return;
   if(!response.ok||!data||!['not_submitted','pending','published','rejected','hidden','withdrawn'].includes(data.status))throw Error('Review status could not be confirmed. Check status before retrying.');
   if(!['not_submitted','withdrawn'].includes(data.status)&&(!Number.isInteger(data.rating)||data.rating<1||data.rating>5||typeof data.comment!=='string'||data.comment.length>1500))throw Error('Review response is invalid. Check status again.');
   const labels={not_submitted:'No review submitted yet.',pending:'Submitted for moderation. Not public yet.',published:'Published on the hotel website.',rejected:'Not approved for publication.',hidden:'Removed from the public website by the hotel.',withdrawn:'Consent withdrawn. Your rating and text are no longer published.'};
   reviewStatus.textContent=labels[data.status];reviewReady=true;reviewForm.hidden=data.status!=='not_submitted';reviewWithdraw.hidden=['not_submitted','withdrawn'].includes(data.status);
   const record=document.getElementById('stay-review-record');record.hidden=reviewWithdraw.hidden;
   document.getElementById('stay-review-rating').textContent=record.hidden?'':data.rating+' / 5';document.getElementById('stay-review-comment').textContent=record.hidden?'':data.comment;
   if(reviewForm.hidden)reviewForm.reset();
  }catch(error){if(epoch===accessEpoch&&id===reviewGeneration){reviewStatus.textContent=error.message||'Check review status again.';reviewForm.hidden=true;reviewWithdraw.hidden=true;}}
  finally{if(epoch===accessEpoch&&id===reviewGeneration){reviewBusy=false;reviewLoad.disabled=false;reviewWithdraw.disabled=!reviewReady;submit.disabled=!reviewReady;}}
 }
 reviewLoad?.addEventListener('click',()=>reviewOperation({view:'review'}));
 reviewForm?.addEventListener('submit',event=>{event.preventDefault();if(!reviewReady||reviewForm.hidden||!reviewForm.reportValidity())return;const f=new FormData(reviewForm),comment=String(f.get('comment')||'').trim();if(comment.length<10||/[\u0000-\u001f\u007f]/u.test(comment)){reviewStatus.textContent='Enter at least 10 characters of single-line review text.';return;}void reviewOperation({review:{action:'submit',rating:Number(f.get('rating')),comment,consentVersion:f.get('consent')?1:0}});});
 reviewWithdraw?.addEventListener('click',()=>{if(reviewReady&&!reviewWithdraw.hidden&&window.confirm('Withdraw consent and remove your review? You cannot submit a replacement for this stay.'))void reviewOperation({review:{action:'withdraw'}});});
 const clearProfile=()=>{
  if(!profile)return;
  profileDetails.hidden=true;consentForm.hidden=true;contactForm.hidden=true;dataActions.hidden=true;
  for(const id of ['stay-profile-name','stay-profile-email','stay-profile-phone'])document.getElementById(id).textContent='';
  marketingConsent.checked=false;
  profileStatus.textContent='';consentStatus.textContent='';contactStatus.textContent='';dataStatus.textContent='';
 };
 profileButton?.addEventListener('click',async()=>{
  if(!attempt||profileButton.disabled)return;
  const epoch=accessEpoch,view=loadEpoch;clearProfile();profileButton.disabled=true;profileStatus.textContent='Checking your verified profile…';
  try{
   const response=await send({view:'profile'}),data=await response.json();
   if(epoch!==accessEpoch||view!==loadEpoch)return;
   if(!response.ok||data.access!=='accountless'||typeof data.name!=='string'||typeof data.marketing!=='boolean')throw Error(data.error||'Profile unavailable.');
   document.getElementById('stay-profile-name').textContent=data.name;
   document.getElementById('stay-profile-email').textContent=data.email||'Not provided';
   document.getElementById('stay-profile-phone').textContent=data.phone||'Not provided';
   marketingConsent.checked=data.marketing;profileDetails.hidden=false;consentForm.hidden=false;contactForm.hidden=false;dataActions.hidden=false;
   profileStatus.textContent='Profile loaded for this verified checkout tab.';
  }catch(error){if(epoch===accessEpoch&&view===loadEpoch)profileStatus.textContent=error.message||'Profile unavailable. Please try again.';}
  finally{if(epoch===accessEpoch)profileButton.disabled=false;}
 });
 consentForm?.addEventListener('submit',async event=>{
  event.preventDefault();const button=consentForm.querySelector('button');if(!attempt||button.disabled||consentForm.hidden)return;
  const epoch=accessEpoch,desired=marketingConsent.checked;button.disabled=true;marketingConsent.disabled=true;consentStatus.textContent='Saving preference…';
  try{const response=await send({consent:{marketing:desired}}),data=await response.json();
   if(epoch!==accessEpoch)return;
   if(!response.ok||data.saved!==true||typeof data.marketing!=='boolean')throw Error(data.error||'Could not save the preference.');
   marketingConsent.checked=data.marketing;consentStatus.textContent=data.marketing?'Optional hotel news and offers allowed.':'Optional hotel news and offers declined.';
  }catch(error){if(epoch===accessEpoch)consentStatus.textContent=error.message||'Could not save the preference.';}finally{if(epoch===accessEpoch){button.disabled=false;marketingConsent.disabled=false;}}
 });
 contactForm?.addEventListener('submit',async event=>{
  event.preventDefault();const email=document.getElementById('stay-profile-new-email').value.trim();
  const phone=document.getElementById('stay-profile-new-phone').value.trim(),button=contactForm.querySelector('button');
  if(!attempt||button.disabled||contactForm.hidden||!contactForm.reportValidity())return;
  if(!email&&!phone){contactStatus.textContent='Enter a new email or phone number.';return;}
  const epoch=accessEpoch,fingerprint=JSON.stringify([email,phone]);
  if(contactAttempt?.fingerprint!==fingerprint)contactAttempt={fingerprint,requestId:crypto.randomUUID()};
  const requestId=contactAttempt.requestId;button.disabled=true;contactStatus.textContent='Sending request for hotel review…';
  try{const response=await send({privacyRequest:{requestId,kind:'contact_change',email,phone}}),data=await response.json();
   if(epoch!==accessEpoch)return;
   if(!response.ok||data.recorded!==true||data.requestId!==requestId)throw Error(data.error||'Could not record the request.');
   contactAttempt=null;contactForm.reset();contactStatus.textContent='Contact-change request recorded. Your current details remain active until hotel review.';
  }catch(error){if(epoch===accessEpoch)contactStatus.textContent=error.message||'Could not record the request. Retry the same details to recover your request.';}finally{if(epoch===accessEpoch)button.disabled=false;}
 });
 const requestData=async kind=>{
  const button=kind==='data_access'?document.getElementById('stay-data-access'):document.getElementById('stay-data-erasure');
  if(!attempt||button.disabled||dataActions.hidden)return;
  const epoch=accessEpoch;
  if(!dataRequestKeys.has(kind))dataRequestKeys.set(kind,crypto.randomUUID());
  const requestId=dataRequestKeys.get(kind);button.disabled=true;dataStatus.textContent='Recording your request…';
  try{const response=await send({privacyRequest:{requestId,kind,email:null,phone:null}}),data=await response.json();
   if(epoch!==accessEpoch)return;
   if(!response.ok||data.recorded!==true||data.requestId!==requestId)throw Error(data.error||'Could not record the request.');
   dataStatus.textContent=kind==='data_access'?'Data-access request recorded for hotel review.':'Deletion request recorded. Required booking and financial retention still applies.';
  }catch(error){if(epoch===accessEpoch)dataStatus.textContent=error.message||'Could not record the request. Please retry.';}finally{if(epoch===accessEpoch)button.disabled=false;}
 };
 document.getElementById('stay-data-access')?.addEventListener('click',()=>requestData('data_access'));
 document.getElementById('stay-data-erasure')?.addEventListener('click',()=>requestData('data_erasure'));
 endAccess?.addEventListener('click',()=>{
  accessEpoch++;loadEpoch++;folioRequest++;statementRequest++;
  globalThis.HotelStayExtras?.clear(true);
  try{sessionStorage.removeItem('hotel-os.room-checkout-attempt.v1');sessionStorage.removeItem(activityKey);sessionStorage.removeItem(transferKey);}catch{}
  attempt=null;transferCode=null;createdTransferCode=null;contactAttempt=null;dataRequestKeys.clear();
  transferInput.value='';if(accessMode){accessMode.hidden=true;accessMode.textContent='';}
  changeInFlight=false;clearQuote();submittedFingerprint=null;requestId=null;handoffKey=null;handoffCategory=null;
  clearProfile();clearReview();contactForm?.reset();form.reset();profile.hidden=true;dates.hidden=true;folio.hidden=true;handoff.hidden=true;form.hidden=true;transferCreate.hidden=true;
  for(const id of ['stay-check-in','stay-check-out'])document.getElementById(id).textContent='';
  changeStatus.hidden=true;changeStatus.textContent='';message.textContent='';
  folioEntries.replaceChildren();folioStatus.textContent='';if(statementStatus)statementStatus.textContent='';
  handoffStatus.textContent='';transferOutput.hidden=true;transferValue.value='';transferStatus.textContent='';transferClose.hidden=true;
  for(const control of [retry,profileButton,folioButton,statementButton,transferClose,transferButton,quoteButton,handoffButton,marketingConsent,consentForm?.querySelector('button'),contactForm?.querySelector('button'),document.getElementById('stay-data-access'),document.getElementById('stay-data-erasure')])if(control)control.disabled=false;
  retry.hidden=true;endAccess.hidden=true;transferForm.hidden=false;status.textContent='Access ended on this tab. Use a new authorized access method or contact the hotel.';
 });
 globalThis.setInterval?.(()=>{
  if(expired())endAccess?.click();
 },60000);
 handoffButton.addEventListener('click',async()=>{
  if(!attempt||!handoffCategory||handoffButton.disabled||handoffButton.hidden||handoff.hidden)return;
  if(handoffKey?.category!==handoffCategory)handoffKey={category:handoffCategory,requestId:crypto.randomUUID()};
  const epoch=accessEpoch;handoffButton.disabled=true;retry.disabled=true;
  handoffStatus.textContent='Sending request to front desk…';
  try{
   const response=await send({handoff:handoffKey}),data=await response.json();
   if(epoch!==accessEpoch)return;
   if(!response.ok||data.recorded!==true)throw Error(data.error||'Could not confirm receipt. Please try again.');
   await load();
  }catch(error){if(epoch===accessEpoch)handoffStatus.textContent=error.message||'Could not confirm receipt. Please try again.';}
  finally{if(epoch===accessEpoch){handoffButton.disabled=false;retry.disabled=false;}}
 });
 folioButton.addEventListener('click',async()=>{
  if(!attempt||folioButton.disabled||folio.hidden)return;
  const request=++folioRequest;
  folioButton.disabled=true;
  folioEntries.replaceChildren();
  folioStatus.textContent='Checking recent entries…';
  try{
   const response=await send({view:'folio'});
   if(!response.ok)throw Error('Folio unavailable');
   const data=await response.json();
   if(request!==folioRequest)return;
   if(data.currency!=='NGN'||!Array.isArray(data.entries)||data.entries.length>50||typeof data.hasMore!=='boolean'||
    (data.hasMore&&data.entries.length!==50))throw Error('Invalid folio');
   const amount=new Intl.NumberFormat('en-NG',{style:'currency',currency:data.currency});
   const postedDate=new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeZone:'Africa/Lagos'});
   const entries=data.entries.map(entry=>{
    // The API returns nonnegative minor-unit magnitudes for all kinds, including refunds.
    if(!entry||!Object.hasOwn(folioLabels,entry.kind)||!Number.isSafeInteger(entry.amountMinor)||entry.amountMinor<0||
     typeof entry.postedAt!=='string'||!Number.isFinite(Date.parse(entry.postedAt)))throw Error('Invalid entry');
    const minor=BigInt(entry.amountMinor);
    const formatted=amount.formatToParts(minor/100n).map(part=>part.type==='fraction'?String(minor%100n).padStart(2,'0'):part.value).join('');
    const line=document.createElement('li');
    line.textContent=folioLabels[entry.kind]+' · '+formatted+' · '+postedDate.format(new Date(entry.postedAt));
    return line;
   });
   folioEntries.replaceChildren(...entries);
   folioStatus.textContent=(entries.length?(data.hasMore?'Showing the latest 50 posted entries; older entries omitted.':'Posted entries loaded.'):
    'No posted entries are available for this stay.')+' Balance unavailable. These entries are not a complete statement.';
  }catch{
   if(request===folioRequest)folioStatus.textContent='Could not load recent entries. Balance unavailable. Please try again.';
  }finally{if(request===folioRequest)folioButton.disabled=false;}
 });
 statementButton?.addEventListener('click',async()=>{
  if(!attempt||statementButton.disabled||folio.hidden)return;
  const generation=++statementRequest;
  statementButton.disabled=true;
  statementStatus.textContent='Preparing your folio statement…';
  try{
   const response=await send({view:'statement'});
   const data=await response.json();
   if(!attempt||generation!==statementRequest)return;
   if(!response.ok)throw Error(data.error||'The folio statement is unavailable.');
   const calendarDate=/^\d{4}-\d{2}-\d{2}$/;
   if(!/^[A-Z]{3}$/.test(data.currency)||!calendarDate.test(data.checkIn)||!calendarDate.test(data.checkOut)||
     !Number.isFinite(Date.parse(data.through))||!Array.isArray(data.entries)||data.entries.length>1000)throw Error('The folio statement is unavailable.');
   const totals=new Map();
   const entries=data.entries.map(entry=>{
    if(!entry||!Object.hasOwn(folioLabels,entry.kind)||!Number.isSafeInteger(entry.amountMinor)||entry.amountMinor<0||
      !Number.isFinite(Date.parse(entry.postedAt)))throw Error('Invalid statement entry');
    totals.set(entry.kind,(totals.get(entry.kind)??0n)+BigInt(entry.amountMinor));
    return [new Date(entry.postedAt).toISOString(),folioLabels[entry.kind],entry.amountMinor];
   });
   const rows=[['Hotel folio statement'],['Check-in',data.checkIn],['Check-out',data.checkOut],['Currency',data.currency],
    ['Statement through (UTC)',new Date(data.through).toISOString()],[],['Posted at (UTC)','Entry','Amount (minor units)'],...entries,[],
    ['Totals by entry type','Amount (minor units)'],...[...totals].map(([kind,total])=>[folioLabels[kind],total])];
   const csv=rows.map(row=>row.map(field=>'"'+String(field).replaceAll('"','""')+'"').join(',')).join('\r\n');
   const url=URL.createObjectURL(new Blob([csv+'\r\n'],{type:'text/csv;charset=utf-8'}));
   const link=document.createElement('a');link.href=url;link.download='hotel-folio-'+data.checkIn+'.csv';link.click();
   setTimeout(()=>URL.revokeObjectURL(url),1000);
   statementStatus.textContent='Folio statement downloaded.';
  }catch(error){if(attempt&&generation===statementRequest)statementStatus.textContent=error.message||'Could not download the statement. Please try again.';}
  finally{if(generation===statementRequest)statementButton.disabled=false;}
 });
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(!attempt||changeInFlight||submit.disabled||form.hidden||!form.reportValidity())return;
  const fields=new FormData(form);
  const change={kind:fields.get('kind'),reason:fields.get('reason').trim(),
   checkIn:fields.get('checkIn')||null,checkOut:fields.get('checkOut')||null,
   consentedTotalMinor:fields.get('kind')==='reschedule'&&sameQuoteDates()&&quoteConsentCheck.checked?activeQuote.replacementTotalMinor:null};
  const fingerprint=JSON.stringify(change);
  if(fingerprint!==submittedFingerprint){submittedFingerprint=fingerprint;requestId=crypto.randomUUID();}
  const epoch=accessEpoch;changeInFlight=true;syncSubmit();retry.disabled=true;
  message.textContent='Sending request for review…';
  try{
   const response=await send({change:{...change,requestId}});
   const data=await response.json();
   if(epoch!==accessEpoch)return;
   if(!response.ok||data.recorded!==true)throw Error(data.error||'Could not confirm receipt. Please retry.');
   message.textContent='Request sent. Your original stay remains in place during review.';
   form.reset();showDates();
   await load();
  }catch(error){if(epoch===accessEpoch)message.textContent=error.message||'Could not confirm receipt. Please retry.';}
  finally{if(epoch===accessEpoch){changeInFlight=false;syncSubmit();retry.disabled=false;}}
 });
 async function load(){
  if(!attempt&&!transferCode)return;
  const epoch=accessEpoch,view=++loadEpoch;clearQuote();globalThis.HotelStayExtras?.clear();
  if(accessMode){accessMode.hidden=true;accessMode.textContent='';}
  handoffCategory=null;
  retry.hidden=false;
  retry.disabled=true;
  dates.hidden=true;form.hidden=true;changeStatus.hidden=true;folio.hidden=true;handoff.hidden=true;transferCreate.hidden=true;if(profile)profile.hidden=true;clearProfile();clearReview();
  transferOutput.hidden=!createdTransferCode;transferValue.value=createdTransferCode||'';
  transferStatus.textContent=createdTransferCode?'A read-only access code is active for up to 15 minutes.': '';
  folioRequest++;folioButton.disabled=false;folioEntries.replaceChildren();folioStatus.textContent='';
  statementRequest++;if(statementButton){statementButton.disabled=false;statementButton.hidden=!attempt;statementStatus.textContent='';}
  status.textContent='Checking your reservation…';
  try{
   const response=await send();
   if(epoch!==accessEpoch||view!==loadEpoch)return;
   if(response.status===404){
    if(!attempt){
     transferCode=null;transferClose.hidden=true;
     transferForm.hidden=false;
     if(endAccess)endAccess.hidden=true;
     try{sessionStorage.removeItem(transferKey);}catch{}
    }
    status.textContent=attempt?'No verified stay is available yet. Check your payment status or contact the hotel.':
     'This access code is invalid or expired. Create a new code in the checkout tab.';
    return;
   }
   if(!response.ok)throw Error('Unavailable');
   const stay=await response.json();
   if(epoch!==accessEpoch||view!==loadEpoch)return;
   const validDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&new Date(value+'T00:00:00Z').toJSON()?.slice(0,10)===value;
   if(!stay||!Object.hasOwn(labels,stay.status)||!validDate(stay.checkIn)||!validDate(stay.checkOut)||stay.checkOut<=stay.checkIn)throw Error('Invalid stay record');
   document.getElementById('stay-check-in').textContent=displayDate(stay.checkIn);
   document.getElementById('stay-check-out').textContent=displayDate(stay.checkOut);
   status.textContent=labels[stay.status];
   dates.hidden=false;folio.hidden=!attempt;
   if(attempt){const original=attempt;globalThis.HotelStayExtras?.open({attempt:original,status:stay.status,current:()=>attempt===original&&epoch===accessEpoch&&view===loadEpoch&&!expired()&&!folio.hidden});}
   if(profile)profile.hidden=!attempt;if(reviewPanel)reviewPanel.hidden=!attempt||stay.status!=='checked_out';
   if(accessMode){accessMode.hidden=!!attempt;accessMode.textContent=attempt?'':'Read-only access: stay dates and status only. Open the original booking tab for payment records, personal details or requests.';}
   if(endAccess)endAccess.hidden=false;
   transferCreate.hidden=!attempt;
   transferClose.hidden=!!attempt&&!createdTransferCode;
   if(!attempt)transferClose.textContent='Revoke transferred access';
   transferForm.hidden=true;
   if(!attempt)try{sessionStorage.setItem(transferKey,transferCode);}catch{}
   const handoffRecord=stay.handoffStatus;
   handoffCategory=stay.status==='confirmed'?'arrival_handoff':stay.status==='checked_in'?'departure_handoff':null;
   const pending=handoffRecord?.status==='open'&&handoffRecord.category===handoffCategory;
   handoff.hidden=attempt?(!handoffCategory&&!handoffRecord):!handoffRecord;
   const handoffHelp=document.getElementById('stay-handoff-help');if(handoffHelp)handoffHelp.textContent=attempt?'Ask front desk to confirm your arrival or departure. Check-in requests are available during your reserved stay. Staff verify and update your stay.':'Read-only arrival or departure status.';
   handoffButton.hidden=!attempt||!handoffCategory||pending||(handoffRecord?.status==='cancelled'&&handoffRecord.category===handoffCategory);
   handoffButton.textContent=handoffCategory==='arrival_handoff'?'Request check-in':'Request check-out';
   if(pending)handoffStatus.textContent='Awaiting front desk confirmation.';
   else if(handoffRecord?.status==='open')handoffStatus.textContent='An earlier '+(handoffRecord.category==='arrival_handoff'?'arrival':'departure')+' request is still open. Contact front desk to reconcile it.';
   else if(handoffRecord?.status==='resolved')handoffStatus.textContent='Front desk confirmed your '+(handoffRecord.category==='arrival_handoff'?'arrival.':'departure.');
   else if(handoffRecord?.status==='cancelled')handoffStatus.textContent='Front desk could not confirm this request. Contact the hotel for assistance.';
   else handoffStatus.textContent='';
   const change=stay.changeStatus;
   changeStatus.hidden=!change||!Object.hasOwn(changeLabels,change.status);
   if(!changeStatus.hidden){
    changeStatus.textContent=(change.kind==='cancel'?'Cancellation: ':'Date change: ')+changeLabels[change.status];
    if(['pending','executing'].includes(change.status))
     changeStatus.textContent+=' The original stay remains unchanged until the hotel approves the request.';
    else if(change.status==='review_required')
     changeStatus.textContent+=' Your original stay is still active. Contact the hotel to complete this request; no cancellation or date change has been applied.';
    else if(['declined','expired'].includes(change.status))
     changeStatus.textContent+=' Your original stay remains active and unchanged. You can send a new request below if the booking terms allow, or contact the hotel for help.';
   }
   form.hidden=!attempt||stay.status!=='confirmed'||['pending','executing','review_required'].includes(change?.status);
   showDates();
  }catch{
   if(epoch===accessEpoch&&view===loadEpoch)status.textContent='Could not check your stay right now. Please try again.';
  }finally{if(epoch===accessEpoch&&view===loadEpoch)retry.disabled=false;}
 }
 retry.addEventListener('click',load);
 if(attempt||transferCode)void load();
 else status.textContent='No checkout is saved in this tab. Enter an access code or contact the hotel.';
})();
