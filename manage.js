'use strict';
// All rates and reservations are database records. No sample state is written to checkout.
const maybeEl=id=>document.getElementById(id);
const el=id=>{
  const element=maybeEl(id);
  if(!element)throw Error('The HOTEL staff page is missing #'+id+'. Refresh the page and try again.');
  return element;
};
const money=n=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(n/100);
let config=null,session=null,identity=null,currentRole=null,roomTypes=[],rooms=[],reservations=[],guests=[];
const pendingInventoryMovements=new Map();
const SESSION_KEY='hotel-os-staff-session';
const msg=(id,text,ok=false)=>{const node=el(id);node.textContent=text||'';node.style.color=ok?'#266447':'#923544'};
function announceRateUpdate(){try{localStorage.setItem('hotel-room-rate-revision',String(Date.now()));}catch{/* Other guests load the current rate from the server. */}}
function validPrice(value){
  if(value===''||!/^\d+(?:\.\d{1,2})?$/.test(String(value)))return null;
  const n=Math.round(Number(value)*100);
  return Number.isSafeInteger(n)&&n>0?n:null;
}
async function jsonFetch(url,options={}){
  const r=await fetch(url,{cache:'no-store',...options});
  const data=await r.json().catch(()=>({}));
  if(!r.ok)throw Error(data.error||data.msg||data.error_description||'Request failed. Please try again.');
  return data;
}
function setSession(next){
  session=next;
  if(next)sessionStorage.setItem(SESSION_KEY,JSON.stringify(next));
  else {sessionStorage.removeItem(SESSION_KEY);sessionStorage.removeItem('hotel_os_finance_session_v1');}
}
async function refreshSession(){
  if(!session?.refresh_token)throw Error('Please sign in again.');
  const next=await jsonFetch(config.supabaseUrl+'/auth/v1/token?grant_type=refresh_token',{
    method:'POST',headers:{apikey:config.anonKey,'Content-Type':'application/json'},
    body:JSON.stringify({refresh_token:session.refresh_token})
  });
  if(!next.access_token||!next.refresh_token)throw Error('Please sign in again.');
  setSession({access_token:next.access_token,refresh_token:next.refresh_token,expiresAt:Date.now()+(next.expires_in||3600)*1000});
}
async function withToken(){
  if(!session?.access_token)throw Error('Please sign in.');
  if(Date.now()>session.expiresAt-60000)await refreshSession();
  return session.access_token;
}
async function operations(resourceOrAction,body,query={}){
  const token=await withToken();
  const post=body!==undefined;
  const url=post?'/api/operations?action='+encodeURIComponent(resourceOrAction):
    '/api/operations?'+new URLSearchParams({resource:resourceOrAction,property_id:config.propertyId,limit:'100',...(resourceOrAction==='reservation_change_requests'&&query.state?{state:query.state}:{}),...(resourceOrAction==='guest_enquiries'&&query.reference?{reference:query.reference}:{}),...(resourceOrAction==='stock_counts'&&query.state?{state:query.state}:{}),...(['guest_requests','housekeeping_tasks'].includes(resourceOrAction)&&query.lane?{lane:query.lane}:{})});
  return jsonFetch(url,{method:post?'POST':'GET',headers:{
    Authorization:'Bearer '+token,...(post?{'Content-Type':'application/json'}:{})
  },...(post?{body:JSON.stringify(body)}:{})});
}
async function validateStaff(){
  const token=await withToken();
  identity=await jsonFetch(config.supabaseUrl+'/auth/v1/user',{
    headers:{apikey:config.anonKey,Authorization:'Bearer '+token}
  });
  // Claim a preauthorized, one-time owner invitation only for a verified Auth email.
  // Supabase enforces the approved email, email confirmation and no-existing-owner checks.
  // This request cannot assign any role without the server-side invitation.
  try{
    await jsonFetch(config.supabaseUrl+'/rest/v1/rpc/hotel_claim_initial_owner',{
      method:'POST',
      headers:{
        apikey:config.anonKey,Authorization:'Bearer '+token,
        'Content-Type':'application/json'
      },
      body:JSON.stringify({p_property:config.propertyId})
    });
  }catch{
    // Normal staff login still works if there is no bootstrap invitation.
  }
  try{
    await jsonFetch(config.supabaseUrl+'/rest/v1/rpc/hotel_claim_staff_invite',{
      method:'POST',
      headers:{
        apikey:config.anonKey,Authorization:'Bearer '+token,
        'Content-Type':'application/json'
      },
      body:JSON.stringify({p_property:config.propertyId})
    });
  }catch{
    // Invited staff claim is optional for already-provisioned staff.
  }
  const result=await operations('staff_memberships');
  const mine=result.data?.find(x=>x.user_id===identity.id&&x.property_id===config.propertyId&&x.active);
  if(!mine)throw Error('This account has not been granted HOTEL access. Contact the HOTEL owner.');
  currentRole=mine.role;
  return currentRole;
}
function node(tag,text,cls){
  const n=document.createElement(tag);
  if(text!==undefined)n.textContent=text;
  if(cls)n.className=cls;
  return n;
}
function metric(label,value){
  const section=node('div',undefined,'metric');section.append(node('strong',value),node('span',label));return section;
}
function labelInput(title,value,type='text'){
  const label=node('label',title+' ');
  const input=document.createElement('input');input.type=type;input.value=String(value);label.append(input);
  return {label,input};
}
function renderRates(){
  const root=el('ratesList');root.replaceChildren();
  if(!roomTypes.length){root.append(node('p','No room categories yet. Create one below.','helper'));return;}
  for(const item of roomTypes){
    const card=node('div',undefined,'admin-record room-rate-record');
    const details=node('div');details.append(node('div',item.name,'name'),node('small','Capacity: '+item.capacity+' · Current: '+money(item.nightly_rate_minor)));
    const cover=window.HotelMedia?.url(item.image_path);
    if(cover){const img=node('img');img.src=cover;img.alt='Photo of '+item.name;img.loading='lazy';img.className='catalog-photo';details.prepend(img);}
    const controls=node('div',undefined,'admin-controls');
    const {label,input}=labelInput('Price per night (₦)',(item.nightly_rate_minor/100).toFixed(2),'number');
    input.min='1';input.step='0.01';input.setAttribute('aria-label','Nightly rate for '+item.name);
    const save=node('button','Save rate','button');save.className='button';save.type='button';
    save.addEventListener('click',async()=>{
      const minor=validPrice(input.value);
      if(minor===null){msg('actionStatus','Enter a valid positive NGN price (up to 2 decimal places).');return;}
      save.disabled=true;msg('actionStatus','Saving '+item.name+' rate…');
      try{
        await operations('set_room_rate',{p_property:config.propertyId,p_room_type:item.id,p_rate_minor:minor});
        announceRateUpdate();
        await loadData();
        msg('actionStatus',item.name+' is now '+money(minor)+' per night for new reservations. The booking API will charge this rate.',true);
      }catch(e){msg('actionStatus',e.message);}finally{save.disabled=false;}
    });
    controls.append(label,save);
    const photoBox=node('div',undefined,'catalog-photo-editor');
    const photoLabel=node('label','Room photo'),picker=node('input');
    picker.type='file';picker.accept='image/jpeg,image/png,image/webp';picker.setAttribute('aria-label','Choose photo for '+item.name);
    photoLabel.append(picker);
    const upload=node('button','Update photo','button outline');upload.type='button';
    upload.addEventListener('click',async()=>{
      if(!picker.files?.[0]){msg('actionStatus','Select a room image first.');return;}
      upload.disabled=true;msg('actionStatus','Uploading room photo…',true);
      try{await window.HotelMedia.upload(picker.files[0],'room-types',item.id);await loadData();msg('actionStatus','Room photo published.',true);}
      catch(error){msg('actionStatus',error.message||'Image upload failed.');}finally{upload.disabled=false;}
    });
    photoBox.append(photoLabel,upload);card.append(details,controls,photoBox);root.append(card);
  }
}
const expandedRoomGroups=new Map();
const ROOM_CONDITIONS=Object.freeze({ready:'Ready',dirty:'Needs cleaning',cleaning:'Cleaning',maintenance:'Maintenance'});
function renderInventory(){
  const root=el('physicalRooms'),search=(maybeEl('roomSearch')?.value||'').trim().toLowerCase();
  const statusFilter=maybeEl('roomConditionFilter')?.value||'all';
  root.replaceChildren();
  const byType=new Map(roomTypes.map(type=>[type.id,[]]));
  for(const room of rooms){
    if(!byType.has(room.room_type_id))byType.set(room.room_type_id,[]);
    byType.get(room.room_type_id).push(room);
  }
  let shownGroups=0;
  for(const [index,[typeId,members]] of [...byType.entries()].entries()){
    const type=roomTypes.find(row=>row.id===typeId);
    const categoryName=type?.name||'Unassigned category';
    const matchesCategory=categoryName.toLowerCase().includes(search);
    const matching=members.filter(room=>{
      const matchesText=!search||matchesCategory||room.room_number.toLowerCase().includes(search);
      const matchesStatus=statusFilter==='all'||(statusFilter==='inactive'?!room.active:room.active&&room.condition===statusFilter);
      return matchesText&&matchesStatus;
    });
    if(!matching.length&&(search||statusFilter!=='all'))continue;
    shownGroups++;
    const group=node('details',undefined,'room-group');
    group.open=expandedRoomGroups.has(typeId)?expandedRoomGroups.get(typeId):index===0;
    group.addEventListener('toggle',()=>expandedRoomGroups.set(typeId,group.open));
    const heading=node('summary',undefined,'room-group-heading');
    const pictureUrl=window.HotelMedia?.url(type?.image_path);
    if(pictureUrl){
      const image=node('img');image.src=pictureUrl;image.alt='';image.loading='lazy';image.className='room-group-image';heading.append(image);
    }
    const summary=node('span',undefined,'room-group-name');
    summary.append(node('strong',categoryName));
    summary.append(node('small',matching.length+' room'+(matching.length===1?'':'s')+
      ' · '+members.filter(r=>r.active&&r.condition==='ready').length+' ready'+
      ' · '+members.filter(r=>r.active&&r.condition==='maintenance').length+' maintenance'));
    heading.append(summary,node('span','View rooms','room-group-hint'));group.append(heading);
    const list=node('div',undefined,'room-group-list');
    for(const item of matching){
      const card=node('article',undefined,'admin-record room-number-record');
      const label=node('div',undefined,'room-number-description');
      label.append(node('strong','Room '+item.room_number,'name'));
      const detail=node('small',(item.active?'In service':'Inactive')+' · '+(ROOM_CONDITIONS[item.condition]||item.condition));
      label.append(detail);
      if(!item.active)card.classList.add('room-inactive');
      const controls=node('div',undefined,'admin-controls');
      const select=node('select');select.setAttribute('aria-label','Housekeeping condition for room '+item.room_number);
      for(const [value,title] of Object.entries(ROOM_CONDITIONS)){
        const option=node('option',title);option.value=value;select.append(option);
      }
      select.value=item.condition;
      const save=node('button','Save condition','button');save.type='button';
      save.addEventListener('click',async()=>{
        save.disabled=true;msg('actionStatus','Updating room '+item.room_number+'…');
        try{
          await operations('set_room_condition',{p_property:config.propertyId,p_room:item.id,p_condition:select.value});
          await loadData();
          msg('actionStatus','Room '+item.room_number+' updated.',true);
        }catch(error){msg('actionStatus',error.message||'Room status could not be updated.');}
        finally{save.disabled=false;}
      });
      controls.append(select,save);card.append(label,controls);list.append(card);
    }
    const action=node('button','Add another room to '+categoryName,'admin-text-button');
    action.type='button';
    action.addEventListener('click',()=>{
      const select=maybeEl('newRoomType');
      const form=maybeEl('newRoomForm');
      if(select&&form){
        select.value=typeId;
        form.scrollIntoView({block:'center',behavior:'smooth'});
        form.elements.namedItem('roomNumber')?.focus({preventScroll:true});
      }
    });
    const footer=node('div',undefined,'room-group-footer');footer.append(action);
    group.append(list,footer);root.append(group);
  }
  if(!shownGroups){
    root.append(node('p',roomTypes.length?'No rooms match your search.':'Add a room category first, then assign its physical room numbers.','helper'));
  }
  const input=el('newRoomType'),previous=input.value;
  input.replaceChildren();
  for(const type of roomTypes){
    const option=node('option',type.name);option.value=type.id;input.append(option);
  }
  if(roomTypes.some(type=>type.id===previous))input.value=previous;
}
const RESERVATION_STATES=Object.freeze({
  confirmed:'Confirmed',checked_in:'Checked in',checked_out:'Checked out',
  cancelled:'Cancelled',no_show:'No-show'
});
function approvalContext(refresh){
  const property=config?.propertyId,actor=identity?.id,role=currentRole;
  return {property,actor,role,request:operations,refresh,
    isCurrent:()=>!!session&&config?.propertyId===property&&identity?.id===actor&&currentRole===role};
}
function renderReservations(){
  const root=el('reservationList'),stats=maybeEl('reservationStats');
  root.replaceChildren();
  if(stats){
    stats.replaceChildren();
    for(const [code,label] of Object.entries(RESERVATION_STATES)){
      stats.append(node('span',label+': '+reservations.filter(r=>r.status===code).length,'reservation-stat'));
    }
  }
  const types=new Map(roomTypes.map(r=>[r.id,r.name]));
  const people=new Map(guests.map(g=>[g.id,g]));
  const query=(maybeEl('reservationSearch')?.value||'').trim().toLowerCase();
  const filter=maybeEl('reservationStatusFilter')?.value||'all';
  const rows=reservations.filter(r=>{
    if(filter!=='all'&&r.status!==filter)return false;
    const person=people.get(r.guest_id);
    return !query||[r.id,r.status,r.check_in,r.check_out,types.get(r.room_type_id),person?.name,person?.email,person?.phone]
      .some(value=>String(value||'').toLowerCase().includes(query));
  });
  if(!rows.length){
    root.append(node('p',reservations.length?'No reservations match these filters.':'No reservations have been recorded yet.','helper'));
    return;
  }
  for(const item of rows){
    const person=people.get(item.guest_id);
    const card=node('article',undefined,'admin-record reservation-record');
    const summary=node('div',undefined,'reservation-summary');
    const heading=node('div',undefined,'reservation-heading');
    heading.append(node('strong',types.get(item.room_type_id)||'Reservation','name'),
      node('span',RESERVATION_STATES[item.status]||String(item.status),'reservation-badge status-'+item.status));
    summary.append(heading);
    summary.append(node('p',item.check_in+' → '+item.check_out+' · Ref '+String(item.id).slice(0,8),'reservation-meta'));
    if(person)summary.append(node('p',[person.name,person.email,person.phone].filter(Boolean).join(' · '),'reservation-contact'));
    summary.append(node('strong',Number.isSafeInteger(item.total_minor)?money(item.total_minor):'Amount unavailable','reservation-price'));
    card.append(summary);
    const controls=node('div',undefined,'reservation-controls');
    function statusButton(label,next){
      const button=node('button',label,'button outline');button.type='button';
      button.addEventListener('click',async()=>{
        if(!window.confirm('Confirm '+label.toLowerCase()+' for reservation '+String(item.id).slice(0,8)+'?'))return;
        button.disabled=true;msg('actionStatus','Updating reservation…',true);
        try{
          await operations('change_reservation',{p_property:config.propertyId,p_reservation:item.id,p_status:next});
          await loadData();msg('actionStatus','Reservation marked '+(RESERVATION_STATES[next]||next).toLowerCase()+'.',true);
          void window.HotelDailyRecords?.load(true);
        }catch(error){msg('actionStatus',error.message||'Could not update reservation.');}
        finally{button.disabled=false;}
      });
      controls.append(button);
    }
    if(item.status==='confirmed')statusButton('Check in','checked_in');
    if(item.status==='checked_in')statusButton('Check out','checked_out');
    if(item.status==='confirmed'&&window.HotelReservationApprovals){
      controls.append(window.HotelReservationApprovals.requestForm(item,approvalContext(loadData)));
    }
    if(controls.childElementCount)card.append(controls);
    root.append(card);
  }
}
async function loadData(){
  const [r,b,res,guestRecords]=await Promise.all([operations('room_types'),operations('rooms'),operations('reservations'),operations('guests').catch(()=>({data:[]}))]);
  roomTypes=(r.data||[]).sort((a,b)=>a.name.localeCompare(b.name));
  rooms=(b.data||[]).sort((a,b)=>a.room_number.localeCompare(b.room_number));
  reservations=(res.data||[]).sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,100);
  guests=Array.isArray(guestRecords.data)?guestRecords.data:[];
  const summary=el('metrics');summary.replaceChildren(
    metric('Room categories',String(roomTypes.length)),
    metric('Physical rooms',String(rooms.length)),
    metric('Ready for arrival',String(rooms.filter(r=>r.active&&r.condition==='ready').length)),
    metric('Active reservations',String(reservations.filter(r=>r.status==='confirmed'||r.status==='checked_in').length))
  );
  renderRates();renderInventory();renderReservations();
  void loadAuditReview();
  void loadStockCountApprovals();
  void loadStayHandoffs('adminStayHandoffs',loadData);
  void loadShiftHandoffs('adminShiftHandoffs');
  void loadPrivacyRequests('adminPrivacyRequests',loadData);
  void window.HotelReservationApprovals?.load(maybeEl('reservationApprovalWorkspace'),approvalContext(loadData));
  window.HotelAdminCharts?.overview(rooms,reservations);
  const hasCategory=roomTypes.some(type=>type.active&&type.nightly_rate_minor>0);
  const hasPublishedRoom=rooms.some(room=>room.active&&roomTypes.some(type=>type.id===room.room_type_id&&type.active&&type.nightly_rate_minor>0));
  // Optional onboarding guide: a cached or older staff page may not contain it.
  const guide=maybeEl('publishGuide');
  if(guide)guide.hidden=hasPublishedRoom;
  const categoryStep=maybeEl('publishCategoryStep');
  if(categoryStep)categoryStep.textContent=hasCategory?'Category and nightly rate added.':'Add a category and nightly rate.';
  const roomStep=maybeEl('publishRoomStep');
  if(roomStep)roomStep.textContent=hasPublishedRoom?'Your first room is available for unreserved dates.':'Add the available room numbers.';
}
async function loadAuditReview(){
  const section=maybeEl('auditReview');
  if(!section)return;
  const allowed=['owner','manager'].includes(currentRole);
  section.hidden=!allowed;
  if(!allowed)return;
  const status=maybeEl('auditReviewStatus'),list=maybeEl('auditReviewList');
  if(!status||!list)return;
  status.textContent='Loading recent activity…';list.replaceChildren();
  try{
    const {data=[]}=await operations('audit_events');
    if(!['owner','manager'].includes(currentRole))return;
    list.replaceChildren();
    if(!data.length){list.append(node('p','No activity has been recorded yet.','helper'));status.textContent='';return;}
    for(const event of data.slice(0,50)){
      const card=node('article',undefined,'admin-record');
      const content=node('div');
      const heading=node('h3',String(event.action||'Activity').replaceAll('_',' '));
      const time=event.created_at?new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(event.created_at)):'Time unavailable';
      content.append(heading,node('p',time+' · '+String(event.entity_type||'record').replaceAll('_',' ')+(event.entity_id?' · '+String(event.entity_id).slice(0,8):''),'helper'));
      if(event.actor_user_id)content.append(node('small','Staff ID '+String(event.actor_user_id).slice(0,8)));
      card.append(content);list.append(card);
    }
    status.textContent='Showing '+list.childElementCount+' of the latest '+data.length+' activity records.';
  }catch(error){
    status.textContent=error.message||'Could not load recent activity.';
    list.replaceChildren(node('p','Activity is unavailable. Refresh to try again.','helper'));
  }
}
const ENQUIRY_ROLES=new Set(['owner','manager','front_desk','events','concierge','facilities','restaurant','housekeeping']);
const ENQUIRY_STATUS={open:'New request',in_progress:'In progress',resolved:'Resolved',cancelled:'Cancelled'};
const ENQUIRY_KINDS={general:'Contact',dining:'Dining',event:'Event',service:'Service'};
const ENQUIRY_TOPICS={private_feedback:'Private feedback',complaint_follow_up:'Complaint follow-up',facility_appointment:'Facility appointment'};
const SERVICE_RESOURCES={events:'Event venue',facilities:'Facility',concierge:'Concierge',transport:'Vehicle'};
const exclusiveServiceSlots=new Set(['events','transport']);
const enquiryLoads=new WeakMap();
function enquiryItem(record,eventStaff=[],conciergeStaff=[],facilityStaff=[],serviceResources=[],serviceSlots=[],serviceBookings=[],reload=()=>{}){
  const card=node('article',undefined,'admin-record enquiry-record');
  const heading=node('div',undefined,'enquiry-heading');
  heading.append(node('strong',record.reference),node('span',ENQUIRY_KINDS[record.kind]||'Request','eyebrow'));
  const badge=node('span',ENQUIRY_STATUS[record.status]||record.status,'enquiry-badge');
  heading.append(badge);card.append(heading);
  card.append(node('h3',record.guest_name+' · '+(ENQUIRY_TOPICS[record.topic]||record.topic.replace(/_/g,' '))));
  card.append(node('p',[record.guest_email,record.guest_phone].filter(Boolean).join(' · '),'enquiry-contact'));
  const preference=[record.preferred_date,record.preferred_time?.slice(0,5),record.party_size?record.party_size+' guests':null].filter(Boolean).join(' · ');
  const serviceDepartment={facility_appointment:'facilities',concierge:'concierge',transport:'transport'};
  const department=record.kind==='event'?'events':record.kind==='service'?serviceDepartment[record.topic]:null;
  const departmentRole=department==='transport'?'concierge':department;
  const arrangement=department?serviceBookings.find(item=>item.enquiry_id===record.id):null;
  const needsArrangement=department&&(arrangement||record.preferred_date||['events','facilities'].includes(department));
  if(preference)card.append(node('p','Requested: '+preference,'helper'));
  card.append(node('p',record.detail,'enquiry-detail'));
  if(record.kind==='event')card.append(node('p',arrangement?'A venue and time are confirmed in Hotel OS. Contact the guest through the hotel approved channel.':'This is an enquiry only. Check event dates, space and capacity before confirming arrangements.','helper'));
  if(record.kind==='service'&&record.topic==='facility_appointment')card.append(node('p',arrangement?'A facility time is confirmed in Hotel OS. Contact the guest through the hotel approved channel.':'This is an appointment request only. Check facility availability before confirming a time.','helper'));
  const resourceById=new Map(serviceResources.map(item=>[item.id,item]));
  const slotById=new Map(serviceSlots.map(item=>[item.id,item]));
  const authorized=department&&(['owner','manager'].includes(currentRole)||(record.assigned_to===identity?.id&&currentRole===departmentRole));
  if(arrangement){
    const resource=resourceById.get(arrangement.resource_id),slot=slotById.get(arrangement.slot_id);
    if(resource&&slot)card.append(node('p','Confirmed: '+resource.name+' · '+slot.service_date+' · '+slot.starts_at.slice(0,5)+'–'+slot.ends_at.slice(0,5)+' (hotel local time).','helper'));
    card.append(node('p','Arrangement status: '+arrangement.status.replaceAll('_',' '),'helper'));
    if(authorized&&arrangement.status!=='completed'){
      const workflow=node('div',undefined,'enquiry-update');
      const noteLabel=node('label',arrangement.status==='exception'?'Follow-up note':'Internal exception note'),workflowNote=document.createElement('textarea');
      workflowNote.rows=2;workflowNote.maxLength=1000;workflowNote.setAttribute('aria-label','Internal arrangement note for '+record.reference);
      noteLabel.append(workflowNote);workflow.append(noteLabel);
      const choices=arrangement.status==='confirmed'?[['in_progress','Start arrangement'],['exception','Report exception']]:
        arrangement.status==='in_progress'?[['completed','Complete arrangement'],['exception','Report exception']]:
        [['in_progress','Resume arrangement']];
      for(const [next,label] of choices){
        const action=node('button',label,next==='exception'?'button outline':'button');action.type='button';
        action.addEventListener('click',async()=>{
          const text=workflowNote.value.trim();
          if(next==='exception'&&text.length<5){workflowNote.setCustomValidity('Describe the issue in at least five characters.');workflowNote.reportValidity();return;}
          workflowNote.setCustomValidity('');action.disabled=true;
          try{await operations('transition_service_booking',{p_property:config.propertyId,p_booking:arrangement.id,p_status:next,p_note:text,p_version:arrangement.version});await reload();}
          catch(error){message.textContent=(error.message||'Could not update the arrangement.')+' Refresh the request before trying again.';action.disabled=false;}
        });
        workflow.append(action);
      }
      card.append(workflow);
    }
  }else if(authorized&&needsArrangement&&['open','in_progress'].includes(record.status)){
    const matching=serviceSlots.filter(slot=>{
      const resource=resourceById.get(slot.resource_id);
      return slot.active&&slot.service_date===record.preferred_date&&Number(slot.reserved_bookings)<Number(slot.max_bookings)
        &&resource?.active&&resource.department===department
        &&(!record.preferred_time||(slot.starts_at.slice(0,5)<=record.preferred_time.slice(0,5)&&slot.ends_at.slice(0,5)>record.preferred_time.slice(0,5)))
        &&(resource.party_limit===null||resource.party_limit===undefined||Number(record.party_size)<=Number(resource.party_limit));
    });
    const confirmForm=node('form',undefined,'enquiry-update'),slotLabel=node('label','Available '+SERVICE_RESOURCES[department].toLowerCase()+' slots');
    const slotSelect=document.createElement('select');slotSelect.required=true;slotSelect.setAttribute('aria-label','Available slot for '+record.reference);
    const empty=node('option','Choose a matching availability slot');empty.value='';slotSelect.append(empty);
    for(const slot of matching){
      const resource=resourceById.get(slot.resource_id),option=node('option',resource.name+' · '+slot.starts_at.slice(0,5)+'–'+slot.ends_at.slice(0,5)+' · '+slot.reserved_bookings+'/'+slot.max_bookings+' booked');
      option.value=slot.id;option.dataset.resource=resource.id;slotSelect.append(option);
    }
    slotLabel.append(slotSelect);confirmForm.append(slotLabel);
    const confirm=node('button','Confirm and reserve slot','button');confirm.type='submit';confirm.disabled=!matching.length;confirmForm.append(confirm);
    const availabilityMessage=node('p',matching.length?'Selecting a slot here confirms it and reserves its capacity atomically.':'No active matching availability is listed. The enquiry remains unconfirmed.','form-message');
    availabilityMessage.setAttribute('role','status');availabilityMessage.setAttribute('aria-live','polite');
    confirmForm.addEventListener('submit',async event=>{
      event.preventDefault();const selected=slotSelect.selectedOptions[0];if(!selected?.value)return;
      confirm.disabled=slotSelect.disabled=true;availabilityMessage.textContent='Checking current availability…';
      const storageKey='hotel-os.service-booking-request.v1:'+config.propertyId+':'+record.id;
      let requestKey='';
      try{requestKey=sessionStorage.getItem(storageKey)||'';}catch{}
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestKey)){
        requestKey=window.crypto.randomUUID();try{sessionStorage.setItem(storageKey,requestKey);}catch{}
      }
      try{await operations('confirm_service_booking',{p_property:config.propertyId,p_enquiry:record.id,p_resource:selected.dataset.resource,p_slot:selected.value,p_request_key:requestKey,p_version:record.version});try{sessionStorage.removeItem(storageKey);}catch{}await reload();}
      catch(error){availabilityMessage.textContent=(error.message||'Could not confirm this arrangement.')+' Refresh availability before trying again.';confirm.disabled=false;slotSelect.disabled=false;}
    });
    card.append(confirmForm,availabilityMessage);
  }
  card.append(node('small','Received '+new Date(record.created_at).toLocaleString('en-GB',{timeZone:'Africa/Lagos',dateStyle:'medium',timeStyle:'short'})+' (Lagos time)'));
  const controls=node('div',undefined,'enquiry-update');
  const statusLabel=node('label','Status'),select=document.createElement('select');
  for(const [value,label] of Object.entries(ENQUIRY_STATUS)){
    if(needsArrangement&&value==='resolved'&&record.status!=='resolved')continue;
    if(department&&arrangement&&value==='cancelled')continue;
    const option=node('option',label);option.value=value;select.append(option);
  }
  select.value=record.status;select.setAttribute('aria-label','Status for '+record.reference);statusLabel.append(select);
  const noteLabel=node('label','Internal note'),note=document.createElement('textarea');
  note.value=record.staff_note||'';note.maxLength=2000;note.rows=3;
  note.setAttribute('aria-label','Internal note for '+record.reference);noteLabel.append(note);
  const save=node('button','Save update','button');save.type='button';
  const message=node('p','','form-message');message.setAttribute('role','status');message.setAttribute('aria-live','polite');
  save.addEventListener('click',async()=>{
    const nextNote=note.value.trim(),nextStatus=select.value;
    if(nextNote===(record.staff_note||'')&&nextStatus===record.status){message.textContent='No changes to save.';return;}
    save.disabled=true;select.disabled=true;note.disabled=true;message.textContent='Saving…';
    try{
      await operations('update_enquiry',{p_property:config.propertyId,p_enquiry:record.id,
        p_status:nextStatus,p_note:nextNote,p_version:record.version});
      record.status=nextStatus;record.staff_note=nextNote;record.version+=1;
      badge.textContent=ENQUIRY_STATUS[nextStatus];note.value=nextNote;
      message.textContent='Saved. Contact the guest through the hotel approved channel if an arrangement needs confirmation.';
    }catch(error){message.textContent=(error.message||'Could not confirm the update.')+' Use Refresh requests to read the latest record.';}
    finally{save.disabled=false;select.disabled=false;note.disabled=false;}
  });
  controls.append(statusLabel,noteLabel,save);card.append(controls,message);
  const eventRouting=record.kind==='event';
  const conciergeRouting=record.kind==='service'&&['concierge','transport'].includes(record.topic);
  const facilityRouting=record.kind==='service'&&record.topic==='facility_appointment';
  if((eventRouting||conciergeRouting||facilityRouting)&&['owner','manager'].includes(currentRole)){
    const staff=eventRouting?eventStaff:conciergeRouting?conciergeStaff:facilityStaff;
    const team=eventRouting?'events':conciergeRouting?'concierge':'facilities';
    const dispatch=node('form',undefined,'enquiry-update'),assigneeLabel=node('label','Assign to '+team),assignee=document.createElement('select');
    assignee.required=true;assignee.setAttribute('aria-label',team+' owner for '+record.reference);
    const placeholder=node('option','Choose active '+team+' staff');placeholder.value='';assignee.append(placeholder);
    if(record.assigned_to&&!staff.some(person=>person.user_id===record.assigned_to)){
      const unavailable=node('option','Unavailable staff · '+String(record.assigned_to).slice(-6));unavailable.value=record.assigned_to;assignee.append(unavailable);
    }
    for(const person of staff){const option=node('option',team[0].toUpperCase()+team.slice(1)+' · '+String(person.user_id).slice(-6));option.value=person.user_id;assignee.append(option);}
    assignee.value=record.assigned_to||'';assigneeLabel.append(assignee);
    const dispatchButton=node('button','Save assignment','button outline');dispatchButton.type='submit';dispatchButton.disabled=!staff.length;dispatch.append(assigneeLabel,dispatchButton);
    const dispatchStatus=node('p',staff.length?'':'No active '+team+' staff are available. This enquiry remains unassigned.','form-message');dispatchStatus.setAttribute('role','status');dispatchStatus.setAttribute('aria-live','polite');
    dispatch.addEventListener('submit',async event=>{
      event.preventDefault();const next=assignee.value;if(!next||next===record.assigned_to)return;
      dispatchButton.disabled=assignee.disabled=true;dispatchStatus.textContent='Saving assignment…';
      try{
        const action=eventRouting?'assign_event_enquiry':conciergeRouting?'assign_service_enquiry':'assign_facility_enquiry';
        await operations(action,{p_property:config.propertyId,p_enquiry:record.id,p_assignee:next,p_version:record.version});
        record.assigned_to=next;record.version+=1;dispatchStatus.textContent=eventRouting?'Assigned. Event availability is not confirmed; contact the guest after checking hotel capacity.':conciergeRouting?'Assigned. Transport or concierge fulfillment is not confirmed; contact the guest after checking availability.':'Assigned. Facility availability is not confirmed; contact the guest after checking the schedule.';
      }catch(error){dispatchStatus.textContent=(error.message||'Could not assign this enquiry.')+' Refresh the inbox before trying again.';}
      finally{dispatchButton.disabled=!staff.length;assignee.disabled=false;}
    });
    card.append(dispatch,dispatchStatus);
  }
  return card;
}
async function loadEnquiries(rootId,reference){
  const root=el(rootId),statusId=rootId+'Status';
  const load={};
  enquiryLoads.set(root,load);
  if(!reference)document.querySelector('[data-find-enquiry="'+rootId+'"]')?.reset();
  if(!ENQUIRY_ROLES.has(currentRole)){root.replaceChildren();return;}
  const userId=identity?.id,role=currentRole,propertyId=config.propertyId;
  const stillCurrent=()=>session&&identity?.id===userId&&currentRole===role&&
    config.propertyId===propertyId&&enquiryLoads.get(root)===load;
  if(reference&&!/^HREQ-[A-F0-9]{16}$/.test(reference)){
    msg(statusId,'Enter a request reference in the format HREQ-0000000000000001.');
    return;
  }
  root.replaceChildren();
  msg(statusId,reference?'Finding request…':'Loading guest requests…',true);
  try{
    const [response,staffResponse]=await Promise.all([
      operations('guest_enquiries',undefined,{reference}),
      ['owner','manager'].includes(currentRole)?operations('staff_memberships').catch(()=>({data:[]})):Promise.resolve({data:[]})
    ]);
    if(!stillCurrent())return;
    const records=Array.isArray(response.data)?response.data:[];
    const staffRows=Array.isArray(staffResponse.data)?staffResponse.data:[];
    const eventStaff=staffRows.filter(person=>person.active&&person.role==='events');
    const conciergeStaff=staffRows.filter(person=>person.active&&person.role==='concierge');
    const facilityStaff=staffRows.filter(person=>person.active&&person.role==='facilities');
    if(['owner','manager'].includes(currentRole))void loadServiceCalendar();
    const resourceResult=await operations('hotel_service_resources').catch(()=>({data:[]}));
    const slotResult=await operations('hotel_service_availability_slots').catch(()=>({data:[]}));
    const bookingResult=await operations('hotel_service_bookings').catch(()=>({data:[]}));
    if(!stillCurrent())return;
    const serviceResources=Array.isArray(resourceResult.data)?resourceResult.data:[];
    const serviceSlots=Array.isArray(slotResult.data)?slotResult.data:[];
    const serviceBookings=Array.isArray(bookingResult.data)?bookingResult.data:[];
    records.forEach(record=>root.append(enquiryItem(record,eventStaff,conciergeStaff,facilityStaff,serviceResources,serviceSlots,serviceBookings,()=>loadEnquiries(rootId,reference))));
    if(reference){
      msg(statusId,records.length?'Request found.':'No matching request available for your role.',true);
      return;
    }
    if(!records.length)root.append(node('p','No requests for your team yet.','helper'));
    msg(statusId,records.length?records.length+' recent requests. '+records.filter(record=>record.status==='open').length+' new.':'Your inbox is up to date.',true);
  }catch(error){if(stillCurrent())msg(statusId,error.message||'Requests are temporarily unavailable.');}
}
const serviceCalendarState={resources:[],slots:[]};
async function loadServiceCalendar(){
  const section=maybeEl('serviceCalendarAdmin');if(!section)return;
  const manager=['owner','manager'].includes(currentRole);section.hidden=!manager;if(!manager)return;
  const list=maybeEl('serviceCalendarList'),resourceSelect=maybeEl('serviceSlotResource');
  if(!list||!resourceSelect)return;
  const property=config?.propertyId,role=currentRole,person=identity?.id;
  const current=()=>session&&config?.propertyId===property&&currentRole===role&&identity?.id===person;
  try{
    const [resourceResult,slotResult]=await Promise.all([
      operations('hotel_service_resources'),operations('hotel_service_availability_slots')
    ]);
    if(!current())return;
    serviceCalendarState.resources=Array.isArray(resourceResult.data)?resourceResult.data:[];
    serviceCalendarState.slots=Array.isArray(slotResult.data)?slotResult.data:[];
    resourceSelect.replaceChildren();
    const placeholder=node('option','Choose resource');placeholder.value='';resourceSelect.append(placeholder);
    for(const resource of serviceCalendarState.resources.filter(item=>item.active)){
      const option=node('option',SERVICE_RESOURCES[resource.department]+' · '+resource.name);
      option.value=resource.id;option.dataset.department=resource.department;resourceSelect.append(option);
    }
    const capacity=maybeEl('serviceSlotCapacity');
    const setCapacity=()=>{const exclusive=exclusiveServiceSlots.has(resourceSelect.selectedOptions[0]?.dataset.department);if(capacity){capacity.disabled=exclusive;capacity.required=!exclusive;capacity.value=exclusive?'1':capacity.value||'1';}};
    resourceSelect.onchange=setCapacity;setCapacity();
    list.replaceChildren();
    if(!serviceCalendarState.resources.length)list.append(node('p','No service resources configured yet.','helper'));
    for(const resource of serviceCalendarState.resources){
      const card=node('article',undefined,'admin-record'),heading=node('h3',resource.name+' · '+resource.department);
      card.append(heading,node('p',resource.party_limit?'Maximum party size: '+resource.party_limit:SERVICE_RESOURCES[resource.department]+' appointment resource','helper'));
      const matching=serviceCalendarState.slots.filter(slot=>slot.resource_id===resource.id);
      for(const slot of matching){
        const row=node('div',undefined,'enquiry-update');
        row.append(node('span',slot.service_date+' · '+slot.starts_at.slice(0,5)+'–'+slot.ends_at.slice(0,5)+' · '+slot.reserved_bookings+'/'+slot.max_bookings+' booked'+(slot.active?'':' · inactive')));
        if(slot.active&&Number(slot.reserved_bookings)===0){
          const disable=node('button','Remove availability','button outline');disable.type='button';
          disable.addEventListener('click',async()=>{disable.disabled=true;try{await operations('deactivate_service_slot',{p_property:property,p_slot:slot.id,p_active:false,p_version:slot.version});await loadServiceCalendar();await loadEnquiries('enquiriesList');}catch(error){msg('serviceSlotStatus',(error.message||'Could not remove availability.')+' Refresh the calendar and try again.');disable.disabled=false;}});
          row.append(disable);
        }
        card.append(row);
      }
      list.append(card);
    }
  }catch(error){if(current())msg('serviceSlotStatus',error.message||'Department availability is temporarily unavailable.');}
}
const stayHandoffRoles=new Set(['owner','manager','front_desk']);
const stayHandoffLoads=new WeakMap();
async function loadStayHandoffs(rootId,reload){
 const root=maybeEl(rootId);
 if(!root)return;
 const role=currentRole,person=identity?.id,property=config?.propertyId;
 const marker={};
 stayHandoffLoads.set(root,marker);
 const current=()=>session&&currentRole===role&&identity?.id===person&&config.propertyId===property&&stayHandoffLoads.get(root)===marker;
 root.hidden=!stayHandoffRoles.has(role);
 root.replaceChildren();
 if(root.hidden)return;
 const status=node('p','Loading requests…','form-message');
 status.setAttribute('role','status');
 const list=node('div',undefined,'admin-list');
 root.append(node('h2','Arrival and departure requests'),status,list);
 try{
  const response=await operations('guest_requests',undefined,{lane:'stay_handoff'});
  if(!current())return;
  const rows=Array.isArray(response.data)?response.data:[];
  status.textContent=rows.length?'Confirm the guest’s arrival or departure before acting.':'No requests awaiting front desk.';
  for(const row of rows){
   const arrival=row.category==='arrival_handoff';
   const card=node('article',undefined,'admin-record');
   const info=node('div');
   info.append(node('h3',arrival?'Check-in requested':'Check-out requested'),node('p','Reservation '+row.reservation_id));
   const controls=node('div',undefined,'reservation-controls');
   const approve=node('button',arrival?'Confirm check-in':'Confirm check-out','button');
   const decline=node('button','Decline request','button outline');
   for(const [button,approved] of [[approve,true],[decline,false]]){
    button.type='button';
    button.addEventListener('click',async()=>{
     if(!current()||!window.confirm(button.textContent+' for this reservation?'))return;
     approve.disabled=decline.disabled=true;
     status.textContent='Saving decision…';
     try{
      await operations('decide_stay_handoff',{p_property:property,p_request:row.id,p_approve:approved});
      if(current())await reload();
     }catch(error){if(current())status.textContent=error.message||'Could not confirm the decision.';}
     finally{
      approve.disabled=decline.disabled=false;
      if(button.isConnected&&document.activeElement===document.body)button.focus({preventScroll:true});
     }
    });
    controls.append(button);
   }
   card.append(info,controls);list.append(card);
  }
 }catch(error){if(current())status.textContent=error.message||'Requests are temporarily unavailable.';}
}
const shiftTeams={front_desk:'Front desk',concierge:'Concierge and transport'};
async function loadShiftHandoffs(rootId){
 const root=maybeEl(rootId);
 if(!root)return;
 const role=currentRole,property=config?.propertyId,user=identity?.id;
 const teams=Object.hasOwn(shiftTeams,role)?[role]:['owner','manager'].includes(role)?Object.keys(shiftTeams):[];
 root.hidden=!teams.length;
 root.replaceChildren();
 if(root.hidden)return;
 const status=node('p','Loading handoffs…','form-message');status.setAttribute('role','status');
 const current=()=>session&&currentRole===role&&config.propertyId===property&&identity?.id===user&&root.contains(status);
 const form=node('form',undefined,'catalog-form'),team=node('select'),teamLabel=node('label','Receiving team');
 for(const name of teams){const option=node('option',shiftTeams[name]);option.value=name;team.append(option);}
 teamLabel.append(team);
 const noteLabel=node('label','What should the next shift follow up?'),note=node('textarea');
 note.rows=3;note.minLength=10;note.maxLength=1000;note.required=true;noteLabel.append(note);
 const submit=node('button','Post handoff','button');submit.type='submit';
 form.append(teamLabel,noteLabel,submit);
 const list=node('div',undefined,'admin-list');
 root.append(node('h2','Shift handoffs'),form,status,list);
 async function refresh(announcement){
  try{
   const {data}=await operations('list_shift_handoffs',{p_property:property});
   if(!current())return;
   if(!Array.isArray(data))throw Error('Handoff queue unavailable.');
   list.replaceChildren();
   status.textContent=(announcement?announcement+' ':'')+(data.length?'Showing '+data.length+' handoffs.':'No handoffs have been recorded.');
   for(const row of data){
    const card=node('article',undefined,'admin-record');
    card.append(node('h3',shiftTeams[row.team]),node('p',row.note),node('p',row.acknowledged_at?'Acknowledged':'Awaiting acknowledgment','helper'));
    if(row.can_acknowledge){
     const button=node('button','Acknowledge handoff','button outline');button.type='button';
     button.addEventListener('click',async()=>{
      if(!current()||button.disabled)return;
      button.disabled=true;
      try{await operations('acknowledge_shift_handoff',{p_property:property,p_handoff:row.id});await refresh('Handoff acknowledged.');}
      catch(error){if(current())status.textContent=error.message||'Could not confirm acknowledgment. Try again.';}
      finally{button.disabled=false;}
     });
     card.append(button);
    }
    list.append(card);
   }
  }catch(error){if(current())status.textContent=error.message||'Could not load handoffs.';}
 }
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  const text=note.value.trim(),receiver=team.value;
  if(!current()||submit.disabled)return;
  if(text.length<10){status.textContent='Use at least 10 characters to describe the follow-up.';note.focus();return;}
  submit.disabled=true;status.textContent='Posting handoff…';
  try{
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(receiver+'\n'+text));
   const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
   const key='hotel-os.shift-handoff.v1:'+property+':'+user+':'+hash;
   let id=sessionStorage.getItem(key);
   if(!id){id=crypto.randomUUID();sessionStorage.setItem(key,id);}
   const result=await operations('create_shift_handoff',{p_property:property,p_handoff:id,p_team:receiver,p_note:text});
   if(!current())return;
   if(result.data!==id)throw Error('Could not confirm the handoff. Retry this entry.');
   sessionStorage.removeItem(key);
   note.value='';await refresh('Handoff posted.');
  }catch(error){if(current())status.textContent=error.message||'Could not confirm the handoff. Retry this entry.';}
  finally{submit.disabled=false;}
 });
 await refresh();
}
const privacyReviewRoles=new Set(['owner','manager','front_desk']);
const privacyLoads=new WeakMap();
async function loadPrivacyRequests(rootId,reload){
 const root=maybeEl(rootId);if(!root)return;
 const role=currentRole,person=identity?.id,property=config?.propertyId,marker={};privacyLoads.set(root,marker);
 const current=()=>session&&currentRole===role&&identity?.id===person&&config.propertyId===property&&privacyLoads.get(root)===marker;
 root.hidden=!privacyReviewRoles.has(role);root.replaceChildren();if(root.hidden)return;
 const status=node('p','Loading privacy requests…','form-message');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const list=node('div',undefined,'admin-list');root.append(node('h2','Guest privacy and contact requests'),
  node('p','Front desk may identify and route requests. Only owners or managers can record a privacy decision. Contact changes are not applied automatically.','helper'),status,list);
 try{
  const response=await operations('list_guest_privacy_requests',{p_property:property});if(!current())return;
  const rows=Array.isArray(response.data)?response.data:[],labels={contact_change:'Contact change',data_access:'Data access',data_erasure:'Data deletion'};
  status.textContent=rows.length?rows.length+' recent privacy requests.':'No privacy requests awaiting review.';
  for(const row of rows){
   if(!Object.hasOwn(labels,row.kind)||!['open','in_progress','completed','declined'].includes(row.status))continue;
   const card=node('article',undefined,'admin-record'),info=node('div');
   info.append(node('h3',labels[row.kind]),node('p','Reservation '+row.reservation_id+' · '+row.status.replace('_',' ')));
   if(row.requested_email)info.append(node('p','Requested email: '+row.requested_email,'helper'));
   if(row.requested_phone)info.append(node('p','Requested phone: '+row.requested_phone,'helper'));
   card.append(info);
   if(['owner','manager'].includes(role)&&!['completed','declined'].includes(row.status)){
    const controls=node('div',undefined,'reservation-controls');
    for(const [label,next] of [['Start review','in_progress'],['Record completed','completed'],['Decline request','declined']]){
     const button=node('button',label,'button outline');button.type='button';button.disabled=row.status===next;
     button.addEventListener('click',async()=>{if(!current()||button.disabled)return;button.disabled=true;status.textContent='Saving privacy decision…';
      try{await operations('decide_guest_privacy_request',{p_property:property,p_request:row.id,p_status:next});if(current())await reload();}
      catch(error){if(current())status.textContent=error.message||'Could not save the privacy decision.';}finally{button.disabled=false;}});
     controls.append(button);
    }
    card.append(controls);
   }
   list.append(card);
  }
 }catch(error){if(current())status.textContent=error.message||'Privacy requests are temporarily unavailable.';}
}
const housekeepingDispatchLoads=new WeakMap();
function maintenanceIssueCard(issue,facilitiesStaff=[],reload=loadHousekeepingDispatch){
 const card=node('article',undefined,'admin-record'),roomLabel='Room '+String(issue.room_id).slice(-6);
 card.append(node('h3',roomLabel+' · '+(issue.status==='open'?'Awaiting facilities':'Facilities in progress')));
 card.append(node('p',issue.details,'enquiry-detail'));
 if(issue.assigned_to)card.append(node('p','Assigned facilities staff · '+String(issue.assigned_to).slice(-6),'helper'));
 if(['owner','manager'].includes(currentRole)){
  const form=node('form',undefined,'enquiry-update'),label=node('label','Assign to facilities'),select=document.createElement('select');
  const unassigned=node('option','Unassigned');unassigned.value='';select.append(unassigned);
  for(const member of facilitiesStaff){const option=node('option','Facilities staff · '+String(member.user_id).slice(-6));option.value=member.user_id;select.append(option);}
  select.value=issue.assigned_to||'';label.append(select);const save=node('button','Save assignment','button outline');save.type='submit';save.disabled=!facilitiesStaff.length;
  const message=node('p',facilitiesStaff.length?'':'No active facilities staff are available. The room remains out of service.','form-message');message.setAttribute('role','status');message.setAttribute('aria-live','polite');form.append(label,save);card.append(form,message);
  form.addEventListener('submit',async event=>{event.preventDefault();save.disabled=true;try{await operations('assign_maintenance_issue',{p_property:config.propertyId,p_issue:issue.id,p_assignee:select.value||null,p_version:issue.version});message.textContent='Maintenance assignment saved.';await reload();}catch(error){message.textContent=(error.message||'Could not assign maintenance.')+' Refresh the queue and try again.';}finally{save.disabled=!facilitiesStaff.length;}});
 }
 if(issue.status!=='resolved'&&(['owner','manager'].includes(currentRole)||currentRole==='facilities'&&issue.assigned_to===identity?.id)){
  const form=node('form',undefined,'enquiry-update'),noteLabel=node('label','Work note'),note=document.createElement('textarea');note.maxLength=1000;note.rows=2;note.required=true;
  const next=issue.status==='open'?'in_progress':'resolved';if(next==='resolved'){note.minLength=10;note.placeholder='Describe the completed repair (10–1000 characters)';}else note.placeholder='Work started';
  noteLabel.append(note);const button=node('button',next==='in_progress'?'Start repair':'Mark repair complete','button outline');button.type='submit';
  const message=node('p','','form-message');message.setAttribute('role','status');message.setAttribute('aria-live','polite');form.append(noteLabel,button);card.append(form,message);
  form.addEventListener('submit',async event=>{event.preventDefault();if(!formValid(form))return;button.disabled=true;try{await operations('update_maintenance_issue',{p_property:config.propertyId,p_issue:issue.id,p_status:next,p_note:note.value.trim(),p_version:issue.version});message.textContent=next==='resolved'?'Repair logged. The room returned to housekeeping and is still unavailable.' :'Repair marked in progress.';await reload();}catch(error){message.textContent=(error.message||'Could not update this repair.')+' Refresh the queue and try again.';}finally{button.disabled=false;}});
 }
 return card;
}
function inspectionCard(task,roomName,reload){
 const card=node('article',undefined,'admin-record'),heading=node('h4','Inspect room '+roomName);card.append(heading);
 const form=node('form',undefined,'catalog-form'),legend=node('p','Check each item against the room. All five must pass before the room can return to service.','helper');form.append(legend);
 const checks={bathroom:'Bathroom cleaned',linen:'Linen changed',surfaces:'Surfaces clean',amenities:'Amenities restocked',safety:'Safety check'};
 const inputs={};for(const [key,labelText] of Object.entries(checks)){const input=document.createElement('input');input.type='checkbox';input.setAttribute('aria-label',labelText);inputs[key]=input;const label=node('label',labelText);label.append(input);form.append(label);}
 const outcome=document.createElement('select');outcome.setAttribute('aria-label','Room inspection decision');for(const [v,labelText] of [['passed','Approve room ready'],['reclean','Send for re-clean'],['maintenance','Escalate maintenance']]){const option=node('option',labelText);option.value=v;outcome.append(option);}const outcomeLabel=node('label','Decision');outcomeLabel.append(outcome);
 const notes=document.createElement('textarea');notes.maxLength=1000;notes.rows=2;notes.placeholder='Required for re-clean or maintenance (10–1000 characters)';const noteLabel=node('label','Inspection note');noteLabel.append(notes);
 const button=node('button','Record inspection','button');button.type='submit';const message=node('p','','form-message');message.setAttribute('role','status');message.setAttribute('aria-live','polite');form.append(outcomeLabel,noteLabel,button,message);card.append(form);
 outcome.addEventListener('change',()=>{notes.required=outcome.value!=='passed';notes.minLength=outcome.value==='passed'?0:10;});
 form.addEventListener('submit',async event=>{event.preventDefault();if(!formValid(form))return;const checklist=Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.checked]));const failures=Object.values(checklist).some(value=>!value);
  if((outcome.value==='passed'&&failures)||(outcome.value!=='passed'&&!failures)){message.textContent='Match the decision to the checklist: pass all items, or mark at least one issue for re-clean or maintenance.';return;}
  button.disabled=true;message.textContent='Recording inspection…';try{await operations('inspect_turnover',{p_property:config.propertyId,p_task:task.id,p_outcome:outcome.value,p_checklist:checklist,p_notes:notes.value.trim(),p_version:task.version});message.textContent=outcome.value==='passed'?'Inspection passed. Room is ready.':outcome.value==='maintenance'?'Maintenance escalated. Room remains out of service.':'Re-clean requested. Room remains unavailable.';await reload();}catch(error){message.textContent=(error.message||'Could not record inspection.')+' Refresh the room task and try again.';}finally{button.disabled=false;}
 });
 return card;
}
async function loadHousekeepingDispatch(){
 const section=maybeEl('housekeepingDispatch'),root=maybeEl('housekeepingDispatchList'),status=maybeEl('housekeepingDispatchStatus'),inspectionRoot=maybeEl('housekeepingInspectionList'),maintenanceRoot=maybeEl('roomMaintenanceQueue');
 if(!section||!root||!status)return;
 section.hidden=!['owner','manager'].includes(currentRole);root.replaceChildren();
 if(section.hidden)return;
 const role=currentRole,person=identity?.id,property=config?.propertyId,marker={};housekeepingDispatchLoads.set(root,marker);
 const current=()=>session&&currentRole===role&&identity?.id===person&&config?.propertyId===property&&housekeepingDispatchLoads.get(root)===marker;
 status.textContent='Loading pending room turnover…';
 try{
  const [taskData,inspectionData,staffData,roomData,maintenanceData]=await Promise.all([
   operations('housekeeping_tasks',undefined,{lane:'turnover'}),operations('housekeeping_tasks',undefined,{lane:'inspection'}),operations('staff_memberships'),operations('rooms'),operations('room_maintenance_issues')
  ]);
  if(!current())return;
  const staff=(Array.isArray(staffData.data)?staffData.data:[]).filter(row=>row.active&&row.role==='housekeeping');
  const facilitiesStaff=(Array.isArray(staffData.data)?staffData.data:[]).filter(row=>row.active&&row.role==='facilities');
  const rooms=new Map((Array.isArray(roomData.data)?roomData.data:[]).map(row=>[row.id,row.room_number]));
  const tasks=(Array.isArray(taskData.data)?taskData.data:[]).filter(row=>row.reservation_id&&row.status!=='completed'&&row.status!=='cancelled');
  const inspections=Array.isArray(inspectionData.data)?inspectionData.data:[];
  const issues=(Array.isArray(maintenanceData.data)?maintenanceData.data:[]).filter(row=>row.status!=='resolved');
  if(!tasks.length)status.textContent='No active checkout turnover tasks.';
  for(const task of tasks){
   const room=rooms.get(task.room_id)||String(task.room_id).slice(0,8),card=node('article',undefined,'admin-record'),info=node('div');
   info.append(node('h3','Room '+room),node('p',task.status==='pending'?'Pending cleaning':'Cleaning in progress','helper'));
   const assignee=staff.find(row=>row.user_id===task.assignee_id);
   info.append(node('p',assignee?'Assigned to housekeeping staff · '+String(assignee.user_id).slice(-6):task.assignee_id?'Assigned to unavailable staff · '+String(task.assignee_id).slice(-6):'Unassigned','helper'));card.append(info);
   if(task.status==='pending'){
    const form=node('form',undefined,'enquiry-update'),label=node('label','Assign to housekeeping'),select=document.createElement('select');
    select.setAttribute('aria-label','Assign room '+room+' to housekeeping');
    const unassigned=node('option','Unassigned');unassigned.value='';select.append(unassigned);
    if(task.assignee_id&&!assignee){const unavailable=node('option','Unavailable staff · '+String(task.assignee_id).slice(-6));unavailable.value=task.assignee_id;select.append(unavailable);}
    for(const member of staff){const option=node('option','Housekeeping staff · '+String(member.user_id).slice(-6));option.value=member.user_id;select.append(option);}
    select.value=task.assignee_id||'';label.append(select);
    const save=node('button','Save assignment','button outline');save.type='submit';
    const result=node('p','','form-message');result.setAttribute('role','status');result.setAttribute('aria-live','polite');form.append(label,save);card.append(form,result);
    form.addEventListener('submit',async event=>{
     event.preventDefault();if(!current()||save.disabled)return;
     if(select.value===task.assignee_id&&task.assignee_id&&!assignee){result.textContent='Choose an active housekeeper or select Unassigned.';return;}
     save.disabled=select.disabled=true;result.textContent='Saving assignment…';
     try{
      await operations('assign_turnover',{p_property:property,p_task:task.id,p_assignee:select.value||null});
      if(current()){result.textContent='Assignment saved. Room condition is unchanged.';await loadHousekeepingDispatch();}
     }catch(error){if(current())result.textContent=error.message||'Could not save this assignment. Refresh tasks and try again.';}
     finally{save.disabled=select.disabled=false;}
    });
   }
   root.append(card);
  }
  if(inspectionRoot){inspectionRoot.replaceChildren();for(const task of inspections){const card=inspectionCard(task,rooms.get(task.room_id)||String(task.room_id).slice(-6),loadHousekeepingDispatch);inspectionRoot.append(card);}if(!inspections.length)inspectionRoot.append(node('p','No completed cleaning awaits inspection.','helper'));}
  if(maintenanceRoot){maintenanceRoot.replaceChildren();for(const issue of issues)maintenanceRoot.append(maintenanceIssueCard(issue,facilitiesStaff,loadHousekeepingDispatch));if(!issues.length)maintenanceRoot.append(node('p','No unresolved room maintenance issues.','helper'));}
  if(tasks.length)status.textContent=tasks.length+' active checkout turnover task'+(tasks.length===1?'':'s')+'.'+(staff.length?'':' No active housekeeping team members are available.');
 }catch(error){if(current())status.textContent=error.message||'Housekeeping tasks are temporarily unavailable.';}
}
const STAFF_VIEWS={
  events:{resource:'guest_enquiries',title:'Event enquiries',description:'Review assigned event enquiries. Confirm only after selecting an available event venue and time.'},
  front_desk:{resource:'reservations',title:'Reservations',description:'View the reservation records assigned to HOTEL front desk.'},
  concierge:{resource:'guest_enquiries',title:'Concierge requests',description:'Follow up on concierge and transport enquiries. Requests remain unconfirmed until the guest receives a separate confirmation.'},
  facilities:{resource:'room_maintenance_issues',title:'Facilities maintenance',description:'Work assigned room maintenance issues. A repaired room returns to housekeeping and stays unavailable until cleaning and inspection pass.'},
  restaurant:{resource:'restaurant_orders',title:'Restaurant orders',description:'Review restaurant orders authorized for your role.'},
  inventory:{resource:'stock_balances',title:'Inventory items',description:'Review stock balances, record receipts, waste and returns, and submit physical counts for management review.'},
  housekeeping:{resource:'housekeeping_tasks',title:'Room turnover',description:'Start cleaning after checkout, then mark the room ready.'},
  accountant:{resource:'payment_transactions',title:'Payment transactions',description:'Review payment records authorized for finance staff.'}
};
const STAFF_SECTION_IDS=Object.freeze({
  login:'loginSection',reset:'resetPasswordSection',password:'setPasswordSection',
  admin:'dashboardSection',staff:'staffWorkspace'
});
function loggedIn(view){
  const activeId=STAFF_SECTION_IDS[view];
  if(!activeId||!el(activeId)){
    throw Error('The HOTEL staff page is missing a required section. Refresh this page and try again.');
  }
  for(const [name,id] of Object.entries(STAFF_SECTION_IDS)){
    const section=maybeEl(id);
    if(section)section.hidden=name!==view;
  }
  if(view==='login'){
    window.HotelFinance?.clear();
    window.HotelReservationApprovals?.clear();
    for(const id of ['staffShiftHandoffs','adminShiftHandoffs'])maybeEl(id)?.replaceChildren();
    // A stale or incomplete dashboard must not break the staff login form.
    try{window.HotelDailyRecords?.clear();}catch(error){console.warn('Could not clear daily workspace',error);}
    try{window.HotelCatalogAdmin?.clear();}catch(error){console.warn('Could not clear catalog workspace',error);}
  }
}
function simpleStaffItem(item,index){
  const card=node('div',undefined,'admin-record');
  const desc=node('div');
  const title=String(item.room_number||item.name||item.action||item.status||'Record '+(index+1));
  desc.append(node('div',title,'name'));
  const fields=['status','created_at','check_in','check_out','unit','role'];
  const detail=fields.filter(k=>item[k]!==null&&item[k]!==undefined).map(k=>k.replace(/_/g,' ')+': '+String(item[k]).slice(0,90)).join(' · ');
  if(detail)desc.append(node('small',detail));
  card.append(desc);return card;
}
function inventoryCountForm(item,latestCount){
  const box=node('section',undefined,'admin-count-review');
  if(latestCount){
    const state={pending:'Awaiting manager review',approved:'Last count approved',rejected:'Last count rejected',stale:'Ledger changed after this count; submit a new count'}[latestCount.status]||'Count status unavailable';
    box.append(node('p',state+' · Counted '+latestCount.counted_quantity+' '+item.unit+' against '+latestCount.expected_quantity+' '+item.unit+' (variance '+latestCount.variance+').','helper'));
  }
  if(latestCount?.status==='pending')return box;
  const form=node('form',undefined,'catalog-form');
  const quantityLabel=node('label','Physical count ('+item.unit+')'),quantity=node('input');
  quantity.type='number';quantity.name='counted';quantity.min='0';quantity.max='100000000';quantity.step='0.001';quantity.required=true;quantity.setAttribute('aria-label','Physical count for '+item.name);
  quantityLabel.append(quantity);
  const noteLabel=node('label','Count note'),note=node('textarea');note.name='note';note.minLength=10;note.maxLength=1000;note.required=true;note.rows=2;note.placeholder='Where and when was this item counted?';
  noteLabel.append(note);
  const status=node('p','','form-message form-wide');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const submit=node('button','Submit physical count','button');submit.type='submit';form.append(quantityLabel,noteLabel,submit,status);box.append(form);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(currentRole!=='inventory'||!session||!identity?.id||submit.disabled||!form.reportValidity())return;
    const details={p_property:config.propertyId,p_item:item.stock_item_id,p_counted:Number(quantity.value),p_note:note.value.trim()};
    const key='hotel-os.inventory-count.v1:'+config.propertyId+':'+identity.id+':'+item.stock_item_id;
    const pending=inventoryRequest(key,details);
    submit.disabled=true;status.textContent='Submitting count for manager review…';
    try{
      await operations('submit_stock_count',{...details,p_request_key:pending.requestKey});
      clearInventoryRequest(key);await loadStaffWorkspace();
      msg('staffWorkspaceStatus','Physical count recorded. Any variance will not change stock until a manager approves it.',true);
    }catch(error){status.textContent=(error.message||'Could not confirm the count.')+' Retry the same item, quantity and note to safely check this request.';}
    finally{submit.disabled=false;}
  });
  return box;
}

