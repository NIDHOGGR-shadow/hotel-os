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
  const referencePattern=/^HREQ-[A-F0-9]{16}$/;
  const tokenPattern=/^[a-f0-9]{64}$/;
  const withoutSpacing=value=>value.replace(/\s/g,'');
  const isTrackingReceipt=receipt=>referencePattern.test(receipt?.reference||'')&&tokenPattern.test(receipt?.token||'');
  const copiedReceipt=value=>{
    const pair=/^(HREQ-[a-f0-9]{16})([a-f0-9]{64})$/i.exec(withoutSpacing(value));
    return pair?{reference:pair[1].toUpperCase(),token:pair[2].toLowerCase()}:null;
  };
  const rememberReceipt=trackingForm?setupTracker():null;
  function setupTracker(){
    const referenceField=trackingForm.elements.namedItem('reference');
    const tokenField=trackingForm.elements.namedItem('token');
    const submit=trackingForm.querySelector('button[type="submit"]');
    const clear=trackingForm.querySelector('[data-clear-service]');
    const error=trackingForm.querySelector('#service-tracking-error');
    const output=tracker.querySelector('[data-service-status]');
    const labels={
      open:'Received. The hotel team will review your request.',
      in_progress:'In progress. The hotel team is working on your request.',
      resolved:'The hotel team marked this request as resolved.',
      cancelled:'The hotel team closed this request as cancelled.'
    };
    let version=0;
    function clearError(){
      error.hidden=true;
      error.textContent='';
      referenceField.removeAttribute('aria-invalid');
      tokenField.removeAttribute('aria-invalid');
    }
    function invalid(field,message){
      error.hidden=false;
      error.textContent=message;
      field.setAttribute('aria-invalid','true');
      field.focus();
    }
    function resetStatus(){
      version++;
      output.textContent='';
      submit.disabled=false;
      clearError();
    }
    function fill(receipt){
      referenceField.value=receipt.reference;
      tokenField.value=receipt.token;
      clear.hidden=false;
    }
    function remember(receipt){
      resetStatus();
      fill(receipt);
      try{sessionStorage.setItem(trackingKey,JSON.stringify(receipt));}catch{}
    }
    try{
      const saved=JSON.parse(sessionStorage.getItem(trackingKey)||'null');
      if(isTrackingReceipt(saved))fill(saved);
    }catch{/* Tracking still works when storage is unavailable. */}
    trackingForm.addEventListener('input',()=>{
      resetStatus();
      clear.hidden=!referenceField.value&&!tokenField.value;
    });
    trackingForm.addEventListener('paste',event=>{
      const receipt=copiedReceipt(event.clipboardData?.getData('text')||'');
      if(!receipt)return;
      event.preventDefault();
      resetStatus();
      fill(receipt);
    });
    clear.addEventListener('click',()=>{
      resetStatus();
      try{sessionStorage.removeItem(trackingKey);}catch{}
      trackingForm.reset();
      clear.hidden=true;
      output.textContent='Tracking details cleared from this tab.';
      referenceField.focus();
    });
    trackingForm.addEventListener('submit',async event=>{
      event.preventDefault();
      if(submit.disabled)return;
      clearError();
      const reference=withoutSpacing(referenceField.value).toUpperCase();
      const pair=copiedReceipt(tokenField.value);
      if(pair&&reference&&reference!==pair.reference){
        invalid(tokenField,'These copied tracking details belong to a different reference. Paste both values from the same confirmation.');
        return;
      }
      const receipt=pair||{reference,token:withoutSpacing(tokenField.value).toLowerCase()};
      if(!referencePattern.test(receipt.reference)){
        invalid(referenceField,'Enter the request reference from your confirmation. It starts with HREQ.');
        return;
      }
      if(!tokenPattern.test(receipt.token)){
        invalid(tokenField,'Paste the full 64 character private code from your confirmation.');
        return;
      }
      remember(receipt);
      const attempt=++version;
      submit.disabled=true;
      output.textContent='Checking request status…';
      try{
        const response=await fetch('/api/guest-enquiries',{
          method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',Accept:'application/json'},
          body:JSON.stringify({action:'track',...receipt}),signal:AbortSignal.timeout(10000)
        });
        const data=await response.json();
        if(attempt!==version)return;
        if(response.ok&&data.reference===receipt.reference&&Object.hasOwn(labels,data.status)){
          const booking=data.booking;
          const bookingLabels={confirmed:'Confirmed',in_progress:'In progress',exception:'Requires hotel attention',completed:'Completed'};
          const time=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
          const valid=booking&&Object.hasOwn(bookingLabels,booking.status)&&typeof booking.resourceName==='string'&&booking.resourceName.trim()&&/^\d{4}-\d{2}-\d{2}$/.test(booking.date||'')&&time.test(booking.startsAt||'')&&time.test(booking.endsAt||'');
          output.textContent=valid
            ?bookingLabels[booking.status]+': '+booking.resourceName+' on '+booking.date+' from '+booking.startsAt+' to '+booking.endsAt+' (hotel local time). '+(booking.status==='exception'?'Contact the hotel for an update on your arrangement.':labels[data.status])
            :labels[data.status];
        }else output.textContent=response.status===404
          ?'We couldn’t find a request with those details. Check both values or contact the hotel with your reference.'
          :'Could not check status. Please try again.';
      }catch{
        if(attempt===version)output.textContent='Could not check status. Please try again.';
      }finally{if(attempt===version)submit.disabled=false;}
    });
    return remember;
  }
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
        function copyButton(value,label,success,fallback){
          const button=document.createElement('button');
          button.type='button';button.className='button outline copy-reference';button.textContent=label;
          button.addEventListener('click',async()=>{
            try{await navigator.clipboard.writeText(value);button.textContent=success;}
            catch{button.textContent=fallback;}
          });
          return button;
        }
        area.append(copyButton(data.reference,'Copy reference','Reference copied','Select and copy the reference above'));
        const receipt={reference:data.reference,token:data.trackingToken};
        if(payload.kind==='service'&&isTrackingReceipt(receipt)){
          const access=document.createElement('p');
          access.className='service-tracking-code';
          access.append(document.createTextNode('Private tracking code: '));
          const code=document.createElement('strong');code.textContent=receipt.token;access.append(code);
          access.append(copyButton(receipt.token,'Copy private code','Private code copied','Select and copy the code above'));
          const note=document.createElement('small');note.textContent='Save both values now. The private code cannot be recovered if you lose it.';access.append(document.createElement('br'),note);
          area.append(access);
          if(rememberReceipt){
            rememberReceipt(receipt);
            const link=document.createElement('a');
            link.className='button outline';link.href='#service-status';link.textContent='Track this request';
            area.append(link);
          }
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
