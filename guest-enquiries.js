'use strict';
// Receipts are shown only after the server confirms the request was persisted.
(()=>{
  const forms=Array.from(document.querySelectorAll('[data-enquiry-form]'));
  if(!forms.length)return;
  const status=(form,text,kind='')=>{
    const area=form.querySelector('[data-form-status]');
    area.hidden=false;area.className='note status enquiry-status '+kind;
    area.textContent=text;
    return area;
  };
  const tracker=document.querySelector('#service-status');
  const trackingForm=tracker?.querySelector('[data-service-tracking-form]');
  const trackingKey='hotel-os-latest-service-request';
  const trackingLabels={
    open:'Received. The hotel team will review your request.',
    in_progress:'In progress. The hotel team is working on your request.',
    resolved:'The hotel team marked this request as resolved.',
    cancelled:'The hotel team closed this request as cancelled.'
  };
  const isTrackingReceipt=receipt=>/^HREQ-[A-F0-9]{16}$/.test(receipt?.reference||'')&&
    /^[a-f0-9]{64}$/.test(receipt?.token||'');
  let trackingReceipt=null,trackingVersion=0;
  if(tracker){
    try{
      const savedReceipt=JSON.parse(sessionStorage.getItem(trackingKey)||'null');
      if(isTrackingReceipt(savedReceipt))trackingReceipt=savedReceipt;
    }catch{/* Tracking can still work on this page when storage is unavailable. */}
  }
  function renderTracking(){
    if(!tracker||!trackingReceipt)return;
    trackingVersion++;
    tracker.querySelector('[data-check-service]').disabled=false;
    const reference=tracker.querySelector('[data-service-reference]');
    reference.hidden=false;
    reference.textContent='Request '+trackingReceipt.reference;
    if(trackingForm){
      trackingForm.elements.namedItem('reference').value=trackingReceipt.reference;
      trackingForm.elements.namedItem('token').value=trackingReceipt.token;
    }
    tracker.querySelector('[data-check-service]').hidden=false;
    const clear=tracker.querySelector('[data-clear-service]');if(clear)clear.hidden=false;
    tracker.querySelector('[data-service-status]').textContent='Check for the latest update from the hotel.';
  }
  trackingForm?.addEventListener('submit',event=>{
    event.preventDefault();
    if(!trackingForm.reportValidity())return;
    const values=new FormData(trackingForm);
    const receipt={reference:String(values.get('reference')||'').trim(),token:String(values.get('token')||'').trim()};
    if(!isTrackingReceipt(receipt))return;
    trackingReceipt=receipt;
    try{sessionStorage.setItem(trackingKey,JSON.stringify(receipt));}catch{}
    renderTracking();
    tracker.querySelector('[data-check-service]').click();
  });
  tracker?.querySelector('[data-check-service]').addEventListener('click',async event=>{
    const button=event.currentTarget,receipt=trackingReceipt;
    if(!receipt||button.disabled)return;
    const version=++trackingVersion;
    const output=tracker.querySelector('[data-service-status]');
    button.disabled=true;
    output.textContent='Checking request status…';
    try{
      const response=await fetch('/api/guest-enquiries',{
        method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Accept:'application/json'},
        body:JSON.stringify({action:'track',...receipt}),signal:AbortSignal.timeout(10000)
      });
      const data=await response.json();
      if(trackingReceipt!==receipt||version!==trackingVersion)return;
      if(response.ok&&data.reference===receipt.reference&&Object.hasOwn(trackingLabels,data.status)){
        const booking=data.booking;
        const bookingLabels={confirmed:'Confirmed',in_progress:'In progress',exception:'Requires hotel attention',completed:'Completed'};
        const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
        const valid=booking&&Object.hasOwn(bookingLabels,booking.status)&&typeof booking.resourceName==='string'&&booking.resourceName.trim()&&/^\d{4}-\d{2}-\d{2}$/.test(booking.date||'')&&time.test(booking.startsAt||'')&&time.test(booking.endsAt||'');
        output.textContent=valid
          ?bookingLabels[booking.status]+': '+booking.resourceName+' on '+booking.date+' from '+booking.startsAt+' to '+booking.endsAt+' (hotel local time). '+(booking.status==='exception'?'Contact the hotel for an update on your arrangement.':trackingLabels[data.status])
          :trackingLabels[data.status];
      }else output.textContent=response.status===404
        ?'This request is unavailable. Contact the hotel with your reference.'
        :'Could not check status. Please try again.';
    }catch{
      if(trackingReceipt===receipt&&version===trackingVersion)output.textContent='Could not check status. Please try again.';
    }finally{if(version===trackingVersion)button.disabled=false;}
  });
  tracker?.querySelector('[data-clear-service]')?.addEventListener('click',()=>{
    trackingVersion++;trackingReceipt=null;
    try{sessionStorage.removeItem(trackingKey);}catch{}
    trackingForm?.reset();
    const reference=tracker.querySelector('[data-service-reference]');reference.hidden=true;reference.textContent='';
    const check=tracker.querySelector('[data-check-service]');check.hidden=true;check.disabled=false;
    tracker.querySelector('[data-clear-service]').hidden=true;
    tracker.querySelector('[data-service-status]').textContent='Tracking details cleared from this tab. This does not cancel your request.';
    trackingForm?.elements.namedItem('reference')?.focus();
  });
  renderTracking();
  for(const form of forms){
    const search=new URLSearchParams(location.search),topic=form.elements.namedItem('topic'),venue=form.elements.namedItem('venuePreference');
    if(topic&&Array.from(topic.options).some(option=>option.value===search.get('topic')))topic.value=search.get('topic');
    if(venue&&Array.from(venue.options).some(option=>option.value===search.get('venue')))venue.value=search.get('venue');
    const appointment=form.querySelector('[data-facility-appointment]');
    const updateAppointment=()=>{
      if(!appointment)return;
      const visible=['facility_appointment','transport','concierge'].includes(topic.value);
      appointment.hidden=!visible;
      appointment.disabled=!visible;
      const required=visible&&topic.value!=='concierge';
      for(const input of appointment.querySelectorAll('input'))input.required=required;
      appointment.querySelector('legend').textContent=topic.value==='concierge'?'Preferred date and time (optional)':'Preferred arrangement';
      const guidance=appointment.querySelector('p');
      guidance.textContent=topic.value==='transport'?'Add the pickup and drop-off locations in the request details. The hotel will confirm availability and any charges.':
        topic.value==='concierge'?'Leave these fields blank for general assistance. Use the request details to tell us what you need.':
        'Tell us which facility you’d like to use in the request details. The hotel will check availability and confirm any charges.';
    };
    if(appointment)topic.addEventListener('change',updateAppointment);
    updateAppointment();
    const receipt=search.get('reference'),detail=form.elements.namedItem('detail');
    if(!form.hasAttribute('data-support-form')&&form.dataset.enquiryKind==='general'&&detail&&!detail.value&&receipt&&/^[A-Za-z0-9.=-]{1,120}$/.test(receipt))detail.value='I have a question about reservation / payment reference '+receipt+'.\n';
    const submit=form.querySelector('button[type="submit"]');
    const support=form.hasAttribute('data-support-form');
    const supportOptions=support?[...document.querySelectorAll('[data-support-topic]')]:[];
    const supportReference=support?form.elements.namedItem('supportReference'):null;
    const supportRating=support?form.elements.namedItem('supportRating'):null;
    const supportReply=support?form.elements.namedItem('supportReply'):null;
    const supportPhone=support?form.elements.namedItem('phone'):null;
    function updateSupport(){
      if(!support)return;
      const follow=topic.value==='complaint_follow_up';
      document.getElementById('support-reference-field').hidden=!follow;
      document.getElementById('support-rating-field').hidden=follow;
      supportReference.disabled=!follow;supportReference.required=follow;
      supportRating.disabled=follow;
      supportPhone.required=supportReply.value==='phone';
      document.getElementById('support-phone-optional').hidden=supportPhone.required;
      document.getElementById('support-form-heading').textContent=follow?'Follow up on a request':'Your feedback';
      submit.textContent=follow?'Request a follow-up':'Send private feedback';
      for(const button of supportOptions)button.setAttribute('aria-pressed',String(button.dataset.supportTopic===topic.value));
    }
    if(support){
      if(/^HREQ-[A-F0-9]{16}$/.test(receipt||'')&&topic.value==='complaint_follow_up')supportReference.value=receipt;
      topic.addEventListener('change',updateSupport);supportReply.addEventListener('change',updateSupport);
      supportReference.addEventListener('input',()=>{supportReference.value=supportReference.value.toUpperCase();});
      supportOptions.forEach(button=>button.addEventListener('click',()=>{if(topic.disabled)return;topic.value=button.dataset.supportTopic;updateSupport();document.getElementById('support-form-heading').scrollIntoView({block:'start',behavior:'auto'});topic.focus({preventScroll:true});}));
      updateSupport();
    }
    const originalLabel=()=>support?(topic.value==='complaint_follow_up'?'Request a follow-up':'Send private feedback'):submitLabel;
    const submitLabel=submit.textContent;
    let signature=null,requestKey=null,saved=false,sending=false;
    const another=document.createElement('button');
    another.type='button';another.className='button outline';
    another.textContent='Send another request';another.hidden=true;
    form.append(another);
    another.addEventListener('click',()=>{
      form.reset();saved=false;requestKey=null;signature=null;
      for(const control of form.querySelectorAll('input,select,textarea,button'))control.disabled=false;
      for(const button of supportOptions)button.disabled=false;
      updateAppointment();updateSupport();
      submit.textContent=originalLabel();another.hidden=true;
      const area=form.querySelector('[data-form-status]');area.textContent='';area.hidden=true;
      form.querySelector('input[name="guestName"]')?.focus();
    });
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(saved||sending||!form.reportValidity())return;
      const values=new FormData(form);
      const value=key=>String(values.get(key)||'').trim();
      const count=value('partySize');
      const preference=form.elements.namedItem('venuePreference');
      const venueName=preference?.value?preference.options[preference.selectedIndex].textContent:'';
      let requestDetail=(venueName?'Dining preference: '+venueName+'.\n':'')+value('detail');
      if(support){
        const department=value('supportDepartment'),rating=value('supportRating'),reply=value('supportReply'),ref=value('supportReference');
        const metadata=[department?'Department: '+department:null,rating?'Private rating: '+rating+'/5':null,ref?'Existing request: '+ref:null,'Reply preference: '+(reply==='phone'?'Phone':'Email')].filter(Boolean);
        if(value('detail').length<5||requestDetail.length+metadata.join('\n').length+2>2000){status(form,'Enter a message of at least five characters within the allowed length.','error');detail.focus();return;}
        requestDetail=metadata.join('\n')+'\n\n'+requestDetail;
      }
      const payload={
        kind:form.dataset.enquiryKind||'general',topic:value('topic'),
        guestName:value('guestName'),email:value('email'),phone:value('phone'),
        preferredDate:value('preferredDate')||null,preferredTime:value('preferredTime')||null,
        partySize:count?Number(count):null,detail:requestDetail,website:value('website')
      };
      const current=JSON.stringify(payload);
      if(signature!==current){signature=current;requestKey=crypto.randomUUID();}
      const controls=Array.from(form.querySelectorAll('input,select,textarea,button'));
      const prior=controls.map(control=>control.disabled);sending=true;
      for(const control of controls)control.disabled=true;
      for(const button of supportOptions)button.disabled=true;
      form.setAttribute('aria-busy','true');submit.textContent='Sending request…';
      status(form,'Sending your request to the property team…');
      try{
        const response=await fetch('/api/guest-enquiries',{
          method:'POST',cache:'no-store',headers:{'Content-Type':'application/json','Accept':'application/json'},
          body:JSON.stringify({...payload,requestKey}),signal:AbortSignal.timeout(20000)
        });
        const data=await response.json().catch(()=>({}));
        if(!response.ok)throw Error(data.error||'We could not confirm receipt. Please retry.');
        if(data.recorded!==true||!/^HREQ-[A-F0-9]{16}$/.test(data.reference||''))
          throw Error('We could not confirm receipt. Please retry.');
        saved=true;
        const area=status(form,'Request received. Your reference is ','success');
        const reference=document.createElement('strong');reference.textContent=data.reference;
        area.append(reference,document.createTextNode(support?' — Received for private staff review. Keep this reference for follow-up. Nothing was published.':' — Pending confirmation. Keep this reference for your records.'));
        const copy=document.createElement('button');copy.type='button';copy.className='button outline copy-reference';copy.textContent='Copy reference';
        copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText(data.reference);copy.textContent='Reference copied';}catch{copy.textContent='Select and copy the reference above';}});area.append(copy);
        if(payload.kind==='service'&&isTrackingReceipt({reference:data.reference,token:data.trackingToken})){
          const access=document.createElement('p');
          access.className='service-tracking-code';
          access.append(document.createTextNode('Private tracking code: '));
          const code=document.createElement('strong');code.textContent=data.trackingToken;access.append(code);
          const copyAccess=document.createElement('button');copyAccess.type='button';copyAccess.className='button outline copy-reference';copyAccess.textContent='Copy tracking details';
          copyAccess.addEventListener('click',async()=>{
            try{await navigator.clipboard.writeText(data.reference+'\n'+data.trackingToken);copyAccess.textContent='Tracking details copied';}
            catch{copyAccess.textContent='Select and copy the reference and private code above';}
          });
          access.append(document.createElement('br'),copyAccess);
          const note=document.createElement('small');note.textContent='Save both values now. The private code cannot be recovered if you lose it.';access.append(document.createElement('br'),note);
          area.append(access);
        }
        if(tracker&&payload.kind==='service'&&isTrackingReceipt({reference:data.reference,token:data.trackingToken})){
          trackingReceipt={reference:data.reference,token:data.trackingToken};
          try{sessionStorage.setItem(trackingKey,JSON.stringify(trackingReceipt));}catch{/* Keep the receipt in memory. */}
          renderTracking();
          const link=document.createElement('a');
          link.className='button outline';link.href='#service-status';link.textContent='Track this request';
          area.append(link);
        }
        area.tabIndex=-1;area.focus();
        submit.textContent='Request received';another.hidden=false;another.disabled=false;
      }catch(error){
        const area=status(form,error.name==='AbortError'||error.name==='TimeoutError'
          ?'We could not confirm receipt. Your details are still here; retry when your connection is available.'
          :error.message||'Your request could not be sent. Please retry.','error');
        area.tabIndex=-1;area.focus();
      }finally{
        sending=false;form.setAttribute('aria-busy','false');
        if(!saved){for(const button of supportOptions)button.disabled=false;controls.forEach((control,index)=>{control.disabled=prior[index];});submit.textContent=originalLabel();}
      }
    });
  }
  fetch('/api/guest-enquiries',{cache:'no-store',headers:{Accept:'application/json'},signal:AbortSignal.timeout(10000)})
    .then(async response=>{
      if(!response.ok)return;
      const data=await response.json();
      if(!/^\d{4}-\d{2}-\d{2}$/.test(data.today||''))return;
      for(const input of document.querySelectorAll('[data-hotel-date]'))input.min=data.today;
    }).catch(()=>{/* Submission retains server-side date validation. */});
})();