function inventoryStaffItem(item,latestCount){
  const card=node('article',undefined,'admin-record');
  const info=node('div');
  info.append(node('h3',item.name||'Stock item'),node('p','SKU '+item.sku+' · '+item.unit+' · Reorder at '+item.reorder_level+' '+item.unit));
  const balance=Number(item.on_hand);
  info.append(node('p',(Number.isFinite(balance)?String(balance):'—')+' '+item.unit+(item.low_stock?' · Low stock':''),'helper'));
  card.append(info);
  const form=node('form',undefined,'catalog-form');
  const movementLabel=node('label','Movement'),movement=node('select');movement.name='reason';
  for(const [value,label] of [['receipt','Received'],['waste','Waste'],['return','Returned to stock']]){
    const option=node('option',label);option.value=value;movement.append(option);
  }
  movementLabel.append(movement);
  const quantityLabel=node('label','Quantity ('+item.unit+')'),quantity=node('input');
  quantity.type='number';quantity.name='quantity';quantity.step='0.001';quantity.min='0.001';quantity.max='100000000';quantity.required=true;
  quantityLabel.append(quantity);
  const status=node('p','','form-message form-wide');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
  const button=node('button','Record movement','button');button.type='submit';
  movement.addEventListener('change',()=>{quantity.min='0.001';});
  form.append(movementLabel,quantityLabel,button,status);card.append(form);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(currentRole!=='inventory'||!session||!identity?.id||!form.reportValidity()||button.disabled)return;
    const value=Number(quantity.value),reason=movement.value;
    const delta=reason==='waste'?-Math.abs(value):Math.abs(value);
    if(!Number.isFinite(delta)||delta===0){status.textContent='Enter a non-zero quantity.';return;}
    const details={p_property:config.propertyId,p_item:item.stock_item_id,p_delta:delta,p_reason:reason};
    const fingerprint=JSON.stringify(details),storageKey='hotel-os.inventory-movement.v1:'+config.propertyId+':'+identity.id+':'+item.stock_item_id;
    let pending=pendingInventoryMovements.get(storageKey);
    try{
      const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');
      if(saved?.fingerprint===fingerprint&&/^[0-9a-f-]{36}$/i.test(saved.requestKey||''))pending=saved;
      else if(saved)sessionStorage.removeItem(storageKey);
    }catch{}
    if(pending?.fingerprint!==fingerprint)pending={fingerprint,requestKey:crypto.randomUUID()};
    pendingInventoryMovements.set(storageKey,pending);
    try{sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch{}
    button.disabled=true;status.textContent='Recording movement…';
    try{
      await operations('stock_adjustment',{...details,p_request_key:pending.requestKey});
      pendingInventoryMovements.delete(storageKey);
      try{sessionStorage.removeItem(storageKey);}catch{}
      quantity.value='';status.textContent='Movement recorded. Refreshing the balance…';
      await loadStaffWorkspace();
      msg('staffWorkspaceStatus','Stock movement saved; balances have been refreshed.',true);
    }catch(error){status.textContent=(error.message||'Could not confirm the movement.')+' Retry the same item, reason and quantity to safely check this request.';}
    finally{button.disabled=false;}
  });
  card.append(inventoryCountForm(item,latestCount));
  return card;
}
function inventoryRequest(storageKey,payload){
  const fingerprint=JSON.stringify(payload);let pending=null;
  try{
    const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');
    if(saved?.fingerprint===fingerprint&&/^[0-9a-f-]{36}$/i.test(saved.requestKey||''))pending=saved;
    else if(saved)sessionStorage.removeItem(storageKey);
  }catch{}
  if(!pending)pending={fingerprint,requestKey:crypto.randomUUID()};
  try{sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch{}
  return pending;
}
function clearInventoryRequest(storageKey){try{sessionStorage.removeItem(storageKey);}catch{}}
async function loadStockCountApprovals(){
  const section=maybeEl('stockCountApprovals'),root=maybeEl('stockCountApprovalList');
  if(!section||!root)return;
  const authorized=['owner','manager'].includes(currentRole);
  section.hidden=!authorized;
  if(!authorized){root.replaceChildren();return;}
  const generation=Number(root.dataset.generation||0)+1;root.dataset.generation=String(generation);
  const account=identity?.id,refresh=maybeEl('refreshStockCounts');
  if(refresh)refresh.onclick=()=>void loadStockCountApprovals();
  root.replaceChildren(node('p','Loading physical counts…','helper'));
  try{
    const [countsResult,itemsResult]=await Promise.all([
      operations('stock_counts',undefined,{state:'pending'}),operations('stock_items')
    ]);
    if(!session||identity?.id!==account||Number(root.dataset.generation)!==generation)return;
    if(!Array.isArray(countsResult.data)||!Array.isArray(itemsResult.data))throw Error('Inventory review records unavailable.');
    const items=new Map(itemsResult.data.map(item=>[item.id,item]));
    const rows=countsResult.data.filter(count=>count?.property_id===config.propertyId&&count.status==='pending');
    root.replaceChildren();
    if(!rows.length){root.append(node('p','No physical counts are waiting for review.','helper'));return;}
    for(const count of rows){
      const item=items.get(count.stock_item_id),unit=item?.unit||'units';
      const card=node('article',undefined,'admin-record stock-count-review');
      card.append(node('h3',(item?.name||'Stock item')+' · '+(item?.sku||String(count.stock_item_id).slice(0,8))),
        node('p','System balance '+count.expected_quantity+' '+unit+' · Physical count '+count.counted_quantity+' '+unit+' · Variance '+count.variance+' '+unit,'approval-details'),
        node('p','Count note: '+count.count_note,'approval-details'));
      const form=node('form',undefined,'catalog-form'),noteLabel=node('label','Management decision note'),note=node('textarea');
      note.minLength=10;note.maxLength=1000;note.required=true;note.rows=2;note.placeholder='Record why this variance is approved or rejected.';
      noteLabel.append(note);
      const status=node('p','','form-message form-wide');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
      const approve=node('button','Approve and post variance','button');approve.type='button';
      const reject=node('button','Reject count','button');reject.type='button';reject.className='button outline';
      for(const [button,decision] of [[approve,true],[reject,false]]){
        button.addEventListener('click',async()=>{
          if(!['owner','manager'].includes(currentRole)||!session||Number(root.dataset.generation)!==generation||button.disabled||!form.reportValidity())return;
          const text=note.value.trim();
          if(!window.confirm(decision?'Approve this physical count? The recorded variance will be posted once to the inventory ledger.':'Reject this physical count? Stock quantities will remain unchanged.'))return;
          approve.disabled=reject.disabled=true;status.textContent='Recording management decision…';
          try{
            const result=await operations('decide_stock_count',{p_property:config.propertyId,p_count:count.id,p_approve:decision,p_note:text,p_version:count.version});
            if(!session||Number(root.dataset.generation)!==generation)return;
            const outcome=result?.data;
            status.textContent=outcome==='approved'?'Approved. The variance was posted once to stock.':
              outcome==='rejected'?'Rejected. Stock remains unchanged.':
              outcome==='stale'?'The ledger changed after this count. No adjustment was posted; ask staff to count again.':'Decision recorded: '+String(outcome||'unknown')+'.';
            await loadStockCountApprovals();
            if(outcome==='approved')maybeEl('refreshStockButton')?.click();
          }catch(error){if(session&&Number(root.dataset.generation)===generation)status.textContent=(error.message||'Could not verify the decision.')+' Refresh the queue before retrying.';}
          finally{approve.disabled=reject.disabled=false;}
        });
      }
      form.append(noteLabel,approve,reject,status);card.append(form);root.append(card);
    }
  }catch(error){
    if(session&&Number(root.dataset.generation)===generation)root.replaceChildren(node('p',error.message||'Count review is temporarily unavailable. No approval was assumed.','helper'));
  }
}

async function loadInventoryPurchasing(sectionId='staffInventoryPurchasing',hostId='staffInventoryPurchasingContent'){
  const section=maybeEl(sectionId);
  if(!section)return;
  const inventory=currentRole==='inventory',approver=['owner','manager'].includes(currentRole);
  section.hidden=!inventory&&!approver;
  if(!inventory&&!approver)return;
  const host=el(hostId),account=identity?.id,role=currentRole,property=config.propertyId;
  host.textContent='Loading suppliers and purchase orders…';
  try{
    const [supplierData,itemData,orderData,lineData]=await Promise.all([
      operations('suppliers'),operations('stock_items'),operations('purchase_orders'),operations('purchase_order_lines')
    ]);
    if(!session||identity?.id!==account||currentRole!==role||config.propertyId!==property)return;
    const suppliers=supplierData.data||[],items=itemData.data||[],orders=orderData.data||[],lines=lineData.data||[];
    const supplierNames=new Map(suppliers.map(item=>[item.id,item.name]));
    const itemNames=new Map(items.map(item=>[item.id,item.name+' ('+item.unit+')']));
    const content=document.createDocumentFragment();
    const supplierForm=node('form',undefined,'catalog-form'),supplierHeading=node('h3','Add a supplier');
    const supplierName=node('input'),supplierContact=node('input');
    supplierName.name='name';supplierName.minLength=2;supplierName.maxLength=140;supplierName.required=true; supplierName.autocomplete='organization';
    supplierContact.name='contact';supplierContact.maxLength=240;supplierContact.autocomplete='off';
    const supplierNameLabel=node('label','Supplier name');supplierNameLabel.append(supplierName);
    const supplierContactLabel=node('label','Contact details (optional)');supplierContactLabel.append(supplierContact);
    const supplierStatus=node('p','','form-message form-wide');supplierStatus.setAttribute('role','status');supplierStatus.setAttribute('aria-live','polite');
    const supplierButton=node('button','Save supplier','button');supplierButton.type='submit';
    supplierForm.append(supplierHeading,supplierNameLabel,supplierContactLabel,supplierButton,supplierStatus);
    supplierForm.addEventListener('submit',async event=>{
      event.preventDefault();if(currentRole!=='inventory'||!formValid(supplierForm)||supplierButton.disabled)return;
      const details={p_property:property,p_name:supplierName.value.trim(),p_contact:supplierContact.value.trim()||null};
      const storageKey='hotel-os.inventory-supplier.v1:'+property+':'+account,pending=inventoryRequest(storageKey,details);
      supplierButton.disabled=true;supplierStatus.textContent='Saving supplier…';
      try{await operations('create_supplier',{...details,p_request_key:pending.requestKey});clearInventoryRequest(storageKey);supplierForm.reset();await loadStaffWorkspace();}
      catch(error){supplierStatus.textContent=(error.message||'Could not confirm this supplier.')+' Retry with the same details to safely check the request.';}
      finally{supplierButton.disabled=false;}
    });
    if(inventory)content.append(supplierForm);

    const orderForm=node('form',undefined,'catalog-form'),orderHeading=node('h3','Create a draft purchase order');
    const supplierSelect=node('select');supplierSelect.name='supplier';supplierSelect.required=true;
    supplierSelect.append(new Option('Choose a supplier',''));
    suppliers.forEach(supplier=>supplierSelect.append(new Option(supplier.name,supplier.id)));
    const supplierSelectLabel=node('label','Supplier');supplierSelectLabel.append(supplierSelect);
    const orderLines=node('div');orderLines.className='form-wide admin-list';
    const lineStatus=node('p','','form-message form-wide');lineStatus.setAttribute('role','status');lineStatus.setAttribute('aria-live','polite');
    const orderStatus=node('p','','form-message form-wide');orderStatus.setAttribute('role','status');orderStatus.setAttribute('aria-live','polite');
    const addLine=node('button','Add stock item','button outline');addLine.type='button';
    const orderButton=node('button','Save draft order','button');orderButton.type='submit';orderButton.disabled=!suppliers.length||!items.length;
    const addOrderLine=()=>{
      const row=node('div',undefined,'admin-record');
      const itemSelect=node('select'),quantity=node('input'),cost=node('input');
      itemSelect.required=true;itemSelect.append(new Option('Choose stock item',''));
      items.forEach(item=>itemSelect.append(new Option(item.name+' · '+item.sku,item.id)));
      quantity.type='number';quantity.min='0.001';quantity.max='100000000';quantity.step='0.001';quantity.required=true;quantity.value='1';
      cost.type='number';cost.min='0';cost.max='9000000000000000';cost.step='1';cost.required=true;cost.value='0';
      const itemLabel=node('label','Stock item');itemLabel.append(itemSelect);
      const quantityLabel=node('label','Quantity ordered');quantityLabel.append(quantity);
      const costLabel=node('label','Unit cost (minor units)');costLabel.append(cost);
      const remove=node('button','Remove line','button outline');remove.type='button';remove.addEventListener('click',()=>row.remove());
      row.append(itemLabel,quantityLabel,costLabel,remove);orderLines.append(row);
    };
    addLine.addEventListener('click',addOrderLine);addOrderLine();
    orderForm.append(orderHeading,supplierSelectLabel,orderLines,addLine,lineStatus,orderButton,orderStatus);
    orderForm.addEventListener('submit',async event=>{
      event.preventDefault();if(currentRole!=='inventory'||!formValid(orderForm)||orderButton.disabled)return;
      const payload=Array.from(orderLines.children).map(row=>({stock_item_id:row.querySelector('select').value,quantity:Number(row.querySelectorAll('input')[0].value),unit_cost_minor:Number(row.querySelectorAll('input')[1].value)}));
      const details={p_property:property,p_supplier:supplierSelect.value,p_lines:payload};
      orderButton.disabled=true;orderStatus.textContent='Saving draft order…';
      const storageKey='hotel-os.inventory-order.v1:'+property+':'+account,pending=inventoryRequest(storageKey,details);
      try{await operations('create_purchase_order',{...details,p_request_key:pending.requestKey});clearInventoryRequest(storageKey);await loadStaffWorkspace();}
      catch(error){orderStatus.textContent=(error.message||'Could not confirm this order.')+' Retry unchanged to safely check the same draft request.';}
      finally{orderButton.disabled=false;}
    });
    if(inventory)content.append(orderForm);

    const list=node('div',undefined,'admin-list');
    if(!orders.length)list.append(node('p','No purchase orders yet.','helper'));
    for(const order of orders.slice(0,100)){
      const card=node('article',undefined,'admin-record'),detail=node('div');
      detail.append(node('h4','Order '+String(order.id).slice(0,8)+' · '+String(order.status).replace(/_/g,' ')));
      detail.append(node('p',(supplierNames.get(order.supplier_id)||'Supplier')+' · '+new Date(order.created_at).toLocaleDateString(),'helper'));
      const orderLines=lines.filter(line=>line.purchase_order_id===order.id);
      orderLines.forEach(line=>detail.append(node('p',(itemNames.get(line.stock_item_id)||'Stock item')+': '+line.received_quantity+' received of '+line.quantity+' · '+money(Number(line.unit_cost_minor))+' per unit','helper')));
      card.append(detail);
      if(order.status==='draft'){
        const controls=node('div',undefined,'admin-actions');
        const submitButton=node('button','Request manager approval','button outline');submitButton.type='button';
        submitButton.addEventListener('click',async()=>{if(currentRole!=='inventory'||submitButton.disabled)return;submitButton.disabled=true;try{await operations('submit_purchase_order',{p_property:property,p_order:order.id});await loadInventoryPurchasing(sectionId,hostId);}catch(error){msg('staffWorkspaceStatus',error.message||'Could not request approval.');}finally{submitButton.disabled=false;}});
        if(inventory)controls.append(submitButton);
        const cancelForm=node('form',undefined,'catalog-form'),reason=node('input'),cancelButton=node('button','Cancel draft','button outline');
        reason.minLength=10;reason.maxLength=1000;reason.required=true;reason.placeholder='Reason (10–1000 characters)';cancelButton.type='submit';cancelForm.append(reason,cancelButton);
        cancelForm.addEventListener('submit',async event=>{event.preventDefault();if(currentRole!=='inventory'||!formValid(cancelForm)||cancelButton.disabled)return;cancelButton.disabled=true;try{await operations('cancel_draft_purchase_order',{p_property:property,p_order:order.id,p_reason:reason.value.trim()});await loadStaffWorkspace();}catch(error){msg('staffWorkspaceStatus',error.message||'Could not cancel this draft.');}finally{cancelButton.disabled=false;}});
        if(inventory)controls.append(cancelForm);if(controls.childElementCount)card.append(controls);
      }else if(order.status==='pending_approval'){
        detail.append(node('p','Waiting for a manager to approve this order.','helper'));
        if(approver){
          const approve=node('button','Approve supplier order','button outline');approve.type='button';
          approve.addEventListener('click',async()=>{if(!['owner','manager'].includes(currentRole)||approve.disabled)return;approve.disabled=true;try{await operations('approve_purchase_order',{p_property:property,p_order:order.id});await loadInventoryPurchasing(sectionId,hostId);}catch(error){msg('staffWorkspaceStatus',error.message||'Could not approve this order.');}finally{approve.disabled=false;}});
          card.append(approve);
        }
      }else if(['submitted','part_received'].includes(order.status)){
        const receiveForm=node('form',undefined,'catalog-form'),receiveTitle=node('h4','Record delivery'),receiveStatus=node('p','','form-message form-wide');
        receiveStatus.setAttribute('role','status');receiveStatus.setAttribute('aria-live','polite');
        const pendingLines=[];
        orderLines.filter(line=>Number(line.received_quantity)<Number(line.quantity)).forEach(line=>{
          const item=itemNames.get(line.stock_item_id)||'Stock item',remaining=Number(line.quantity)-Number(line.received_quantity),quantity=node('input');
          quantity.type='number';quantity.min='0';quantity.max=String(remaining);quantity.step='0.001';quantity.value='0';quantity.setAttribute('aria-label','Delivery quantity for '+item);
          const label=node('label',item+' · '+remaining+' outstanding');label.append(quantity);receiveForm.append(label);
          pendingLines.push({line,quantity});
        });
        const receiveButton=node('button','Record delivery','button');receiveButton.type='submit';
        receiveForm.prepend(receiveTitle);receiveForm.append(receiveButton,receiveStatus);
        receiveForm.addEventListener('submit',async event=>{
          event.preventDefault();if(!['inventory','owner','manager'].includes(currentRole)||!formValid(receiveForm)||receiveButton.disabled)return;
          const received=pendingLines.filter(entry=>Number(entry.quantity.value)>0).map(({line,quantity})=>({stock_item_id:line.stock_item_id,quantity:Number(quantity.value)}));
          if(!received.length){receiveStatus.textContent='Enter at least one quantity received.';return;}
          const details={p_property:property,p_order:order.id,p_lines:received};
          const storageKey='hotel-os.inventory-receipt.v1:'+property+':'+account+':'+order.id,pending=inventoryRequest(storageKey,details);
          receiveButton.disabled=true;receiveStatus.textContent='Recording delivery and updating balances…';
          try{await operations('receive_purchase_order',{...details,p_request_key:pending.requestKey});clearInventoryRequest(storageKey);await loadInventoryPurchasing(sectionId,hostId);if(currentRole==='inventory')await loadStaffWorkspace();}
          catch(error){receiveStatus.textContent=(error.message||'Could not confirm this delivery.')+' Retry unchanged to safely check this receipt.';}
          finally{receiveButton.disabled=false;}
        });
        card.append(receiveForm);
      }
      list.append(card);
    }
    const ordersHeading=node('h3','Purchase orders');content.append(ordersHeading,list);host.replaceChildren(content);
  }catch(error){host.textContent=error.message||'Purchasing records could not be loaded. Refresh and try again.';}
}
function formValid(form){return typeof form.reportValidity==='function'?form.reportValidity():true;}
function housekeepingItem(item,roomNumbers){
  const card=node('article',undefined,'admin-record');
  const info=node('div');
  info.append(node('h3','Room '+(roomNumbers.get(item.room_id)||String(item.room_id).slice(0,8))),
    node('p',item.status==='pending'?'Cleaning needed':'Cleaning in progress'));
  card.append(info);
  if(item.assignee_id&&item.assignee_id!==identity?.id){
    info.append(node('p','Assigned to another staff member.','helper'));
    return card;
  }
  const next=item.status==='pending'?'in_progress':'completed';
  const button=node('button',next==='in_progress'?'Start cleaning':'Mark room ready','button outline');
  button.type='button';
  button.addEventListener('click',async()=>{
    if(currentRole!=='housekeeping'||button.disabled)return;
    button.disabled=true;msg('staffWorkspaceStatus','Saving turnover…',true);
    try{
      await operations('update_turnover',{p_property:config.propertyId,p_task:item.id,p_status:next});
      await loadStaffWorkspace();
    }catch(error){msg('staffWorkspaceStatus',error.message||'Could not update this task.');}
    finally{button.disabled=false;}
  });
  card.append(button);
  return card;
}
async function loadStaffWorkspace(){
  const view=STAFF_VIEWS[currentRole];
  if(!view){msg('staffWorkspaceStatus','No staff workspace is configured for this role. Ask the owner for assistance.');return;}
  el('staffRoleLabel').textContent='HOTEL '+currentRole.replace(/_/g,' ').toUpperCase();
  el('staffWorkspaceTitle').textContent=view.title;
  el('staffWorkspaceDescription').textContent=view.description;
  const root=el('staffWorkspaceRecords');
  root.replaceChildren();msg('staffWorkspaceStatus','Loading your records…',true);
  void loadStayHandoffs('staffStayHandoffs',loadStaffWorkspace);
  void loadShiftHandoffs('staffShiftHandoffs');
  void loadPrivacyRequests('staffPrivacyRequests',loadStaffWorkspace);
  const enquiriesCard=maybeEl('staffEnquiriesCard');
  if(enquiriesCard)enquiriesCard.hidden=!ENQUIRY_ROLES.has(currentRole);
  if(ENQUIRY_ROLES.has(currentRole)&&maybeEl('staffEnquiriesList'))void loadEnquiries('staffEnquiriesList');
  try{
    const housekeeping=currentRole==='housekeeping';
    const account=identity?.id,role=currentRole;
    const [data,roomData,countData]=await Promise.all([
      role==='concierge'?Promise.resolve({data:[]}):operations(view.resource,undefined,housekeeping?{lane:'turnover'}:{}),
      housekeeping?operations('rooms').catch(()=>({data:[]})):Promise.resolve({data:[]}),
      role==='inventory'?operations('stock_counts').catch(()=>({data:[]})):Promise.resolve({data:[]})
    ]);
    if(!session||identity?.id!==account||currentRole!==role)return;
    const roomNumbers=new Map((roomData.data||[]).map(room=>[room.id,room.room_number]));
    const latestCounts=new Map();
    for(const count of Array.isArray(countData.data)?countData.data:[])if(!latestCounts.has(count.stock_item_id))latestCounts.set(count.stock_item_id,count);
    const rows=Array.isArray(data.data)?data.data:[];
    rows.slice(0,100).forEach((record,i)=>{
      const card=currentRole==='inventory'?inventoryStaffItem(record,latestCounts.get(record.stock_item_id)):currentRole==='facilities'?maintenanceIssueCard(record,[],loadStaffWorkspace):housekeeping&&record.reservation_id?housekeepingItem(record,roomNumbers):simpleStaffItem(record,i);
      if(currentRole==='front_desk'&&record.status==='confirmed'&&window.HotelReservationApprovals){
        card.append(window.HotelReservationApprovals.requestForm(record,approvalContext(loadStaffWorkspace)));
      }
      root.append(card);
    });
    const approvalRoot=maybeEl('staffReservationApprovals');
    if(approvalRoot){approvalRoot.hidden=currentRole!=='front_desk';if(currentRole==='front_desk')void window.HotelReservationApprovals?.load(approvalRoot,approvalContext(loadStaffWorkspace));}
    void loadInventoryPurchasing();
    msg('staffWorkspaceStatus',rows.length?rows.length+' records loaded.':'No records are currently assigned to this role.',true);
  }catch(err){msg('staffWorkspaceStatus',err.message||'Unable to load these records.');}
}
async function loadStaffMembers(){
  if(currentRole!=='owner')return;
  const root=el('staffMembersList'),status=el('staffMembersStatus'),account=identity?.id;
  root.replaceChildren();status.textContent='Loading staff access…';
  try{
    const data=await operations('list_staff_access',{p_property:config.propertyId});
    if(!session||identity?.id!==account||currentRole!=='owner')return;
    const rows=Array.isArray(data.data)?data.data:[];
    if(!rows.length){status.textContent='No staff accounts have access yet.';return;}
    for(const person of rows){
      const card=node('div',undefined,'admin-record');
      const info=node('div');
      const accountLabel=typeof person.email==='string'&&person.email?person.email:'Staff account · '+String(person.user_id||'').slice(-8);
      info.append(node('div',accountLabel,'name'));
      info.append(node('small',person.role==='owner'?'Hotel owner · ownership changes require a separate process':
        (person.active?'Active access':'Inactive access')));
      card.append(info);
      if(person.role!=='owner'&&typeof person.user_id==='string'&&typeof person.active==='boolean'){
        const controls=node('div',undefined,'admin-controls');
        const roleLabel=node('label','Role for '+accountLabel+' '),roleSelect=document.createElement('select');
        roleSelect.setAttribute('aria-label','Role for '+accountLabel);
        for(const [value,label] of [['manager','Manager'],['front_desk','Front desk'],['concierge','Concierge'],['facilities','Facilities'],['events','Events'],['restaurant','Restaurant'],['inventory','Inventory'],['housekeeping','Housekeeping'],['accountant','Accountant']]){
          const option=document.createElement('option');option.value=value;option.textContent=label;roleSelect.append(option);
        }
        roleSelect.value=person.role;
        const activeLabel=node('label','Access for '+accountLabel+' '),activeSelect=document.createElement('select');
        activeSelect.setAttribute('aria-label','Access for '+accountLabel);
        for(const [value,label] of [['true','Active'],['false','Inactive']]){const option=document.createElement('option');option.value=value;option.textContent=label;activeSelect.append(option);}
        activeSelect.value=String(person.active);
        roleLabel.append(roleSelect);activeLabel.append(activeSelect);
        const save=node('button','Save access','button outline');save.type='button';save.disabled=true;
        const message=node('p',undefined,'form-message');message.setAttribute('role','status');message.setAttribute('aria-live','polite');
        const changed=()=>{save.disabled=roleSelect.value===person.role&&activeSelect.value===String(person.active);};
        roleSelect.addEventListener('change',changed);activeSelect.addEventListener('change',changed);
        save.addEventListener('click',async()=>{
          if(save.disabled||currentRole!=='owner')return;
          if(activeSelect.value==='false'&&person.active&&!window.confirm('Deactivate '+accountLabel+'? Their hotel access will be denied on their next request.'))return;
          save.disabled=true;roleSelect.disabled=true;activeSelect.disabled=true;message.textContent='Saving access…';
          try{
            await operations('update_staff_access',{p_property:config.propertyId,p_user:person.user_id,
              p_expected_role:person.role,p_expected_active:person.active,p_role:roleSelect.value,p_active:activeSelect.value==='true'});
            message.textContent='Staff access updated. The account change is recorded in the hotel audit log.';
            await loadStaffMembers();
          }catch(error){message.textContent=error.message||'Could not update staff access. Refresh the list before trying again.';save.disabled=false;roleSelect.disabled=false;activeSelect.disabled=false;}
        });
        controls.append(roleLabel,activeLabel,save);card.append(controls,message);
      }
      root.append(card);
    }
    status.textContent='Staff access loaded. Role and active status changes are audited.';
  }catch(err){status.textContent=err.message||'Unable to load staff access.';}
}
async function loadStaffInvites(){
  if(currentRole!=='owner')return;
  const root=maybeEl('staffInvitesList'),status=maybeEl('staffInvitesStatus'),account=identity?.id;
  if(!root||!status)return;
  root.replaceChildren();status.textContent='Loading pending invitations…';
  try{
    const result=await operations('list_staff_invites',{p_property:config.propertyId});
    if(!session||identity?.id!==account||currentRole!=='owner')return;
    const rows=Array.isArray(result.data)?result.data:[];
    if(!rows.length){status.textContent='No unaccepted invitations.';return;}
    for(const invite of rows){
      const card=node('article',undefined,'admin-record');
      const info=node('div');
      info.append(node('h3',String(invite.email||'Staff email')));
      const expiry=invite.expired?'Invitation expired · resend to issue a new link':
        'Expires '+new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(invite.expires_at));
      info.append(node('p',String(invite.role||'').replaceAll('_',' ')+' · '+expiry,'helper'));
      const revoke=node('button',undefined,'button outline');revoke.type='button';revoke.textContent='Withdraw access';
      revoke.addEventListener('click',async()=>{
        if(currentRole!=='owner'||revoke.disabled)return;
        if(!window.confirm('Withdraw hotel access for '+String(invite.email||'this invitation')+'?'))return;
        revoke.disabled=true;status.textContent='Withdrawing invitation…';
        try{
          await operations('revoke_staff_invite',{p_property:config.propertyId,p_invite:invite.id});
          await loadStaffInvites();
        }catch(error){status.textContent=error.message||'Could not withdraw this invitation. Refresh before trying again.';revoke.disabled=false;}
      });
      card.append(info,revoke);root.append(card);
    }
    status.textContent=rows.length+' unaccepted invitation'+(rows.length===1?'':'s')+'.';
  }catch(error){status.textContent=error.message||'Could not load invitations.';root.replaceChildren(node('p','Invitations are unavailable. Refresh to try again.','helper'));}
}
async function enterDashboard(){
  const role=await validateStaff();
  if(role==='owner'||role==='manager'){
    await loadData();
    const staffTab=maybeEl('staffAccessTab');
    if(staffTab)staffTab.hidden=role!=='owner';
    loggedIn('admin');
    el('financeTab').append(el('financePanel'));
    openManagementTab(new URLSearchParams(location.search).get('view')==='finance'?'finance':'daily');
    msg('actionStatus','Welcome to HOTEL.',true);
    void loadEnquiries('enquiriesList');
    if(role==='owner'){void loadStaffMembers();void loadStaffInvites();}
  }else{
    loggedIn('staff');
    await loadStaffWorkspace();
    el('staffFinanceMount').append(el('financePanel'));
    window.HotelFinance?.open(role);
  }
  msg('loginStatus','');
}
async function init(){
  loggedIn('login');
  try{
    config=await jsonFetch('/api/staff-config');
  }catch(e){
    el('setupNotice').hidden=false;
    el('setupNotice').textContent='HOTEL staff sign-in is temporarily unavailable. Please contact the property administrator.';
    el('loginButton').disabled=true;return;
  }
  try{
    const fragment=new URLSearchParams(location.hash.startsWith('#')?location.hash.slice(1):'');
    const callbackAccess=fragment.get('access_token');
    const callbackRefresh=fragment.get('refresh_token');
    const invited=fragment.get('type')==='invite'||fragment.get('type')==='recovery';
    if(callbackAccess&&callbackRefresh&&callbackAccess.length<8192&&callbackRefresh.length<8192){
      const seconds=Number(fragment.get('expires_in'));
      setSession({
        access_token:callbackAccess,
        refresh_token:callbackRefresh,
        expiresAt:Date.now()+(Number.isFinite(seconds)&&seconds>=60&&seconds<=86400?seconds:3600)*1000
      });
      history.replaceState(null,'',location.pathname+location.search);
      if(invited){loggedIn('password');return;}
    }
    const saved=JSON.parse(sessionStorage.getItem(SESSION_KEY)||'null');
    if(saved?.access_token&&saved?.refresh_token){session=saved;await enterDashboard();}
  }catch(err){
    setSession(null);currentRole=null;loggedIn('login');
    msg('loginStatus','Please sign in to your invited HOTEL account.');
  }
}
el('setPasswordForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const password=el('newPassword').value;
  if(password.length<7||password!==el('confirmPassword').value){
    msg('setPasswordStatus','Use at least seven characters, and enter the same password twice.');return;
  }
  const button=el('setPasswordButton');button.disabled=true;
  msg('setPasswordStatus','Securing your account…');
  try{
    const token=await withToken();
    await jsonFetch(config.supabaseUrl+'/auth/v1/user',{
      method:'PUT',
      headers:{apikey:config.anonKey,Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({password})
    });
    el('newPassword').value='';el('confirmPassword').value='';
    await enterDashboard();
  }catch(err){msg('setPasswordStatus',err.message||'Could not save password.');}
  finally{button.disabled=false;}
});
el('inviteStaffForm').addEventListener('submit',async e=>{
  e.preventDefault();
  if(currentRole!=='owner')return;
  const form=e.currentTarget,body=new FormData(form);
  const button=el('inviteStaffButton');button.disabled=true;
  msg('inviteStaffStatus','Sending a private HOTEL invitation…');
  try{
    const token=await withToken();
    const data=await jsonFetch('/api/staff-invite',{
      method:'POST',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({email:String(body.get('email')||'').trim(),role:String(body.get('role')||'')})
    });
    form.reset();
    msg('inviteStaffStatus',data.message||'Staff access invitation sent.',true);
    await Promise.all([loadStaffMembers(),loadStaffInvites()]);
  }catch(err){msg('inviteStaffStatus',err.message||'Could not invite staff.');}
  finally{button.disabled=false;}
});
el('refreshStaffMembers').addEventListener('click',()=>void loadStaffMembers());
el('refreshStaffInvites').addEventListener('click',()=>void loadStaffInvites());
// Supabase sends one-time recovery links; this never creates a new staff account.
el('forgotPasswordButton').addEventListener('click',()=>{
  el('resetPasswordEmail').value=el('loginEmail').value.trim();
  msg('resetPasswordStatus','');
  loggedIn('reset');
  el('resetPasswordEmail').focus();
});
el('backToLoginButton').addEventListener('click',()=>{
  msg('resetPasswordStatus','');
  loggedIn('login');
  el('loginEmail').focus();
});
el('resetPasswordForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const email=el('resetPasswordEmail').value.trim();
  const button=el('resetPasswordSubmit');
  if(!config?.supabaseUrl||!config?.anonKey){
    msg('resetPasswordStatus','Account recovery is temporarily unavailable. Please contact the HOTEL owner.');
    return;
  }
  button.disabled=true;
  msg('resetPasswordStatus','Requesting a recovery email…',true);
  try{
    const redirect=new URL('/manage.html',location.origin).href;
    await jsonFetch(config.supabaseUrl+'/auth/v1/recover?'+new URLSearchParams({redirect_to:redirect}),{
      method:'POST',
      headers:{apikey:config.anonKey,'Content-Type':'application/json'},
      body:JSON.stringify({email})
    });
    msg('resetPasswordStatus','If this email is registered, you will receive a recovery link. Check your inbox and spam folder.',true);
  }catch{
    // Do not expose whether an email exists in the authentication database.
    msg('resetPasswordStatus','We could not complete the request right now. Please try again later or contact the HOTEL owner.');
  }finally{button.disabled=false;}
});
el('toggleLoginPassword').addEventListener('click',()=>{
  const input=el('loginPassword'),button=el('toggleLoginPassword');
  const revealed=input.type==='password';
  input.type=revealed?'text':'password';
  button.textContent=revealed?'Hide':'Show';
  button.setAttribute('aria-pressed',String(revealed));
  button.setAttribute('aria-label',revealed?'Hide password':'Show password');
});
for(const field of ['loginEmail','loginPassword'])el(field).addEventListener('input',()=>{
  el('loginEmail').removeAttribute('aria-invalid');el('loginPassword').removeAttribute('aria-invalid');
});
el('loginForm').addEventListener('submit',async e=>{
  e.preventDefault();const button=el('loginButton');button.disabled=true;msg('loginStatus','Signing in…');
  try{
    const result=await jsonFetch(config.supabaseUrl+'/auth/v1/token?grant_type=password',{
      method:'POST',headers:{apikey:config.anonKey,'Content-Type':'application/json'},
      body:JSON.stringify({email:el('loginEmail').value.trim(),password:el('loginPassword').value})
    });
    if(!result.access_token||!result.refresh_token)throw Error('Sign-in response incomplete.');
    setSession({access_token:result.access_token,refresh_token:result.refresh_token,expiresAt:Date.now()+(result.expires_in||3600)*1000});
    await enterDashboard();el('loginPassword').value='';
  }catch(err){
    setSession(null);currentRole=null;loggedIn('login');
    const text=String(err.message||'');
    if(/invalid[_ ](?:login[_ ]?)?credentials|invalid_grant|incorrect password/i.test(text)){
      el('loginEmail').setAttribute('aria-invalid','true');
      el('loginPassword').setAttribute('aria-invalid','true');
      msg('loginStatus','Incorrect email or password. Check your details or use Forgot password.');
    }else if(/too many requests|rate limit|429/i.test(text)){
      msg('loginStatus','Too many attempts. Please wait before trying again.');
    }else{
      msg('loginStatus',text||'Sign in could not be completed. Please try again.');
    }
  }finally{button.disabled=false;}
});
async function signOut(){
  const token=session?.access_token;
  if(token&&config){
    try{
      await fetch(config.supabaseUrl+'/auth/v1/logout',{
        method:'POST',
        headers:{apikey:config.anonKey,Authorization:'Bearer '+token}
      });
    }catch{/* Sign-out still clears this browser session. */}
  }
  setSession(null);identity=null;currentRole=null;loggedIn('login');
  el('enquiriesList').replaceChildren();el('staffEnquiriesList').replaceChildren();
  for(const id of ['staffStayHandoffs','adminStayHandoffs','staffPrivacyRequests','adminPrivacyRequests'])maybeEl(id)?.replaceChildren();
  document.querySelectorAll('[data-find-enquiry]').forEach(form=>form.reset());
  msg('loginStatus','Signed out.',true);
}
for(const field of ['reservationSearch','reservationStatusFilter'])maybeEl(field)?.addEventListener(field==='reservationSearch'?'input':'change',renderReservations);
for(const field of ['roomSearch','roomConditionFilter'])maybeEl(field)?.addEventListener(field==='roomSearch'?'input':'change',renderInventory);
el('logoutButton').addEventListener('click',signOut);
el('staffLogoutButton').addEventListener('click',signOut);
el('staffRefreshButton').addEventListener('click',loadStaffWorkspace);
maybeEl('refreshHousekeepingDispatch')?.addEventListener('click',loadHousekeepingDispatch);
maybeEl('refreshAuditReview')?.addEventListener('click',loadAuditReview);
el('refreshButton').addEventListener('click',async()=>{
  el('refreshButton').disabled=true;msg('actionStatus','Refreshing records…');
  try{await loadData();await loadEnquiries('enquiriesList');if(el('dailyTab').hidden===false)await window.HotelDailyRecords?.load(true);if(!el('financeTab').hidden)window.HotelFinance?.open(currentRole);if(!el('menuTab').hidden||!el('stockTab').hidden)await window.HotelCatalogAdmin?.load();msg('actionStatus','Up to date.',true);}catch(e){msg('actionStatus',e.message);}
  finally{el('refreshButton').disabled=false;}
});
function openManagementTab(tab){
  if(!['daily','rates','inventory','reservations','enquiries','menu','stock','finance','staff'].includes(tab)||(tab==='staff'&&currentRole!=='owner'))return;
  document.querySelectorAll('[data-tab]').forEach(button=>{const selected=button.dataset.tab===tab;button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;});
  for(const value of ['daily','rates','inventory','reservations','enquiries','menu','stock','finance','staff']){
    const pane=maybeEl(value+'Tab');
    if(pane)pane.hidden=tab!==value;
  }
  if(tab==='finance')window.HotelFinance?.open(currentRole);else window.HotelFinance?.clear();
  if(tab==='daily'){void window.HotelDailyRecords?.load();void loadHousekeepingDispatch();}
  if(tab==='reservations')void window.HotelReservationApprovals?.load(maybeEl('reservationApprovalWorkspace'),approvalContext(loadData));
  if(tab==='menu'||tab==='stock')void window.HotelCatalogAdmin?.load();
  if(tab==='stock')void loadInventoryPurchasing('adminInventoryPurchasing','adminInventoryPurchasingContent');
  const titles={daily:'Your hotel, at a glance.',rates:'Rooms & pricing.',inventory:'Room status.',reservations:'Reservations.',enquiries:'Guest requests.',menu:'Food & menu.',stock:'Stock & supplies.',finance:'Payments & receipts.',staff:'Your team.'};
  el('dashboardHeading').textContent=titles[tab];
}
document.querySelectorAll('[data-tab]').forEach(button=>{
  const tab=button.dataset.tab;button.id='managementTab-'+tab;button.setAttribute('aria-controls',tab+'Tab');button.tabIndex=button.getAttribute('aria-selected')==='true'?0:-1;
  el(tab+'Tab').setAttribute('role','tabpanel');el(tab+'Tab').setAttribute('aria-labelledby',button.id);
  button.addEventListener('click',()=>openManagementTab(tab));
  button.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    event.preventDefault();const tabs=Array.from(document.querySelectorAll('[data-tab]')).filter(item=>!item.hidden);
    const index=tabs.indexOf(button),next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(['ArrowLeft','ArrowUp'].includes(event.key)?-1:1)+tabs.length)%tabs.length;
    openManagementTab(tabs[next].dataset.tab);tabs[next].focus();
  });
});
const workspaceMedia=window.matchMedia('(min-width: 1001px)');
const setTabOrientation=()=>document.querySelector('.admin-tabs')?.setAttribute('aria-orientation',workspaceMedia.matches?'vertical':'horizontal');
workspaceMedia.addEventListener('change',setTabOrientation);setTabOrientation();
document.querySelectorAll('[data-open-tab]').forEach(button=>button.addEventListener('click',()=>{
  openManagementTab(button.dataset.openTab);
  const form=el(button.dataset.openTab==='rates'?'newTypeForm':'newRoomForm');form.scrollIntoView({behavior:'smooth',block:'center'});form.querySelector('input')?.focus({preventScroll:true});
}));
document.querySelectorAll('[data-find-enquiry]').forEach(form=>form.addEventListener('submit',event=>{
  event.preventDefault();
  const referenceField=form.elements.namedItem('reference');
  const reference=referenceField.value.trim().toUpperCase();
  referenceField.value=reference;
  void loadEnquiries(form.dataset.findEnquiry,reference);
}));
const serviceResourceForm=maybeEl('serviceResourceForm'),serviceSlotForm=maybeEl('serviceSlotForm');
const updateServiceResourcePartyLimit=()=>{
  const department=serviceResourceForm?.elements?.namedItem('department')?.value,field=serviceResourceForm?.elements?.namedItem('partyLimit');
  if(!field)return;field.required=exclusiveServiceSlots.has(department);field.disabled=!field.required;
};
serviceResourceForm?.elements?.namedItem('department')?.addEventListener('change',updateServiceResourcePartyLimit);
updateServiceResourcePartyLimit();
serviceResourceForm?.addEventListener('submit',async event=>{
  event.preventDefault();if(!formValid(serviceResourceForm))return;
  const fields=new FormData(serviceResourceForm),department=String(fields.get('department')),name=String(fields.get('name')).trim();
  const partyLimit=exclusiveServiceSlots.has(department)?Number(fields.get('partyLimit')):null;
  const submit=serviceResourceForm.querySelector('button[type=submit]');submit.disabled=true;
  try{await operations('create_service_resource',{p_property:config.propertyId,p_department:department,p_name:name,p_party_limit:partyLimit});serviceResourceForm.reset();updateServiceResourcePartyLimit();await loadServiceCalendar();await loadEnquiries('enquiriesList');msg('serviceResourceStatus','Resource added. Add hotel-local availability slots before confirming a request.',true);}
  catch(error){msg('serviceResourceStatus',error.message||'Could not add the resource.');}
  finally{submit.disabled=false;}
});
serviceSlotForm?.addEventListener('submit',async event=>{
  event.preventDefault();if(!formValid(serviceSlotForm))return;
  const fields=new FormData(serviceSlotForm),resourceId=String(fields.get('resource')),resource=serviceCalendarState.resources.find(item=>item.id===resourceId);
  const start=String(fields.get('start')),end=String(fields.get('end')),date=String(fields.get('date'));
  if(!resource||end<=start){msg('serviceSlotStatus','Choose a resource and an end time after the start time.');return;}
  const submit=serviceSlotForm.querySelector('button[type=submit]');submit.disabled=true;
  try{await operations('create_service_slot',{p_property:config.propertyId,p_resource:resourceId,p_date:date,p_start:start,p_end:end,p_max_bookings:exclusiveServiceSlots.has(resource.department)?1:Number(fields.get('maxBookings'))});serviceSlotForm.reset();await loadServiceCalendar();await loadEnquiries('enquiriesList');msg('serviceSlotStatus','Availability added in hotel local time.',true);}
  catch(error){msg('serviceSlotStatus',error.message||'Could not add availability.');}
  finally{submit.disabled=false;}
});
maybeEl('refreshServiceCalendar')?.addEventListener('click',()=>void loadServiceCalendar());
document.querySelectorAll('[data-refresh-enquiries]').forEach(button=>button.addEventListener('click',async()=>{
  button.disabled=true;
  try{await loadEnquiries(button.dataset.refreshEnquiries);}finally{button.disabled=false;}
}));
el('newTypeForm').addEventListener('submit',async e=>{
  e.preventDefault();const form=e.currentTarget,fields=new FormData(form),price=validPrice(fields.get('price'));
  const name=String(fields.get('name')||'').trim(),capacity=Number(fields.get('capacity'));
  if(!price||name.length<2||!Number.isSafeInteger(capacity)||capacity<1||capacity>8){msg('actionStatus','Check category name, capacity and nightly rate.');return;}
  const button=form.querySelector('button[type=submit]');button.disabled=true;
  try{
    const result=await operations('create_room_type',{p_property:config.propertyId,p_name:name,p_capacity:capacity,p_rate_minor:price});
    const createdId=result.data;
    const image=form.elements.namedItem('image')?.files?.[0];
    let photoError='';
    if(image&&createdId){
      try{await window.HotelMedia.upload(image,'room-types',createdId);}
      catch(error){photoError=error.message||'Upload failed';}
    }
    announceRateUpdate();
    form.reset();await loadData();openManagementTab('inventory');
    const created=roomTypes.find(type=>type.id===createdId);if(created)el('newRoomType').value=created.id;
    el('newRoomForm').elements.namedItem('roomNumber').focus();
    msg('actionStatus',photoError?'Category saved, but the photo was not uploaded: '+photoError:'Category, price and optional photo saved. Add the physical room number to publish availability.',!photoError);
  }catch(err){msg('actionStatus',err.message);}finally{button.disabled=false;}
});
el('newRoomForm').addEventListener('submit',async e=>{
  e.preventDefault();const form=e.currentTarget,fields=new FormData(form),roomNumber=String(fields.get('roomNumber')||'').trim();
  if(!roomNumber||roomNumber.length>120)return;
  const button=form.querySelector('button[type=submit]');button.disabled=true;
  try{
    await operations('create_room',{p_property:config.propertyId,p_room_type:String(fields.get('roomType')),p_room_number:roomNumber});
    form.reset();await loadData();msg('actionStatus','Room '+roomNumber+' is ready. Guests can now find it for available dates.',true);
  }catch(err){msg('actionStatus',err.message);}finally{button.disabled=false;}
});
init();
