'use strict';
// All rates and reservations are database records. No sample state is written to checkout.
const maybeEl=id=>document.getElementById(id);
const el=id=>{
  const element=maybeEl(id);
  if(!element)throw Error('The HOTEL staff page is missing #'+id+'. Refresh the page and try again.');
  return element;
};
const money=n=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(n/100);
let config=null,session=null,identity=null,currentRole=null,roomTypes=[],rooms=[],reservations=[],guests=[],reservationDirectoryNotice='',reservationReadState='idle';
const pendingInventoryMovements=new Map(),reservationActionLocks=new Map(),roomCareLocks=new Map();
const SESSION_KEY='hotel-os-staff-session';
let staffSessionEpoch=0,staffRefreshInFlight=null,adminDataGeneration=0,staffDirectoryGeneration=0,staffInviteGeneration=0;
const staffScope=()=>({epoch:staffSessionEpoch,property:config?.propertyId,user:identity?.id,role:currentRole});
const sessionCurrent=scope=>!!session&&scope.epoch===staffSessionEpoch&&scope.property===config?.propertyId;
const staffCurrent=scope=>sessionCurrent(scope)&&scope.user===identity?.id&&scope.role===currentRole;
function requireSession(scope){if(!sessionCurrent(scope))throw Error('Your staff session changed. Sign in or refresh before continuing.');}

const msg=(id,text,ok=false)=>{const node=el(id);node.textContent=text||'';node.style.color=ok?'var(--staff-success,#266447)':'var(--staff-error,#923544)'};
function announceRateUpdate(){try{localStorage.setItem('hotel-room-rate-revision',String(Date.now()));}catch{/* Other guests load the current rate from the server. */}}
function validPrice(value){
  if(value===''||!/^\d+(?:\.\d{1,2})?$/.test(String(value)))return null;
  const n=Math.round(Number(value)*100);
  return Number.isSafeInteger(n)&&n>0?n:null;
}
async function jsonFetch(url,options={}){
  const r=await fetch(url,{cache:'no-store',...options});
  const data=await r.json().catch(()=>({}));
  if(!r.ok){const error=Error(data.error||data.msg||data.error_description||'Request failed. Please try again.');error.httpStatus=r.status;throw error;}
  return data;
}
function setSession(next,refresh=false){
  if(!refresh){window.HotelMediaSources?.clearAll();staffSessionEpoch++;staffRefreshInFlight=null;roomCareLocks.clear();}
  session=next;
  if(next)sessionStorage.setItem(SESSION_KEY,JSON.stringify(next));
  else {sessionStorage.removeItem(SESSION_KEY);sessionStorage.removeItem('hotel_os_finance_session_v1');}
}
async function refreshSession(){
  const scope=staffScope(),refreshToken=session?.refresh_token;
  if(!refreshToken)throw Error('Please sign in again.');
  if(staffRefreshInFlight?.epoch===scope.epoch)return staffRefreshInFlight.promise;
  const pending={epoch:scope.epoch};
  pending.promise=(async()=>{
    const next=await jsonFetch(config.supabaseUrl+'/auth/v1/token?grant_type=refresh_token',{
      method:'POST',headers:{apikey:config.anonKey,'Content-Type':'application/json'},signal:AbortSignal.timeout(12000),
      body:JSON.stringify({refresh_token:refreshToken})
    });
    requireSession(scope);
    if(!next.access_token||!next.refresh_token)throw Error('Please sign in again.');
    setSession({access_token:next.access_token,refresh_token:next.refresh_token,expiresAt:Date.now()+(next.expires_in||3600)*1000},true);
  })();
  staffRefreshInFlight=pending;
  try{await pending.promise;}finally{if(staffRefreshInFlight===pending)staffRefreshInFlight=null;}
}
async function withToken(){
  const scope=staffScope();
  if(!session?.access_token)throw Error('Please sign in.');
  if(Date.now()>session.expiresAt-60000)await refreshSession();
  requireSession(scope);
  return session.access_token;
}
async function operations(resourceOrAction,body,query={}){
  const scope=staffScope(),token=await withToken();
  requireSession(scope);
  const post=body!==undefined;
  const url=post?'/api/operations?action='+encodeURIComponent(resourceOrAction):
    '/api/operations?'+new URLSearchParams({resource:resourceOrAction,property_id:scope.property,limit:'100',...(['reservation_change_requests','hotel_guest_reviews'].includes(resourceOrAction)&&query.state?{state:query.state}:{}),...(resourceOrAction==='guest_enquiries'&&query.reference?{reference:query.reference}:{}),...(resourceOrAction==='stock_counts'&&query.state?{state:query.state}:{}),...(query.offset!==undefined?{offset:String(query.offset)}:{}),...(query.item?{item:query.item}:{}),...(resourceOrAction==='catalog_photos'?{catalog_kind:query.kind,entity_id:query.entity}:{}),...(['guest_requests','housekeeping_tasks'].includes(resourceOrAction)&&query.lane?{lane:query.lane}:{})});
  try{
    // Only bounded reads and versioned writes with explicit recovery may time out here.
    const recoverableWrite=['save_public_profile','save_public_profile_amenities','moderate_guest_review','assign_food_order','update_food_preparation','update_food_handoff','review_food_inventory'].includes(resourceOrAction);
    const result=await jsonFetch(url,{method:post?'POST':'GET',...(!post||recoverableWrite?{signal:AbortSignal.timeout(post?20000:15000)}:{}),headers:{
      Authorization:'Bearer '+token,...(post?{'Content-Type':'application/json'}:{})
    },...(post?{body:JSON.stringify(body)}:{})});
    requireSession(scope);
    if(!result||!Object.hasOwn(result,'data'))throw Error('The hotel did not return a verified operation result. Refresh before retrying.');
    return result;
  }catch(error){requireSession(scope);throw error;}
}
// Inventory reads are bounded, ordered and fail visibly instead of silently truncating at 100.
async function inventoryRecords(resource,query={}){
  const keys={stock_balances:['stock_item_id'],stock_items:['id'],suppliers:['id'],purchase_orders:['id'],purchase_order_lines:['purchase_order_id','stock_item_id'],purchase_order_receipts:['id'],purchase_order_receipt_lines:['receipt_id','stock_item_id'],stock_counts:['id'],stock_movements:['id']};
  if(!keys[resource])throw Error('Invalid inventory resource.');
  const scope=staffScope(),rows=[],seen=new Set();
  for(let offset=0;offset<=10000;offset+=100){
    const page=await operations(resource,undefined,{...query,offset});
    if(!staffCurrent(scope)||!Array.isArray(page.data)||page.data.length>100)throw Error('Inventory records unavailable. Refresh before continuing.');
    for(const row of page.data){
      const key=keys[resource].map(k=>row?.[k]).join(':');
      if(keys[resource].some(k=>typeof row?.[k]!=='string'||!row[k])||seen.has(key)||(row.property_id!==undefined&&row.property_id!==scope.property))throw Error('Inventory records changed or are inconsistent. Refresh before continuing.');
      seen.add(key);rows.push(row);
    }
    if(page.data.length<100)return {data:rows};
  }
  throw Error('Inventory read limit reached. Narrow the selection or contact support; records were not silently truncated.');
}
async function validateStaff(){
  const scope=staffScope(),token=await withToken();
  requireSession(scope);
  const verifiedIdentity=await jsonFetch(config.supabaseUrl+'/auth/v1/user',{
    headers:{apikey:config.anonKey,Authorization:'Bearer '+token}
  });
  requireSession(scope);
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
  requireSession(scope);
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
  requireSession(scope);
  const result=await operations('staff_memberships');
  requireSession(scope);
  const mine=result.data?.find(x=>x.user_id===verifiedIdentity.id&&x.property_id===scope.property&&x.active);
  if(!mine)throw Error('This account has not been granted HOTEL access. Contact the HOTEL owner.');
  identity=verifiedIdentity;currentRole=mine.role;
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
let countryRateNames;
function pricingCountries(){
  if(countryRateNames)return countryRateNames;
  const names=new Intl.DisplayNames(['en'],{type:'region',fallback:'none'});
  countryRateNames=[];
  for(let a=65;a<=90;a++)for(let b=65;b<=90;b++){
    const code=String.fromCharCode(a,b),name=names.of(code);
    if(name&&!['NG','ZZ','XA','XB','QO','EZ'].includes(code))countryRateNames.push({code,name});
  }
  return countryRateNames.sort((a,b)=>a.name.localeCompare(b.name));
}
function countryRateEditor(room){
  const scope=staffScope();
  const panel=node('details',undefined,'room-market-editor');
  const summary=node('summary','Dollar and country rates');
  const status=node('p','','helper');status.setAttribute('role','status');
  const form=node('form',undefined,'stack');form.hidden=true;
  const marketLabel=node('label','Country or region'),market=node('select');
  const currencyLabel=node('label','Currency'),currency=node('select');
  const {label:rateLabel,input:rate}=labelInput('Price per night','','number');
  rate.step='0.01';rate.required=true;
  const save=node('button','Save price','button');save.type='submit';
  const remove=node('button','Remove price','button outline');remove.type='button';
  const option=(code,name)=>{const item=node('option',name);item.value=code;return item;};
  market.append(option('INTL','International default (USD)'));
  currency.append(option('USD','US dollar (USD)'),option('NGN','Nigerian naira (NGN)'));
  marketLabel.append(market);currencyLabel.append(currency);
  form.append(marketLabel,currencyLabel,rateLabel,save,remove);panel.append(summary,form,status);

  let pricing=null,busy=false;
  const row=()=>pricing?.markets.find(item=>item.country===market.value);
  const amount=()=>market.value==='INTL'?pricing?.internationalRateMinor:row()?.rateMinor;
  function showRate(){
    const configured=market.value==='INTL'?'USD':row()?.currency;
    currency.disabled=busy||!!configured;
    currency.value=configured??'USD';
    const current=amount();
    rate.min=currency.value==='USD'?'2':'50';
    rate.value=Number.isSafeInteger(current)?(current/100).toFixed(2):'';
    rate.placeholder=market.value==='INTL'?'Set an independent USD rate':'Leave unset to use the default in this currency';
    remove.hidden=!Number.isSafeInteger(current);
    remove.textContent=market.value==='INTL'?'Remove USD default rate':'Use default rate for this country';
  }
  async function readRates(){
    const {data}=await operations('list_room_market_rates',{p_property:scope.property,p_room_type:room.id});
    if(!staffCurrent(scope))return;
    if(!data||!Array.isArray(data.markets))throw Error('Saved country prices are unavailable. Close and reopen to retry.');
    pricing=data;form.hidden=false;showRate();
  }
  panel.addEventListener('toggle',async()=>{
    if(!panel.open||busy||!staffCurrent(scope))return;
    if(market.options.length===1)market.append(...pricingCountries().map(item=>option(item.code,item.name)));
    busy=true;form.hidden=true;status.textContent='Loading room prices…';
    try{await readRates();status.textContent='';}
    catch(error){status.textContent=error.message;}
    finally{busy=false;if(pricing)showRate();}
  });
  market.addEventListener('change',showRate);
  currency.addEventListener('change',()=>{rate.min=currency.value==='USD'?'2':'50';});
  async function writeRate(price){
    if(busy||!pricing||!staffCurrent(scope))return;
    busy=true;market.disabled=true;currency.disabled=true;rate.disabled=true;save.disabled=true;remove.disabled=true;
    status.textContent='Saving room price…';
    let saved=false;
    try{
      await operations('set_room_market_rate',{p_property:scope.property,p_room_type:room.id,
        p_market:market.value,p_currency:currency.value,p_rate_minor:price});
      if(!staffCurrent(scope))return;
      saved=true;announceRateUpdate();
      await readRates();status.textContent='Room price saved.';
    }catch(error){status.textContent=saved?'Price saved. Reopen to refresh the displayed rates.':error.message;}
    finally{busy=false;market.disabled=false;rate.disabled=false;save.disabled=false;remove.disabled=false;if(saved)showRate();else currency.disabled=market.value==='INTL'||!!row();}
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const minor=validPrice(rate.value);
    if(minor===null){status.textContent='Enter a positive price with up to two decimal places.';return;}
    void writeRate(minor);
  });
  remove.addEventListener('click',()=>{void writeRate(0);});
  return panel;
}
function renderRates(){
  const root=el('ratesList');root.replaceChildren();
  if(reservationReadState==='unavailable'){
    root.append(node('p','Current room rates are unavailable. Refresh records to try again.','helper'));return;
  }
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
        msg('actionStatus',item.name+' now has a naira rate of '+money(minor)+' per night.',true);
      }catch(e){msg('actionStatus',e.message);}finally{save.disabled=false;}
    });
    controls.append(label,save);
    if(['owner','manager'].includes(currentRole))controls.append(countryRateEditor(item));
    const photoBox=node('div',undefined,'catalog-photo-editor');
    const photoLabel=node('label','Room photo'),picker=node('input');
    picker.type='file';picker.accept='image/jpeg,image/png,image/webp';picker.setAttribute('aria-label','Choose photo for '+item.name);
    photoLabel.append(picker);
    const upload=node('button','Update photo','button outline');upload.type='button';
    upload.addEventListener('click',async()=>{
      if(window.HotelMediaSources?.pending(picker)){msg('actionStatus','Finish the media import first.');return;}
      const selected=window.HotelMediaSources?.files(picker)[0]||picker.files?.[0];if(!selected){msg('actionStatus','Select a room image first.');return;}
      if(!window.confirm('Confirm this photo accurately shows the room and may be published.'))return;
      upload.disabled=true;msg('actionStatus','Uploading room photo…',true);
      try{await window.HotelMedia.upload(selected,'room-types',item.id);await loadData();msg('actionStatus','Room photo published.',true);}
      catch(error){msg('actionStatus',error.message||'Image upload failed.');}finally{upload.disabled=false;}
    });
    photoBox.append(photoLabel,upload);if(window.HotelGalleryAdmin)photoBox.append(window.HotelGalleryAdmin.editor('room-types',item));card.append(details,controls,photoBox);root.append(card);const mediaScope=staffScope();window.HotelMediaSources?.attach(picker,{available:()=>staffCurrent(mediaScope)&&!upload.disabled&&['owner','manager'].includes(mediaScope.role)});
  }
}
const expandedRoomGroups=new Map();
const ROOM_CONDITIONS=Object.freeze({ready:'Ready',dirty:'Needs cleaning',cleaning:'Cleaning',maintenance:'Maintenance'});
function renderInventory(){
  const root=el('physicalRooms'),search=(maybeEl('roomSearch')?.value||'').trim().toLowerCase();
  const statusFilter=maybeEl('roomConditionFilter')?.value||'all';
  root.replaceChildren();
  if(reservationReadState==='unavailable'){
    el('newRoomType').replaceChildren();
    root.append(node('p','Current room records are unavailable. Refresh records to try again.','helper'));return;
  }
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
        revealManagementForm(form);
        form.scrollIntoView({block:'center',behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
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
  inquiry:'Inquiry',payment_pending:'Awaiting payment',confirmed:'Confirmed',checked_in:'Checked in',checked_out:'Checked out',
  cancelled:'Cancelled',no_show:'No-show'
});
function approvalContext(refresh){
  const scope=staffScope(),{property,user:actor,role}=scope;
  return {property,actor,role,request:operations,refresh,isCurrent:()=>staffCurrent(scope)};
}
function appendReservationActions(controls,item,reload,statusId){
  const scope=staffScope();
  if(!['owner','manager','front_desk'].includes(scope.role))return;
  const transition=item.status==='confirmed'?['Check in','checked_in']:item.status==='checked_in'?['Check out','checked_out']:null;
  if(!transition)return;
  const [label,next]=transition,button=node('button',label,'button outline');
  const key=scope.epoch+':'+item.id;
  button.disabled=reservationActionLocks.has(key);
  button.type='button';button.setAttribute('aria-label',label+' reservation '+String(item.id));
  const status=node('p',button.disabled?'An earlier update needs confirmation. Refresh records.':'','form-message');status.setAttribute('role','status');
  button.addEventListener('click',async()=>{
    if(button.disabled||reservationActionLocks.has(key)||!button.isConnected||!staffCurrent(scope))return;
    if(!window.confirm('Confirm '+label.toLowerCase()+' for reservation '+String(item.id)+'?'))return;
    reservationActionLocks.set(key,'pending');button.disabled=true;status.textContent='Updating reservation…';
    try{
      await operations('change_reservation',{p_property:scope.property,p_reservation:item.id,p_status:next});
      if(!staffCurrent(scope))return;
      reservationActionLocks.set(key,'refresh_required');
      status.textContent='Update accepted. Loading the current reservation record…';
      await reload();
      if(staffCurrent(scope))msg(statusId,'Reservation update accepted. Review the latest records before any further action.',true);
      if(staffCurrent(scope)&&['owner','manager'].includes(scope.role))void window.HotelDailyRecords?.load(true);
    }catch(error){
      if(staffCurrent(scope)){reservationActionLocks.set(key,'refresh_required');if(button.isConnected)status.textContent=(error.message||'Could not confirm the update.')+' Refresh records before retrying.';}
    }
    // No blind re-submit after an uncertain outcome. A new server read re-enables valid transitions.
  });
  controls.append(button,status);
}
function clearSettledReservationLocks(rows,scope,refreshable){
  for(const record of rows){const key=scope.epoch+':'+record.id;if(refreshable.has(key)&&reservationActionLocks.get(key)==='refresh_required')reservationActionLocks.delete(key);}
}
// The operations API reads the actual guests table (full_name, not name).
const reservationGuestName=person=>typeof person?.full_name==='string'?person.full_name.trim():'';
function reservationLookupRows(result,scope,kind){
 const rows=result&&careRows({status:'fulfilled',value:result},scope,kind==='rooms'?'rooms':'record');
 if(!rows||rows.length>100)return null;
 if(kind==='guests'&&rows.some(row=>!reservationGuestName(row)))return null;
 if(kind==='room_types'&&rows.some(row=>typeof row.name!=='string'||!row.name.trim()))return null;
 if(kind==='reservations'&&rows.some(row=>!Object.hasOwn(RESERVATION_STATES,row.status)||!careUUID(row.guest_id)||!careUUID(row.room_type_id)||!careNullableUUID(row.room_id)||(['confirmed','checked_in'].includes(row.status)&&!row.room_id)||typeof row.check_in!=='string'||typeof row.check_out!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(row.check_in)||!/^\d{4}-\d{2}-\d{2}$/.test(row.check_out)||row.check_out<=row.check_in))return null;
 return rows;
}
function reservationReadNotice(lookups){
 const unavailable=[],limited=[];
 for(const [label,rows] of Object.entries(lookups)){if(rows===null)unavailable.push(label);else if(rows.length===100)limited.push(label);}
 return [unavailable.length?'Unavailable: '+unavailable.join(', ')+'. Refresh records; searches may be incomplete.':'',limited.length?'First 100 records only for '+limited.join(', ')+'. Searches may be incomplete.':''].filter(Boolean).join(' ');
}
function frontDeskReservationCard(item,roomNumbers,typeNames,people){
  const card=node('article',undefined,'admin-record reservation-record'),summary=node('div',undefined,'reservation-summary');
  const heading=node('div',undefined,'reservation-heading');
  heading.append(node('strong',typeNames.get(item.room_type_id)||'Reservation','name'),node('span',RESERVATION_STATES[item.status]||'Status unavailable','reservation-badge status-'+item.status));
  const room=roomNumbers.get(item.room_id),person=people.get(item.guest_id);
  summary.append(heading,node('p',item.check_in+' → '+item.check_out+' · '+(room?'Room '+room:'Room number unavailable'),'reservation-meta'),node('p','Reservation '+String(item.id),'helper'));
  summary.append(node('p',reservationGuestName(person)||'Guest name unavailable','reservation-contact'));
  card.append(summary);
  const controls=node('div',undefined,'reservation-controls');
  if(room)appendReservationActions(controls,item,loadStaffWorkspace,'staffWorkspaceStatus');
  else if(['confirmed','checked_in'].includes(item.status))controls.append(node('p','Physical room unavailable. Refresh records before check-in or check-out.','helper'));
  if(item.status==='confirmed'&&window.HotelReservationApprovals)controls.append(window.HotelReservationApprovals.requestForm(item,approvalContext(loadStaffWorkspace)));
  if(controls.childElementCount)card.append(controls);
  return card;
}
function renderReservations(){
  const root=el('reservationList'),stats=maybeEl('reservationStats');
  root.replaceChildren();
  const directoryStatus=maybeEl('reservationDirectoryStatus');if(directoryStatus){directoryStatus.textContent=reservationDirectoryNotice;directoryStatus.hidden=!reservationDirectoryNotice;}
  if(reservationReadState!=='ready'){
    stats?.replaceChildren();
    root.append(node('p',reservationReadState==='loading'?'Loading reservation records…':'Current reservation records are unavailable. Refresh before continuing.','helper'));
    return;
  }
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
    return !query||[r.id,r.status,r.check_in,r.check_out,types.get(r.room_type_id),reservationGuestName(person),person?.email,person?.phone,rooms.find(room=>room.id===r.room_id)?.room_number]
      .some(value=>String(value||'').toLowerCase().includes(query));
  });
  if(!rows.length){
    root.append(node('p',reservations.length?'No loaded reservations match these filters.':'No reservations were returned.','helper'));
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
    const room=rooms.find(record=>record.id===item.room_id);
    summary.append(node('p',item.check_in+' → '+item.check_out+' · '+(room?'Room '+room.room_number:'Room number unavailable')+' · Ref '+String(item.id).slice(0,8),'reservation-meta'));
    summary.append(node('p',person?[reservationGuestName(person),person.email,person.phone].filter(Boolean).join(' · ')||'Guest name unavailable':'Guest details unavailable','reservation-contact'));
    summary.append(node('strong',Number.isSafeInteger(item.total_minor)?money(item.total_minor):'Amount unavailable','reservation-price'));
    card.append(summary);
    const controls=node('div',undefined,'reservation-controls');
    if(room)appendReservationActions(controls,item,loadData,'actionStatus');
    else if(['confirmed','checked_in'].includes(item.status))controls.append(node('p','Physical room unavailable. Refresh records before check-in or check-out.','helper'));
    if(item.status==='confirmed'&&window.HotelReservationApprovals){
      controls.append(window.HotelReservationApprovals.requestForm(item,approvalContext(loadData)));
    }
    if(controls.childElementCount)card.append(controls);
    root.append(card);
  }
}
async function loadData(){
  const scope=staffScope(),generation=++adminDataGeneration,refreshable=new Set([...reservationActionLocks].filter(([,phase])=>phase==='refresh_required').map(([key])=>key));
  reservationReadState='loading';reservationDirectoryNotice='';renderReservations();
  el('metrics').replaceChildren(node('p','Loading current room and reservation records…','helper'));
  const charts=maybeEl('overviewCharts');if(charts)charts.hidden=true;
  let typeRows,roomRows,bookingRows,guestRows;
  try{
    const [r,b,res,guestRecords]=await Promise.all([operations('room_types'),operations('rooms'),operations('reservations'),operations('guests').catch(()=>null)]);
    if(!staffCurrent(scope)||generation!==adminDataGeneration)return;
    typeRows=reservationLookupRows(r,scope,'room_types');roomRows=reservationLookupRows(b,scope,'rooms');bookingRows=reservationLookupRows(res,scope,'reservations');guestRows=reservationLookupRows(guestRecords,scope,'guests');
    if(!typeRows||!roomRows||!bookingRows)throw Error('Reservation or room data is unavailable or inconsistent. Refresh before continuing.');
  }catch(error){
    if(!staffCurrent(scope)||generation!==adminDataGeneration)return;
    roomTypes=[];rooms=[];reservations=[];guests=[];
    reservationReadState='unavailable';reservationDirectoryNotice='Current reservation records could not be verified. Refresh records to recover.';renderReservations();
    renderRates();renderInventory();
    const guide=maybeEl('publishGuide');if(guide)guide.hidden=true;
    el('metrics').replaceChildren(node('p','Current room and reservation metrics are unavailable. Refresh records.','helper'));throw error;
  }
  roomTypes=typeRows.sort((a,b)=>a.name.localeCompare(b.name));
  rooms=roomRows.sort((a,b)=>a.room_number.localeCompare(b.room_number));
  reservations=bookingRows.sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||'')));
  guests=guestRows||[];reservationDirectoryNotice=reservationReadNotice({'room categories':typeRows,'physical rooms':roomRows,reservations:bookingRows,'guest details':guestRows});
  reservationReadState='ready';clearSettledReservationLocks(reservations,scope,refreshable);
  const summary=el('metrics');summary.replaceChildren(
    metric(roomTypes.length===100?'Loaded room categories':'Room categories',String(roomTypes.length)),
    metric(rooms.length===100?'Loaded physical rooms':'Physical rooms',String(rooms.length)),
    metric(rooms.length===100?'Ready among loaded rooms':'Ready for arrival',String(rooms.filter(r=>r.active&&r.condition==='ready').length)),
    metric(reservations.length===100?'Active among loaded reservations':'Active reservations',String(reservations.filter(r=>r.status==='confirmed'||r.status==='checked_in').length))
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
const ENQUIRY_TOPICS={private_feedback:'Private feedback',complaint_follow_up:'Complaint follow-up',facility_appointment:'Facility appointment',gym:'Gym & fitness',spa:'Spa & wellness',cosmetics:'Cosmetics & beauty',recreation:'Recreation',retail:'Hotel shop'};
const SERVICE_RESOURCES={events:'Event venue',facilities:'Facility',concierge:'Concierge',transport:'Vehicle'};
const exclusiveServiceSlots=new Set(['events','transport']);
const enquiryLoads=new WeakMap();
function enquiryItem(record,eventStaff=[],conciergeStaff=[],facilityStaff=[],serviceResources=[],serviceSlots=[],serviceBookings=[],reload=()=>{},availability={}){
  const scope=staffScope();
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
  if(department&&availability.calendar===false){const unavailable=node('p','Arrangement records are unavailable. Refresh requests before confirming, cancelling, or changing this enquiry.','form-message');unavailable.setAttribute('role','status');card.append(unavailable);return card;}
  if(record.kind==='event')card.append(node('p',arrangement?'A venue and time are confirmed in Hotel OS. Contact the guest through the hotel approved channel.':'This is an enquiry only. Check event dates, space and capacity before confirming arrangements.','helper'));
  if(record.kind==='service'&&record.topic==='facility_appointment')card.append(node('p',arrangement?'A facility time is confirmed in Hotel OS. Contact the guest through the hotel approved channel.':'This is an appointment request only. Check facility availability before confirming a time.','helper'));
  const resourceById=new Map(serviceResources.map(item=>[item.id,item]));
  const slotById=new Map(serviceSlots.map(item=>[item.id,item]));
  const authorized=department&&(['owner','manager'].includes(currentRole)||(record.assigned_to===identity?.id&&currentRole===departmentRole));
  let mutationPending=false;
  function beginMutation(){
    if(mutationPending||!staffCurrent(scope)||!card.isConnected)return null;
    mutationPending=true;card.setAttribute('aria-busy','true');
    const disabled=[...card.querySelectorAll('button,input,select,textarea')].filter(control=>!control.disabled);
    disabled.forEach(control=>control.disabled=true);return ()=>{mutationPending=false;card.removeAttribute('aria-busy');disabled.forEach(control=>control.disabled=false);};
  }
  if(arrangement){
    const resource=resourceById.get(arrangement.resource_id),slot=slotById.get(arrangement.slot_id);
    if(resource&&slot)card.append(node('p','Confirmed: '+resource.name+' · '+slot.service_date+' · '+slot.starts_at.slice(0,5)+'–'+slot.ends_at.slice(0,5)+' (hotel local time).','helper'));
    card.append(node('p','Arrangement status: '+arrangement.status.replaceAll('_',' '),'helper'));
    if(authorized&&arrangement.status!=='completed'){
      const workflow=node('div',undefined,'enquiry-update');
      const noteLabel=node('label',arrangement.status==='exception'?'Follow-up note':'Internal exception note'),workflowNote=document.createElement('textarea');
      workflowNote.rows=2;workflowNote.maxLength=1000;workflowNote.addEventListener('input',()=>workflowNote.setCustomValidity(''));workflowNote.setAttribute('aria-label','Internal arrangement note for '+record.reference);
      noteLabel.append(workflowNote);workflow.append(noteLabel);
      const choices=arrangement.status==='confirmed'?[['in_progress','Start arrangement'],['exception','Report exception']]:
        arrangement.status==='in_progress'?[['completed','Complete arrangement'],['exception','Report exception']]:
        [['in_progress','Resume arrangement']];
      for(const [next,label] of choices){
        const action=node('button',label,next==='exception'?'button outline':'button');action.type='button';
        action.addEventListener('click',async()=>{
          const text=workflowNote.value.trim();
          if(next==='exception'&&text.length<5){workflowNote.setCustomValidity('Describe the issue in at least five characters.');workflowNote.reportValidity();return;}
          workflowNote.setCustomValidity('');const finish=beginMutation();if(!finish)return;
          try{await operations('transition_service_booking',{p_property:scope.property,p_booking:arrangement.id,p_status:next,p_note:text,p_version:arrangement.version});if(staffCurrent(scope))await reload();}
          catch(error){if(staffCurrent(scope)&&card.isConnected)message.textContent=(error.message||'Could not update the arrangement.')+' Refresh the request before trying again.';}
          finally{finish();}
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
      event.preventDefault();const selected=slotSelect.selectedOptions[0];if(!selected?.value||confirm.disabled)return;
      const finish=beginMutation();if(!finish)return;availabilityMessage.textContent='Checking current availability…';
      const storageKey='hotel-os.service-booking-request.v1:'+config.propertyId+':'+record.id;
      let requestKey='';
      try{requestKey=sessionStorage.getItem(storageKey)||'';}catch{}
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestKey)){
        requestKey=window.crypto.randomUUID();try{sessionStorage.setItem(storageKey,requestKey);}catch{}
      }
      try{await operations('confirm_service_booking',{p_property:scope.property,p_enquiry:record.id,p_resource:selected.dataset.resource,p_slot:selected.value,p_request_key:requestKey,p_version:record.version});if(staffCurrent(scope)){try{sessionStorage.removeItem(storageKey);}catch{}await reload();}}
      catch(error){if(staffCurrent(scope)&&card.isConnected)availabilityMessage.textContent=(error.message||'Could not confirm this arrangement.')+' Refresh availability before trying again.';}
      finally{finish();}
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
    const finish=beginMutation();if(!finish)return;message.textContent='Saving…';
    try{
      await operations('update_enquiry',{p_property:scope.property,p_enquiry:record.id,
        p_status:nextStatus,p_note:nextNote,p_version:record.version});
      if(!staffCurrent(scope))return;
      record.status=nextStatus;record.staff_note=nextNote;record.version+=1;
      badge.textContent=ENQUIRY_STATUS[nextStatus];note.value=nextNote;
      message.textContent='Saved. Contact the guest through the hotel approved channel if an arrangement needs confirmation.';
    }catch(error){message.textContent=(error.message||'Could not confirm the update.')+' Use Refresh requests to read the latest record.';}
    finally{finish();}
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
    const dispatchStatus=node('p',availability.staff===false?'Staff directory unavailable. Refresh before assigning this request.':staff.length?'':'No active '+team+' staff are available.','form-message');dispatchStatus.setAttribute('role','status');dispatchStatus.setAttribute('aria-live','polite');
    dispatch.addEventListener('submit',async event=>{
      event.preventDefault();const next=assignee.value;if(!next||next===record.assigned_to||dispatchButton.disabled||!staff.some(person=>person.user_id===next))return;
      const finish=beginMutation();if(!finish)return;dispatchStatus.textContent='Saving assignment…';
      try{
        const action=eventRouting?'assign_event_enquiry':conciergeRouting?'assign_service_enquiry':'assign_facility_enquiry';
        await operations(action,{p_property:scope.property,p_enquiry:record.id,p_assignee:next,p_version:record.version});
        if(!staffCurrent(scope))return;
        record.assigned_to=next;record.version+=1;dispatchStatus.textContent=eventRouting?'Assigned. Event availability is not confirmed; contact the guest after checking hotel capacity.':conciergeRouting?'Assigned. Transport or concierge fulfillment is not confirmed; contact the guest after checking availability.':'Assigned. Facility availability is not confirmed; contact the guest after checking the schedule.';
      }catch(error){dispatchStatus.textContent=(error.message||'Could not assign this enquiry.')+' Refresh the inbox before trying again.';}
      finally{finish();}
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
  const scope=staffScope(),role=currentRole;
  const stillCurrent=()=>staffCurrent(scope)&&enquiryLoads.get(root)===load;
  if(reference&&!/^HREQ-[A-F0-9]{16}$/.test(reference)){
    msg(statusId,'Enter a request reference in the format HREQ-0000000000000001.');
    return;
  }
  root.replaceChildren();
  msg(statusId,reference?'Finding request…':'Loading guest requests…',true);
  try{
    const [response,staffResponse]=await Promise.all([
      operations('guest_enquiries',undefined,{reference}),
      ['owner','manager'].includes(currentRole)?operations('staff_memberships').catch(()=>null):Promise.resolve({data:[]})
    ]);
    if(!stillCurrent())return;
    if(!Array.isArray(response.data))throw Error('Guest requests could not be verified. Refresh to try again.');
    const records=response.data;
    const staffRows=Array.isArray(staffResponse?.data)?staffResponse.data:[];
    const eventStaff=staffRows.filter(person=>person.active&&person.role==='events');
    const conciergeStaff=staffRows.filter(person=>person.active&&person.role==='concierge');
    const facilityStaff=staffRows.filter(person=>person.active&&person.role==='facilities');
    if(['owner','manager'].includes(currentRole))void loadServiceCalendar();
    const hasDepartmentRecords=records.some(record=>record.kind==='event'||(record.kind==='service'&&['facility_appointment','concierge','transport'].includes(record.topic)));
    const results=hasDepartmentRecords?await Promise.all(['hotel_service_resources','hotel_service_availability_slots','hotel_service_bookings'].map(resource=>operations(resource).catch(()=>null))):[{data:[]},{data:[]},{data:[]}];
    if(!stillCurrent())return;
    const calendarAvailable=results.every(result=>Array.isArray(result?.data));
    const [serviceResources,serviceSlots,serviceBookings]=results.map(result=>Array.isArray(result?.data)?result.data:[]);
    const staffAvailable=Array.isArray(staffResponse?.data);
    records.forEach(record=>root.append(enquiryItem(record,eventStaff,conciergeStaff,facilityStaff,serviceResources,serviceSlots,serviceBookings,()=>loadEnquiries(rootId,reference),{calendar:calendarAvailable,staff:staffAvailable})));
    if(!calendarAvailable||!staffAvailable){msg(statusId,'Requests loaded, but '+[!calendarAvailable?'arrangement records':null,!staffAvailable?'staff directory':null].filter(Boolean).join(' and ')+' unavailable. Refresh to restore the affected actions.');return;}
    if(reference){
      msg(statusId,records.length?'Request found.':'No matching request available for your role.',true);
      return;
    }
    if(!records.length)root.append(node('p','No requests for your team yet.','helper'));
    msg(statusId,records.length?records.length+' recent requests. '+records.filter(record=>record.status==='open').length+' new.'+(records.length>=100?' Showing latest 100; use reference lookup for other requests.':''):'No requests returned for your team.',true);
  }catch(error){if(stillCurrent())msg(statusId,error.message||'Requests are temporarily unavailable.');}
}
const serviceCalendarState={resources:[],slots:[],ready:false,generation:0};
function renderServiceCalendar(){
  const list=maybeEl('serviceCalendarList'),status=maybeEl('serviceCalendarReadStatus');
  if(!list||!status||!serviceCalendarState.ready||!['owner','manager'].includes(currentRole))return;
  const scope=staffScope(),generation=serviceCalendarState.generation;
  const department=maybeEl('serviceCalendarDepartment')?.value||'all',day=maybeEl('serviceCalendarDate')?.value||'';
  const showInactive=!!maybeEl('serviceCalendarInactive')?.checked;
  list.replaceChildren();
  const resources=serviceCalendarState.resources.filter(item=>(department==='all'||item.department===department)&&(showInactive||item.active)).sort((a,b)=>String(a.name).localeCompare(String(b.name)));
  let shown=0;
  for(const resource of resources){
    const matching=serviceCalendarState.slots.filter(slot=>slot.resource_id===resource.id&&(!day||slot.service_date===day)&&(showInactive||slot.active)).sort((a,b)=>(a.service_date+' '+a.starts_at).localeCompare(b.service_date+' '+b.starts_at));
    if(day&&!matching.length)continue;
    const card=node('article',undefined,'admin-record service-calendar-record');
    const heading=node('div',undefined,'service-resource-heading');heading.append(node('h3',resource.name),node('span',SERVICE_RESOURCES[resource.department]||'Service resource','eyebrow'));
    card.append(heading,node('p',(resource.party_limit?'Maximum party size: '+resource.party_limit:'Appointments')+(resource.active?'':' · inactive'),'helper'));
    if(!matching.length)card.append(node('p','No matching availability slots returned.','helper'));
    for(const slot of matching){
      shown++;
      const row=node('div',undefined,'service-calendar-slot'),info=node('div');
      info.append(node('strong',slot.service_date+' · '+slot.starts_at.slice(0,5)+'–'+slot.ends_at.slice(0,5)),node('span',slot.reserved_bookings+'/'+slot.max_bookings+' booked · '+(!slot.active?'Inactive':Number(slot.reserved_bookings)>=Number(slot.max_bookings)?'Full':'Available'),'helper'));
      row.append(info);
      if(slot.active&&Number(slot.reserved_bookings)===0){
        const disable=node('button','Remove availability','button outline');disable.type='button';disable.setAttribute('aria-label','Remove availability for '+resource.name+' on '+slot.service_date+' at '+slot.starts_at.slice(0,5));
        disable.addEventListener('click',async()=>{
          if(disable.disabled||!disable.isConnected||!staffCurrent(scope)||serviceCalendarState.generation!==generation)return;
          if(!window.confirm('Remove this unbooked availability for '+resource.name+'?'))return;
          disable.disabled=true;
          try{await operations('deactivate_service_slot',{p_property:scope.property,p_slot:slot.id,p_active:false,p_version:slot.version});if(staffCurrent(scope)){await loadServiceCalendar();await loadEnquiries('enquiriesList');}}
          catch(error){if(staffCurrent(scope))msg('serviceSlotStatus',(error.message||'Could not remove availability.')+' Refresh the calendar and try again.');}
        });
        row.append(disable);
      }
      card.append(row);
    }
    list.append(card);
  }
  if(!list.childElementCount)list.append(node('p',serviceCalendarState.resources.length?'No resources or slots match these filters.':'No service resources configured yet.','helper'));
  status.textContent=shown+' matching slots · hotel local time. '+((serviceCalendarState.resources.length>=100||serviceCalendarState.slots.length>=100)?'Latest loaded records only; this is not the complete calendar.':'Based on returned records.');
}
async function loadServiceCalendar(){
  const section=maybeEl('serviceCalendarAdmin');if(!section)return;
  const manager=['owner','manager'].includes(currentRole);section.hidden=!manager;if(!manager)return;
  const list=maybeEl('serviceCalendarList'),resourceSelect=maybeEl('serviceSlotResource'),status=maybeEl('serviceCalendarReadStatus');
  if(!list||!resourceSelect||!status)return;
  const scope=staffScope(),generation=++serviceCalendarState.generation;
  const current=()=>staffCurrent(scope)&&serviceCalendarState.generation===generation;
  const previous=resourceSelect.value;
  const submit=maybeEl('serviceSlotForm')?.querySelector('button[type=submit]');
  serviceCalendarState.ready=false;list.replaceChildren();status.textContent='Reading availability…';list.setAttribute('aria-busy','true');
  if(submit)submit.disabled=true;
  try{
    const [resourceResult,slotResult]=await Promise.all([operations('hotel_service_resources'),operations('hotel_service_availability_slots')]);
    if(!current())return;
    if(!Array.isArray(resourceResult.data)||!Array.isArray(slotResult.data))throw Error('Availability could not be verified.');
    serviceCalendarState.resources=resourceResult.data;serviceCalendarState.slots=slotResult.data;
    resourceSelect.replaceChildren();
    const placeholder=node('option','Choose resource');placeholder.value='';resourceSelect.append(placeholder);
    for(const resource of serviceCalendarState.resources.filter(item=>item.active)){
      const option=node('option',(SERVICE_RESOURCES[resource.department]||'Service resource')+' · '+resource.name);
      option.value=resource.id;option.dataset.department=resource.department;resourceSelect.append(option);
    }
    if([...resourceSelect.options].some(option=>option.value===previous))resourceSelect.value=previous;
    const capacity=maybeEl('serviceSlotCapacity');
    const setCapacity=()=>{const exclusive=exclusiveServiceSlots.has(resourceSelect.selectedOptions[0]?.dataset.department);if(capacity){capacity.disabled=exclusive;capacity.required=!exclusive;capacity.value=exclusive?'1':capacity.value||'1';}};
    resourceSelect.onchange=setCapacity;setCapacity();serviceCalendarState.ready=true;
    renderServiceCalendar();
    if(submit)submit.disabled=!serviceCalendarState.resources.some(resource=>resource.active);
  }catch(error){if(current()){
    serviceCalendarState.resources=[];serviceCalendarState.slots=[];resourceSelect.replaceChildren();
    const option=node('option','Availability unavailable');option.value='';resourceSelect.append(option);
    status.textContent=(error.message||'Department availability is temporarily unavailable.')+' Refresh availability to continue.';
  }}finally{if(current())list.removeAttribute('aria-busy');}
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
   status.textContent=(announcement?announcement+' ':'')+(data.length?'Showing '+data.length+' handoffs.':'No handoffs yet.');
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
// Room care uses the existing scoped operation/RPC contracts. Locks are local to a
// staff session; the database remains the authority for ownership and transitions.
const housekeepingDispatchLoads=new WeakMap();
const ROOM_CARE_CHECKS=Object.freeze({bathroom:'Bathroom cleaned',linen:'Linen changed',surfaces:'Surfaces clean',amenities:'Amenities restocked',safety:'Safety check'});
const careKey=(scope,kind,id)=>scope.epoch+':'+kind+':'+id;
const careRefreshable=()=>new Map([...roomCareLocks].filter(([,entry])=>entry.phase==='refresh_required'));
// Treat inconsistent resource projections as unavailable, not as an empty queue.
// Match the UUID and required state fields of the existing operations API/schema.
const careUUID=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const careNullableUUID=value=>value===null||careUUID(value);
const careVersion=value=>Number.isSafeInteger(value)&&value>0;
const careRows=(result,scope,kind='record')=>{
 if(result.status!=='fulfilled'||!Array.isArray(result.value?.data))return null;
 const rows=result.value.data,seen=new Set(),roomNumbers=new Set();
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||row.property_id!==scope.property)return null;
  const identity=kind==='staff'?row.user_id:row.id;
  if(!careUUID(identity)||seen.has(identity.toLowerCase()))return null;
  seen.add(identity.toLowerCase());
  if(kind==='staff'&&(typeof row.active!=='boolean'||typeof row.role!=='string'||!row.role))return null;
  if(kind==='rooms'){
   if(typeof row.room_number!=='string'||typeof row.active!=='boolean'||!['ready','dirty','cleaning','maintenance'].includes(row.condition)||roomNumbers.has(row.room_number))return null;
   roomNumbers.add(row.room_number);
  }
  if(kind==='turnover'&&(!careUUID(row.room_id)||!careNullableUUID(row.reservation_id)||!careNullableUUID(row.assignee_id)||!['pending','in_progress','completed','cancelled'].includes(row.status)||!['not_required','pending','passed','reclean','maintenance'].includes(row.inspection_status)||!careVersion(row.version)))return null;
  if(kind==='maintenance'&&(!careUUID(row.room_id)||!careUUID(row.task_id)||!careNullableUUID(row.assigned_to)||!['open','in_progress','resolved'].includes(row.status)||!careVersion(row.version)))return null;
 }
 return rows;
};
function reconcileCareLocks(scope,kind,rows,refreshable){
 if(!rows)return;
 for(const row of rows){const key=careKey(scope,kind,row.id);if(refreshable.get(key)===roomCareLocks.get(key)&&refreshable.has(key))roomCareLocks.delete(key);}
}
function roomCareCard(record,room,kind,stage,label,ctx){
 const card=node('article',undefined,'admin-record room-care-record');
 card.dataset.careKey=careKey(ctx.scope,kind,record.id);card.dataset.careStage=stage;
 card.dataset.careSearch=[room?.room_number,record.id,record.room_id,record.reservation_id,record.task_id,label].filter(Boolean).join(' ').toLowerCase();
 const heading=node('div',undefined,'room-care-heading'),title=node('h3',room?.room_number?'Room '+room.room_number:'Room number unavailable');title.tabIndex=-1;heading.append(title,node('span',label,'room-care-stage'));card.append(heading);
 const detail=node('p',room?'Recorded condition: '+(ROOM_CONDITIONS[room.condition]||'Unknown')+(room.active===false?' · Inactive room':''):'Room reference: '+String(record.room_id||'Unknown'),'helper');card.append(detail);
 if(room?.floor_label)card.append(node('p','Floor: '+room.floor_label,'helper'));
 card.append(node('p',(kind==='turnover'?'Task':'Issue')+' reference: '+String(record.id),'room-care-reference'));
 if(!room?.room_number)card.append(node('p','The physical room could not be identified from the loaded records. Refresh or ask management before changing this task.','helper'));
 return card;
}
function careMessage(card){const message=node('p','','form-message room-care-message');message.setAttribute('role','status');message.setAttribute('aria-live','polite');card.append(message);return message;}
function applyCareLock(card){
 const lock=roomCareLocks.get(card.dataset.careKey);if(!lock)return;
 card.setAttribute('aria-busy',String(lock.phase==='pending'));
 card.querySelectorAll('button,input,select,textarea').forEach(control=>control.disabled=true);
 const message=card.querySelector('.room-care-message');if(message)message.textContent=lock.phase==='pending'?'Saving the recorded task…':'Refresh records to confirm the last update before another action.';
}
function applyVisibleCareLocks(key){for(const card of document.querySelectorAll('[data-care-key]'))if(card.dataset.careKey===key)applyCareLock(card);}
const careRequests=Object.freeze({
 assign_turnover:body=>operations('assign_turnover',body),
 update_turnover:body=>operations('update_turnover',body),
 inspect_turnover:body=>operations('inspect_turnover',body),
 assign_maintenance_issue:body=>operations('assign_maintenance_issue',body),
 update_maintenance_issue:body=>operations('update_maintenance_issue',body)
});
function restoreCareFocus(key,ctx,hadFocus){
 if(!hadFocus||!staffCurrent(ctx.scope)||document.activeElement!==document.body)return;
 const replacement=[...document.querySelectorAll('[data-care-key]')].find(item=>item.dataset.careKey===key&&item.getClientRects().length);
 const target=replacement?.querySelector('h3')||maybeEl(ctx.statusId);
 if(target?.getClientRects().length){target.tabIndex=-1;target.focus();}
}
async function careMutation(card,ctx,action,body,expected,success){
 const key=card.dataset.careKey;
 if(!card.isConnected||!ctx.current()||roomCareLocks.has(key))return;
 const hadFocus=card.contains(document.activeElement),lock={phase:'pending'};roomCareLocks.set(key,lock);applyVisibleCareLocks(key);
 try{
  const result=await careRequests[action]({p_property:ctx.scope.property,...body});
  if(!staffCurrent(ctx.scope))return;
  if(!expected(result.data))throw Error('The server did not return the expected operation result.');
  lock.phase='refresh_required';applyVisibleCareLocks(key);
  await ctx.reload(success);restoreCareFocus(key,ctx,hadFocus);
 }catch(error){
  if(!staffCurrent(ctx.scope))return;
  lock.phase='refresh_required';applyVisibleCareLocks(key);
  const message=(error.message||'The update could not be confirmed.')+' Refresh records to check the current state before retrying.';
  msg(ctx.statusId,message);for(const item of document.querySelectorAll('[data-care-key]'))if(item.dataset.careKey===key){const status=item.querySelector('.room-care-message');if(status)status.textContent=message;}
  restoreCareFocus(key,ctx,hadFocus);
 }
}
function careStaffLabel(member,kind){return (kind==='turnover'?'Housekeeping':'Facilities')+' staff · '+(member.displayEmail||String(member.user_id).slice(-6));}
function careAssigneeForm(card,record,staff,kind,ctx){
 const isTurnover=kind==='turnover',staffLabel=isTurnover?'housekeeping':'facilities',currentId=isTurnover?record.assignee_id:record.assigned_to;
 const form=node('form',undefined,'room-care-form'),label=node('label','Assign to '+staffLabel),select=node('select');
 select.setAttribute('aria-label','Assign '+(card.querySelector('h3')?.textContent||'room')+' to '+staffLabel);
 const unassigned=node('option','Unassigned');unassigned.value='';select.append(unassigned);
 if(currentId&&!staff.some(member=>member.user_id===currentId)){const option=node('option','Unavailable staff · '+String(currentId).slice(-6));option.value=currentId;select.append(option);}
 for(const member of staff){const option=node('option',careStaffLabel(member,kind));option.value=member.user_id;option.title=member.user_id;select.append(option);}
 select.value=currentId||'';label.append(select);const save=node('button','Save assignment','button outline');save.type='submit';form.append(label,save);card.append(form);
 if(!staff.length)form.append(node('p','No active '+staffLabel+' staff are available. An existing assignment may still be removed.','helper'));
 const allowed=()=>select.value!==(currentId||'')&&(!select.value||staff.some(member=>member.user_id===select.value));
 save.disabled=!allowed();select.addEventListener('change',()=>{save.disabled=!allowed()||roomCareLocks.has(card.dataset.careKey);});
 form.addEventListener('submit',event=>{
  event.preventDefault();if(save.disabled||!allowed())return;
  const body=isTurnover?{p_task:record.id,p_assignee:select.value||null,p_version:record.version}:{p_issue:record.id,p_assignee:select.value||null,p_version:record.version};
  void careMutation(card,ctx,isTurnover?'assign_turnover':'assign_maintenance_issue',body,value=>value===record.id,'Assignment saved. Room condition is unchanged.');
 });
}
function maintenanceIssueCard(issue,room,facilitiesStaff,ctx){
 const stage={open:'repair_open',in_progress:'repair_progress',resolved:'repair_resolved'}[issue.status]||'unknown';
 const label={open:'Awaiting facilities',in_progress:'Repair in progress',resolved:'Repair logged'}[issue.status]||'Status unavailable';
 const card=roomCareCard(issue,room,'maintenance',stage,label,ctx);
 const assigned=facilitiesStaff?.find(member=>member.user_id===issue.assigned_to);
 card.append(node('p',issue.details||'No issue details returned.','enquiry-detail'),node('p',issue.assigned_to===ctx.scope.user?'Assigned to you':issue.assigned_to?'Assigned to facilities staff · '+(assigned?.displayEmail||String(issue.assigned_to).slice(-6)):'Unassigned','helper'));
 if(issue.checklist&&typeof issue.checklist==='object'){
  const failed=Object.keys(ROOM_CARE_CHECKS).filter(key=>issue.checklist[key]===false).map(key=>ROOM_CARE_CHECKS[key]);
  if(failed.length)card.append(node('p','Inspection items requiring attention: '+failed.join(', '),'helper'));
 }
 if(issue.resolution_note)card.append(node('p','Latest work note: '+issue.resolution_note,'helper'));
 if(issue.status==='resolved')card.append(node('p','Repair recorded. Room readiness is determined separately by cleaning and inspection.','helper'));
 else if(['open','in_progress'].includes(issue.status)&&room?.room_number){
  const manager=['owner','manager'].includes(ctx.scope.role),versionOk=Number.isInteger(issue.version)&&issue.version>0;
  if(!versionOk)card.append(node('p','Issue version unavailable. Refresh before acting.','helper'));
  else{
   if(manager&&facilitiesStaff!==null)careAssigneeForm(card,issue,facilitiesStaff,'maintenance',ctx);
   else if(manager)card.append(node('p','Staff assignments are temporarily unavailable. Refresh to assign.','helper'));
   if(manager||ctx.scope.role==='facilities'&&issue.assigned_to===ctx.scope.user){
    const form=node('form',undefined,'room-care-form'),noteLabel=node('label','Work note'),note=node('textarea');note.maxLength=1000;note.rows=2;
    const next=issue.status==='open'?'in_progress':'resolved';note.required=next==='resolved';note.minLength=next==='resolved'?10:0;note.placeholder=next==='resolved'?'Describe the completed repair (10–1000 characters)':'Optional work-start note';
    noteLabel.append(note);const button=node('button',next==='in_progress'?'Start repair':'Mark repair complete','button outline');button.type='submit';form.append(noteLabel,button);card.append(form);
    form.addEventListener('submit',event=>{
     event.preventDefault();if(button.disabled||!formValid(form))return;
     const text=note.value.trim();if(next==='resolved'&&text.length<10){card.querySelector('.room-care-message').textContent='Describe the repair in at least 10 characters.';return;}
     if(next==='resolved'&&!window.confirm('Record completed repair for room '+room.room_number+'? It must return to housekeeping and inspection before becoming ready.'))return;
     void careMutation(card,ctx,'update_maintenance_issue',{p_issue:issue.id,p_status:next,p_note:text,p_version:issue.version},value=>value===issue.id,next==='resolved'?'Repair logged. The room returned to housekeeping and is still unavailable.':'Repair marked in progress.');
    });
   }
  }
 }
 careMessage(card);applyCareLock(card);return card;
}
function inspectionCard(task,room,ctx){
 const card=roomCareCard(task,room,'turnover','inspection','Awaiting inspection',ctx);
 card.append(node('p','Cleaning is complete. The room remains unavailable until the checklist passes.','helper'));
 if(!room?.room_number||!Number.isInteger(task.version)||task.version<1||task.status!=='completed'||task.inspection_status!=='pending'){card.append(node('p','This inspection cannot be submitted until the current room and task version are available.','helper'));careMessage(card);applyCareLock(card);return card;}
 const form=node('form',undefined,'room-care-inspection'),group=node('fieldset',undefined,'room-care-checklist');group.append(node('legend','Review all five items'));
 const inputs={};for(const [key,labelText] of Object.entries(ROOM_CARE_CHECKS)){
  const select=node('select');select.required=true;select.setAttribute('aria-label',labelText);inputs[key]=select;
  for(const [value,text] of [['','Not reviewed'],['pass','Pass'],['fail','Needs attention']]){const option=node('option',text);option.value=value;select.append(option);}const label=node('label',labelText);label.append(select);group.append(label);
 }
 const outcome=node('select');outcome.required=true;outcome.setAttribute('aria-label','Room inspection decision');for(const [v,text] of [['','Choose a decision'],['passed','Approve room ready'],['reclean','Send for re-clean'],['maintenance','Escalate maintenance']]){const option=node('option',text);option.value=v;outcome.append(option);}const outcomeLabel=node('label','Decision');outcomeLabel.append(outcome);
 const notes=node('textarea');notes.maxLength=1000;notes.rows=2;notes.placeholder='Required for re-clean or maintenance (10–1000 characters)';const noteLabel=node('label','Inspection note');noteLabel.append(notes);
 const button=node('button','Record inspection','button');button.type='submit';form.append(group,outcomeLabel,noteLabel,button);card.append(form);const message=careMessage(card);
 outcome.addEventListener('change',()=>{notes.required=Boolean(outcome.value&&outcome.value!=='passed');notes.minLength=notes.required?10:0;});
 form.addEventListener('submit',event=>{
  event.preventDefault();if(button.disabled||!formValid(form))return;
  const checklist=Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value==='pass']));const failures=Object.values(checklist).some(value=>!value),note=notes.value.trim();
  if((outcome.value==='passed'&&failures)||(outcome.value!=='passed'&&!failures)){message.textContent='Match the decision to the checklist: pass all items, or mark at least one issue for re-clean or maintenance.';return;}
  if(outcome.value!=='passed'&&note.length<10){message.textContent='Enter an inspection note of at least 10 characters.';return;}
  if(!window.confirm('Record inspection for room '+room.room_number+'? '+outcome.selectedOptions[0].textContent+'.'))return;
  void careMutation(card,ctx,'inspect_turnover',{p_task:task.id,p_outcome:outcome.value,p_checklist:checklist,p_notes:note,p_version:task.version},value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value),outcome.value==='passed'?'Inspection passed. Room is ready.':outcome.value==='maintenance'?'Maintenance escalated. Room remains out of service.':'Re-clean requested. Room remains unavailable.');
 });applyCareLock(card);return card;
}
function housekeepingItem(task,room,ctx,staff=null){
 const manager=['owner','manager'].includes(ctx.scope.role),legacy=!task.reservation_id;
 const stage=legacy?'other':task.status==='completed'&&task.inspection_status==='pending'?'inspection':task.status==='pending'?'pending':task.status==='in_progress'?'cleaning':'other';
 const label={pending:'Cleaning needed',cleaning:task.inspection_status==='reclean'?'Re-clean required':'Cleaning in progress',inspection:'Awaiting manager inspection',other:'Recorded task'}[stage];
 const card=roomCareCard(task,room,'turnover',stage,label,ctx);
 const assigned=staff?.find(member=>member.user_id===task.assignee_id);
 card.append(node('p',task.assignee_id?(task.assignee_id===ctx.scope.user?'Assigned to you':assigned?'Assigned to '+careStaffLabel(assigned,'turnover'):'Housekeeping staff · '+String(task.assignee_id).slice(-6)):'Unassigned','helper'));
 if(legacy){card.append(node('p','Recorded task status: '+String(task.status||'Unavailable'),'helper'));card.append(node('p','This is not a checkout turnover task. Use the guest request workspace for actionable service requests.','helper'));}
 else if(stage==='inspection'){card.append(node('p','Cleaning submitted. A manager must inspect the room before it can return to service.','helper'));}
 else if(['pending','cleaning'].includes(stage)&&room?.room_number){
  if(manager&&stage==='pending'){
   if(staff!==null)careAssigneeForm(card,task,staff,'turnover',ctx);
   else card.append(node('p','Staff assignments are temporarily unavailable. Refresh to assign.','helper'));
  }
  if(ctx.scope.role==='housekeeping'){
   if(task.assignee_id&&task.assignee_id!==ctx.scope.user)card.append(node('p','Assigned to another staff member.','helper'));
   else{
    const next=stage==='pending'?'in_progress':'completed',button=node('button',next==='in_progress'?'Start cleaning':'Submit cleaning for inspection','button outline');button.type='button';card.append(button);
    if(next==='completed')card.append(node('p','Submitting cleaning does not mark the room ready.','helper'));
    button.addEventListener('click',()=>{if(button.disabled)return;void careMutation(card,ctx,'update_turnover',{p_task:task.id,p_status:next},value=>value===next,next==='completed'?'Cleaning submitted for inspection. The room is not ready.':'Cleaning started.');});
   }
  }
 }
 careMessage(card);applyCareLock(card);return card;
}
function careQueue(root,records,cardFor,empty){
 root.replaceChildren();if(records===null){root.append(node('p','Records unavailable. Refresh to check this queue.','helper'));return;}
 for(const record of records)root.append(cardFor(record));
 const message=node('p',records.length?'No records match these filters.':empty,'helper room-care-empty');message.hidden=records.length>0;root.append(message);
}
function filterCareQueues(roots,search,stage='all'){
 const query=search.trim().toLowerCase();
 for(const root of roots){if(!root)continue;const cards=[...root.querySelectorAll('[data-care-key]')];let count=0;
  for(const card of cards){card.hidden=!!(query&&!card.dataset.careSearch.includes(query)||stage!=='all'&&card.dataset.careStage!==stage);if(!card.hidden)count++;}
  const empty=root.querySelector('.room-care-empty');if(empty)empty.hidden=count>0;
 }
}
function careCount(root,counts){root?.replaceChildren(...counts.map(([label,count])=>metric(label,count===null?'Unavailable':String(count))));}
async function loadHousekeepingDispatch(notice=''){
 const section=maybeEl('housekeepingDispatch'),root=maybeEl('housekeepingDispatchList'),status=maybeEl('housekeepingDispatchStatus'),inspectionRoot=maybeEl('housekeepingInspectionList'),maintenanceRoot=maybeEl('roomMaintenanceQueue');
 if(!section||!root||!status||!inspectionRoot||!maintenanceRoot)return;
 section.hidden=!['owner','manager'].includes(currentRole);
 const roots=[root,inspectionRoot,maintenanceRoot];roots.forEach(item=>{item.replaceChildren();item.setAttribute('aria-busy','true');});maybeEl('roomCareCounts')?.replaceChildren();
 if(section.hidden)return;
 const scope=staffScope(),marker={},refreshable=careRefreshable();housekeepingDispatchLoads.set(root,marker);
 const current=()=>staffCurrent(scope)&&housekeepingDispatchLoads.get(root)===marker;
 const ctx={scope,current,reload:loadHousekeepingDispatch,statusId:'housekeepingDispatchStatus'};
 status.textContent='Loading room care records…';
 const reads=await Promise.allSettled([operations('housekeeping_tasks',undefined,{lane:'turnover'}),operations('housekeeping_tasks',undefined,{lane:'inspection'}),operations('staff_memberships'),operations('rooms'),operations('room_maintenance_issues'),scope.role==='owner'?operations('list_staff_access',{p_property:scope.property}):Promise.resolve({data:[]})]);
 if(!current())return;
 const [taskData,inspectionData,staffData,roomData,maintenanceData]=reads.slice(0,5).map((result,index)=>careRows(result,scope,['turnover','turnover','staff','rooms','maintenance'][index]));
 // Only owners have the existing directory RPC; managers must not get owner-only email data.
 const directory=scope.role==='owner'&&reads[5].status==='fulfilled'&&Array.isArray(reads[5].value?.data)?reads[5].value.data:[];
 const labels=new Map(directory.filter(row=>row&&row.active&&typeof row.email==='string').map(row=>[row.user_id,row]));
 const withLabel=member=>({...member,displayEmail:labels.get(member.user_id)?.role===member.role?labels.get(member.user_id).email:''});
 const staff=staffData?.filter(row=>row.active&&row.role==='housekeeping').map(withLabel)??null,facilitiesStaff=staffData?.filter(row=>row.active&&row.role==='facilities').map(withLabel)??null;
 const roomMap=new Map((roomData||[]).map(row=>[row.id,row]));
 const tasks=taskData?.filter(row=>row.reservation_id&&['pending','in_progress'].includes(row.status))??null;
 const inspections=inspectionData?.filter(row=>row.reservation_id&&row.status==='completed'&&row.inspection_status==='pending')??null;
 const issues=maintenanceData?.filter(row=>['open','in_progress'].includes(row.status))??null;
 reconcileCareLocks(scope,'turnover',taskData,refreshable);reconcileCareLocks(scope,'turnover',inspectionData,refreshable);reconcileCareLocks(scope,'maintenance',maintenanceData,refreshable);
 careQueue(root,tasks,task=>housekeepingItem(task,roomMap.get(task.room_id),ctx,staff),'No cleaning tasks.');
 careQueue(inspectionRoot,inspections,task=>inspectionCard(task,roomMap.get(task.room_id),ctx),'Nothing awaiting inspection.');
 careQueue(maintenanceRoot,issues,issue=>maintenanceIssueCard(issue,roomMap.get(issue.room_id),facilitiesStaff,ctx),'No open repairs.');
 roots.forEach(item=>item.setAttribute('aria-busy','false'));
 careCount(maybeEl('roomCareCounts'),[['Cleaning queue',tasks?.length??null],['Awaiting inspection',inspections?.length??null],['Open repairs',issues?.length??null]]);
 const filter=maybeEl('roomCareSearch');if(filter){filter.oninput=()=>filterCareQueues(roots,filter.value);filter.oninput();}
 const unavailable=[!taskData?'cleaning':null,!inspectionData?'inspection':null,!staffData?'staff':null,!roomData?'room numbers':null,!maintenanceData?'maintenance':null].filter(Boolean);
 msg('housekeepingDispatchStatus',(typeof notice==='string'&&notice?notice+' ':'')+(unavailable.length?'Unavailable: '+unavailable.join(', ')+'. Refresh records; available queues remain usable.':'Up to 100 records per queue.'),!unavailable.length);
 if(typeof notice==='string'&&notice&&staffCurrent(scope)){void loadData().catch(()=>{if(current())msg('actionStatus','Room care update recorded, but the general dashboard could not refresh. Refresh records for current room totals.');});}
}
async function loadStaffRoomCare(ctx,root,notice,refreshable){
 root.setAttribute('aria-busy','true');
 const housekeeping=ctx.scope.role==='housekeeping',results=await Promise.allSettled([operations(housekeeping?'housekeeping_tasks':'room_maintenance_issues',undefined,housekeeping?{lane:'turnover'}:{}),operations('rooms'),housekeeping?operations('housekeeping_tasks',undefined,{lane:'inspection'}):Promise.resolve({data:[]})]);
 if(!ctx.current())return;
 const [primary,roomData,inspectionData]=results.map((result,index)=>careRows(result,ctx.scope,[housekeeping?'turnover':'maintenance','rooms','turnover'][index])),roomMap=new Map((roomData||[]).map(row=>[row.id,row]));
 const kind=housekeeping?'turnover':'maintenance';reconcileCareLocks(ctx.scope,kind,primary,refreshable);if(housekeeping)reconcileCareLocks(ctx.scope,kind,inspectionData,refreshable);
 const records=[...new Map([...(primary||[]),...(inspectionData||[])].map(record=>[record.id,record])).values()];
 // Do not display or mutate another facilities employee's records even if an unexpected response contains them.
 const visible=housekeeping?records:records.filter(record=>record.assigned_to===ctx.scope.user);
 careQueue(root,primary||housekeeping&&inspectionData?visible:null,record=>housekeeping?housekeepingItem(record,roomMap.get(record.room_id),ctx):maintenanceIssueCard(record,roomMap.get(record.room_id),null,ctx),'No room care records in the loaded queues.');
 const search=maybeEl('staffRoomCareSearch'),filter=maybeEl('staffRoomCareStage');
 if(search&&filter){const previous=filter.value;filter.replaceChildren();const options=housekeeping?[['all','All tasks'],['pending','Cleaning needed'],['cleaning','Cleaning / re-clean'],['inspection','Awaiting inspection'],['other','Other records']]:[['all','All repairs'],['repair_open','Awaiting repair'],['repair_progress','In progress'],['repair_resolved','Repair logged']];for(const [value,text] of options){const option=node('option',text);option.value=value;filter.append(option);}filter.value=options.some(([value])=>value===previous)?previous:'all';const render=()=>filterCareQueues([root],search.value,filter.value);search.oninput=filter.onchange=render;render();}
 const unavailable=[!primary?'task records':null,!roomData?'room numbers':null,housekeeping&&!inspectionData?'inspection records':null].filter(Boolean);
 if(unavailable.length){const empty=root.querySelector('.room-care-empty');if(empty&&!visible.length)empty.textContent='No records in the available queues; other records could not be checked.';}
 root.setAttribute('aria-busy','false');
 msg('staffWorkspaceStatus',(typeof notice==='string'&&notice?notice+' ':'')+(unavailable.length?'Unavailable: '+unavailable.join(', ')+'. Refresh records to recover.':visible.length+' loaded room care record(s). Each queue returns up to 100 records.'),!unavailable.length);
}
const STAFF_VIEWS={
  events:{resource:'guest_enquiries',title:'Event enquiries',description:'Review assigned event enquiries. Confirm only after selecting an available event venue and time.'},
  front_desk:{resource:'reservations',title:'Reservations',description:'View the reservation records assigned to HOTEL front desk.'},
  concierge:{resource:'guest_enquiries',title:'Concierge requests',description:'Follow up on concierge and transport enquiries. Requests remain unconfirmed until the guest receives a separate confirmation.'},
  facilities:{resource:'room_maintenance_issues',title:'Facilities maintenance',description:'Work assigned room maintenance issues. A repaired room returns to housekeeping and stays unavailable until cleaning and inspection pass.'},
  restaurant:{resource:'restaurant_orders',title:'Restaurant & kitchen',description:'Use the paid dining queue for preparation, delivery, assignment and receipt attendance. The records below are separate internal orders.'},
  inventory:{resource:'stock_balances',title:'Inventory items',description:'Review stock balances, record receipts, waste and returns, and submit physical counts for management review.'},
  housekeeping:{resource:'housekeeping_tasks',title:'Room turnover',description:'Start cleaning after checkout, then submit completed cleaning for independent manager inspection. Only a passed inspection makes the room ready.'},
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
    window.HotelFoodQueue?.clear();
    window.HotelPublicProfileAdmin?.clear();
    staffDirectoryGeneration++;staffInviteGeneration++;
    for(const id of ['staffMembersList','staffInvitesList','staffMembersStatus','staffInvitesStatus'])maybeEl(id)?.replaceChildren();
    if(maybeEl('staffAccessSearch'))el('staffAccessSearch').value='';
    if(maybeEl('staffAccessFilter'))el('staffAccessFilter').value='all';
    for(const id of ['staffShiftHandoffs','adminShiftHandoffs','housekeepingDispatchList','housekeepingInspectionList','roomMaintenanceQueue','roomCareCounts','staffWorkspaceRecords'])maybeEl(id)?.replaceChildren();
    for(const id of ['roomCareSearch','staffRoomCareSearch'])if(maybeEl(id))el(id).value='';
    if(maybeEl('staffRoomCareStage'))el('staffRoomCareStage').value='all';
    for(const id of ['housekeepingDispatchStatus','staffWorkspaceStatus'])if(maybeEl(id))el(id).textContent='';
    for(const id of ['housekeepingDispatchList','housekeepingInspectionList','roomMaintenanceQueue','staffWorkspaceRecords'])maybeEl(id)?.removeAttribute('aria-busy');
    // A stale or incomplete dashboard must not break the staff login form.
    try{window.HotelDailyRecords?.clear();}catch(error){console.warn('Could not clear daily workspace',error);}
    window.HotelReviewAdmin?.clear();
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
function appendInventoryLedger(parent,itemId,unit){
  const box=node('details',undefined,'inventory-history'),summary=node('summary','Stock movement history'),body=node('div'),refresh=node('button','Refresh ledger','button outline'),status=node('p','','helper'),list=node('div',undefined,'admin-list'),controls=node('div',undefined,'admin-actions'),prev=node('button','Previous movements','button outline'),next=node('button','Next movements','button outline');
  refresh.type=prev.type=next.type='button';status.setAttribute('role','status');prev.disabled=next.disabled=true;controls.append(prev,next);body.append(refresh,status,list,controls);box.append(summary,body);parent.append(box);
  const scope=staffScope();let page=0,generation=0;
  async function load(){const gen=++generation;if(!staffCurrent(scope))return;refresh.disabled=prev.disabled=next.disabled=true;status.textContent='Loading ledger…';list.replaceChildren();try{const {data}=await operations('stock_movements',undefined,{item:itemId,offset:page*100});if(gen!==generation||!staffCurrent(scope))return;if(!Array.isArray(data)||data.some(row=>row.stock_item_id!==itemId||row.property_id!==scope.property))throw Error('Stock ledger returned inconsistent records.');for(const m of data){const entry=node('p',(Number(m.quantity_delta)>0?'+':'')+m.quantity_delta+' '+unit+' · '+String(m.reason)+' · '+new Date(m.created_at).toLocaleString()+(m.source_type?' · '+m.source_type:''),'helper');list.append(entry);}status.textContent='Page '+(page+1)+' · '+data.length+' movements';if(!data.length)list.append(node('p','No recorded movements on this page.','helper'));prev.disabled=page===0;next.disabled=data.length<100||page>=100;}catch(e){if(gen===generation&&staffCurrent(scope))status.textContent=e.message||'Ledger unavailable.';}finally{if(gen===generation)refresh.disabled=false;}}
  box.addEventListener('toggle',()=>{if(box.open)void load();});refresh.onclick=()=>void load();prev.onclick=()=>{page--;void load();};next.onclick=()=>{page++;void load();};
}
function inventoryCountForm(item,latestCount){
  const box=node('section',undefined,'admin-count-review');
  if(latestCount){
    const state={pending:'Awaiting manager review',approved:'Last count approved',rejected:'Last count rejected',stale:'Ledger changed after this count; submit a new count'}[latestCount.status]||'Count status unavailable';
    box.append(node('p',state+' · Counted '+latestCount.counted_quantity+' '+item.unit+' against '+latestCount.expected_quantity+' '+item.unit+' (variance '+latestCount.variance+').','helper'));
  }
  const countKey='hotel-os.inventory-count.v1:'+config.propertyId+':'+identity?.id+':'+item.stock_item_id;
  inventoryRetryControl(box,countKey,'submit_stock_count',loadStaffWorkspace);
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
    let pending;
    submit.disabled=true;status.textContent='Submitting count for manager review…';
    try{
      pending=inventoryRequest(key,details);
      await operations('submit_stock_count',{...details,p_request_key:pending.requestKey});
      clearInventoryRequest(key);await loadStaffWorkspace();
      msg('staffWorkspaceStatus','Physical count recorded. Any variance will not change stock until a manager approves it.',true);
    }catch(error){inventoryFailure(key,pending,error);status.textContent=(error.message||'Could not confirm the count.')+' Retry the same item, quantity and note to safely check this request.';}
    finally{submit.disabled=false;}
  });
  return box;
}

function inventoryStaffItem(item,latestCount){
  const card=node('article',undefined,'admin-record inventory-stock-record');card.dataset.stockItem=item.stock_item_id;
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
  form.append(movementLabel,quantityLabel,button,status);card.append(node('p','Use purchase order delivery for ordered stock; record a separate movement only for unlinked receipts, waste or returns.','helper'),form);
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(currentRole!=='inventory'||!session||!identity?.id||!form.reportValidity()||button.disabled)return;
    const value=Number(quantity.value),reason=movement.value;
    const delta=reason==='waste'?-Math.abs(value):Math.abs(value);
    if(!Number.isFinite(delta)||delta===0){status.textContent='Enter a non-zero quantity.';return;}
    const details={p_property:config.propertyId,p_item:item.stock_item_id,p_delta:delta,p_reason:reason};
    const storageKey='hotel-os.inventory-movement.v1:'+config.propertyId+':'+identity.id+':'+item.stock_item_id;let pending;
    button.disabled=true;status.textContent='Recording movement…';
    try{
      pending=inventoryRequest(storageKey,details);
      await operations('stock_adjustment',{...details,p_request_key:pending.requestKey});
      clearInventoryRequest(storageKey);
      quantity.value='';status.textContent='Movement recorded. Refreshing the balance…';
      await loadStaffWorkspace();
      msg('staffWorkspaceStatus','Stock movement saved; balances have been refreshed.',true);
    }catch(error){inventoryFailure(storageKey,pending,error);status.textContent=(error.message||'Could not confirm the movement.')+' Retry the same item, reason and quantity to safely check this request.';}
    finally{button.disabled=false;}
  });
  inventoryRetryControl(card,'hotel-os.inventory-movement.v1:'+config.propertyId+':'+identity?.id+':'+item.stock_item_id,'stock_adjustment',loadStaffWorkspace);
  card.append(inventoryCountForm(item,latestCount));
  appendInventoryLedger(card,item.stock_item_id,item.unit);
  return card;
}
const inventoryPending=new Map();
function inventoryRequest(storageKey,payload){
  const fingerprint=JSON.stringify(payload);let pending=inventoryPending.get(storageKey);
  try{const saved=JSON.parse(sessionStorage.getItem(storageKey)||'null');if(saved&&/^[0-9a-f-]{36}$/i.test(saved.requestKey||''))pending=saved;}catch{}
  if(pending&&pending.fingerprint!==fingerprint)throw Error('A previous request is unconfirmed. Restore its original details and retry before starting a different request.');
  if(!pending)pending={fingerprint,requestKey:crypto.randomUUID(),uncertain:false};
  inventoryPending.set(storageKey,pending);
  try{sessionStorage.setItem(storageKey,JSON.stringify({...pending,uncertain:true}));}catch{}
  return pending;
}
function clearInventoryRequest(storageKey){inventoryPending.delete(storageKey);try{sessionStorage.removeItem(storageKey);}catch{}}
function inventoryFailure(storageKey,pending,error){
  if(!pending)return;
  if(!pending.uncertain&&[400,401,403,404,413,422].includes(error.httpStatus)){clearInventoryRequest(storageKey);return;}
  pending.uncertain=true;inventoryPending.set(storageKey,pending);
  try{sessionStorage.setItem(storageKey,JSON.stringify(pending));}catch{}
}
// An ambiguous response must be retried with the original canonical payload/key.
async function retryInventoryRequest(storageKey,action){
  let saved=inventoryPending.get(storageKey);
  try{saved=JSON.parse(sessionStorage.getItem(storageKey)||'null')||saved;}catch{}
  if(!saved)return false;
  const details=JSON.parse(saved.fingerprint),scope=staffScope();
  if(!staffCurrent(scope)||!storageKey.includes(':'+scope.property+':'+scope.user)||details.p_property!==scope.property)throw Error('Unconfirmed request belongs to another session.');
  await operations(action,{...details,p_request_key:saved.requestKey});clearInventoryRequest(storageKey);return true;
}
function inventoryRetryControl(parent,storageKey,action,reload){
  let saved=inventoryPending.get(storageKey);try{saved=JSON.parse(sessionStorage.getItem(storageKey)||'null')||saved;}catch{}
  if(!saved)return;
  const box=node('div',undefined,'inventory-pending'),status=node('p','An earlier request is not confirmed. Retry its original details to recover the result.','helper');status.setAttribute('role','status');
  const button=node('button','Resolve unconfirmed request','button outline'),scope=staffScope();button.type='button';
  button.onclick=async()=>{if(button.disabled||!staffCurrent(scope))return;button.disabled=true;try{await retryInventoryRequest(storageKey,action);await reload();}catch(error){status.textContent=error.message||'The original request is still unconfirmed.';}finally{button.disabled=false;}};
  box.append(status,button);parent.append(box);
}
async function loadStockCountApprovals(){
  const section=maybeEl('stockCountApprovals'),root=maybeEl('stockCountApprovalList');
  if(!section||!root)return;
  const authorized=['owner','manager'].includes(currentRole);
  section.hidden=!authorized;
  if(!authorized){root.replaceChildren();return;}
  const generation=Number(root.dataset.generation||0)+1;root.dataset.generation=String(generation);
  const account=identity?.id,scope=staffScope(),refresh=maybeEl('refreshStockCounts');
  if(refresh)refresh.onclick=()=>void loadStockCountApprovals();
  root.replaceChildren(node('p','Loading physical counts…','helper'));
  try{
    const [countsResult,itemsResult]=await Promise.all([
      inventoryRecords('stock_counts',{state:'pending'}),inventoryRecords('stock_items')
    ]);
    if(!staffCurrent(scope)||Number(root.dataset.generation)!==generation)return;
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
          if(!staffCurrent(scope)||!['owner','manager'].includes(currentRole)||Number(root.dataset.generation)!==generation||button.disabled||!form.reportValidity())return;
          const text=note.value.trim();
          if(!window.confirm(decision?'Approve this physical count? The recorded variance will be posted once to the inventory ledger.':'Reject this physical count? Stock quantities will remain unchanged.'))return;
          approve.disabled=reject.disabled=true;status.textContent='Recording management decision…';
          try{
            const result=await operations('decide_stock_count',{p_property:config.propertyId,p_count:count.id,p_approve:decision,p_note:text,p_version:count.version});
            if(!staffCurrent(scope)||Number(root.dataset.generation)!==generation)return;
            const outcome=result?.data;
            status.textContent=outcome==='approved'?'Approved. The variance was posted once to stock.':
              outcome==='rejected'?'Rejected. Stock remains unchanged.':
              outcome==='stale'?'The ledger changed after this count. No adjustment was posted; ask staff to count again.':'Decision recorded: '+String(outcome||'unknown')+'.';
            const notice=status.textContent;await loadStockCountApprovals();if(staffCurrent(scope)){const message=node('p',notice,'form-message');message.setAttribute('role','status');root.prepend(message);}
            if(outcome==='approved')maybeEl('refreshStockButton')?.click();
          }catch(error){if(session&&Number(root.dataset.generation)===generation)status.textContent=(error.message||'Could not verify the decision.')+' Refresh the queue before retrying.';}
          finally{approve.disabled=reject.disabled=false;}
        });
      }
      if(count.counted_by===account){approve.disabled=reject.disabled=true;status.textContent='A different manager must review this count.';}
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
  const host=el(hostId),account=identity?.id,role=currentRole,property=config.propertyId,scope=staffScope();
  const generation=Number(host.dataset.generation||0)+1;host.dataset.generation=String(generation);
  const current=()=>staffCurrent(scope)&&Number(host.dataset.generation)===generation;
  const reload=async()=>{if(!staffCurrent(scope))return;if(inventory)await loadStaffWorkspace();else{await loadInventoryPurchasing(sectionId,hostId);void window.HotelCatalogAdmin?.load();}};
  const canEdit=()=>current()&&(inventory||approver);
  host.textContent='Loading suppliers and purchase orders…';
  try{
    const [supplierData,itemData,orderData,lineData,receiptData,receiptLineData]=await Promise.all([
      inventoryRecords('suppliers'),inventoryRecords('stock_items'),inventoryRecords('purchase_orders'),inventoryRecords('purchase_order_lines'),inventoryRecords('purchase_order_receipts'),inventoryRecords('purchase_order_receipt_lines')
    ]);
    if(!current())return;
    const suppliers=supplierData.data,items=itemData.data,orders=orderData.data,lines=lineData.data,receipts=receiptData.data,receiptLines=receiptLineData.data;
    const supplierNames=new Map(suppliers.map(item=>[item.id,item.name]));
    const itemNames=new Map(items.map(item=>[item.id,item.name+' ('+item.unit+')']));
    const content=document.createDocumentFragment();
    if(inventory){const createForm=node('form',undefined,'catalog-form'),heading=node('h3','Add a stock item'),name=node('input'),sku=node('input'),unit=node('select'),reorder=node('input'),status=node('p','','form-message form-wide'),save=node('button','Add stock item to catalog','button');name.required=sku.required=reorder.required=true;name.minLength=2;name.maxLength=140;sku.maxLength=120;reorder.type='number';reorder.min='0';reorder.max='100000000';reorder.step='0.001';reorder.value='0';for(const u of ['piece','kg','g','l','ml','pack'])unit.append(new Option(u,u));status.setAttribute('role','status');save.type='submit';createForm.append(heading);for(const [title,input] of [['Item name',name],['SKU',sku],['Unit',unit],['Low-stock level',reorder]]){const label=node('label',title);label.append(input);createForm.append(label);}createForm.append(save,status);createForm.onsubmit=async event=>{event.preventDefault();if(!canEdit()||save.disabled||!formValid(createForm))return;save.disabled=true;try{await operations('create_stock_item',{p_property:property,p_sku:sku.value.trim(),p_name:name.value.trim(),p_unit:unit.value,p_reorder_level:Number(reorder.value)});await reload();}catch(error){status.textContent=(error.message||'Stock item not confirmed.')+' Retry the same SKU and details to recover.';}finally{save.disabled=false;}};content.append(createForm);}
    const refresh=node('button','Refresh purchasing','button outline');refresh.type='button';refresh.onclick=reload;content.append(refresh);
    const supplierDirectory=node('details',undefined,'inventory-history');supplierDirectory.append(node('summary','Supplier directory ('+suppliers.length+')'));
    for(const supplier of suppliers){const row=node('p',supplier.name+(supplier.contact?' · '+supplier.contact:''),'helper');supplierDirectory.append(row);}
    content.append(supplierDirectory);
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
      event.preventDefault();if(!canEdit()||!formValid(supplierForm)||supplierButton.disabled)return;
      const details={p_property:property,p_name:supplierName.value.trim(),p_contact:supplierContact.value.trim()||null};
      const storageKey='hotel-os.inventory-supplier.v1:'+property+':'+account;let pending;
      supplierButton.disabled=true;supplierStatus.textContent='Saving supplier…';
      try{pending=inventoryRequest(storageKey,details);await operations('create_supplier',{...details,p_request_key:pending.requestKey});clearInventoryRequest(storageKey);supplierForm.reset();await reload();}
      catch(error){inventoryFailure(storageKey,pending,error);supplierStatus.textContent=(error.message||'Could not confirm this supplier.')+' Retry with the same details to safely check the request.';}
      finally{supplierButton.disabled=false;}
    });
    if(inventory||approver){content.append(supplierForm);inventoryRetryControl(content,'hotel-os.inventory-supplier.v1:'+property+':'+account,'create_supplier',reload);}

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
      if(orderLines.childElementCount>=50){lineStatus.textContent='A purchase order supports at most 50 stock items.';return;}
      const row=node('div',undefined,'admin-record');
      const itemSelect=node('select'),quantity=node('input'),cost=node('input');
      itemSelect.required=true;itemSelect.setAttribute('aria-label','Stock item');itemSelect.append(new Option('Choose stock item',''));
      items.filter(item=>item.active!==false).forEach(item=>itemSelect.append(new Option(item.name+' · '+item.sku,item.id)));
      quantity.type='number';quantity.min='0.001';quantity.max='100000000';quantity.step='0.001';quantity.required=true;quantity.value='1';
      cost.type='number';cost.min='0';cost.max='90000000000000';cost.step='0.01';cost.required=true;cost.value='0';
      const itemLabel=node('label','Stock item');itemLabel.append(itemSelect);
      const quantityLabel=node('label','Quantity ordered');quantityLabel.append(quantity);
      const costLabel=node('label','Unit cost (₦)');costLabel.append(cost);
      const remove=node('button','Remove line','button outline');remove.type='button';remove.addEventListener('click',()=>row.remove());
      row.append(itemLabel,quantityLabel,costLabel,remove);orderLines.append(row);
    };
    addLine.addEventListener('click',addOrderLine);addOrderLine();
    orderForm.append(orderHeading,supplierSelectLabel,orderLines,addLine,lineStatus,orderButton,orderStatus);
    orderForm.addEventListener('submit',async event=>{
      event.preventDefault();if(!canEdit()||!formValid(orderForm)||orderButton.disabled)return;
      const payload=Array.from(orderLines.children).map(row=>({stock_item_id:row.querySelector('select').value,quantity:Number(row.querySelectorAll('input')[0].value),unit_cost_minor:Math.round(Number(row.querySelectorAll('input')[1].value)*100)}));
      if(!payload.length||new Set(payload.map(line=>line.stock_item_id)).size!==payload.length){orderStatus.textContent='Add at least one line; each stock item may appear only once.';return;}
      const details={p_property:property,p_supplier:supplierSelect.value,p_lines:payload};
      orderButton.disabled=true;orderStatus.textContent='Saving draft order…';
      const storageKey='hotel-os.inventory-order.v1:'+property+':'+account;let pending;
      try{pending=inventoryRequest(storageKey,details);await operations('create_purchase_order',{...details,p_request_key:pending.requestKey});clearInventoryRequest(storageKey);await reload();}
      catch(error){inventoryFailure(storageKey,pending,error);orderStatus.textContent=(error.message||'Could not confirm this order.')+' Retry unchanged to safely check the same draft request.';}
      finally{orderButton.disabled=false;}
    });
    if(inventory||approver){content.append(orderForm);inventoryRetryControl(content,'hotel-os.inventory-order.v1:'+property+':'+account,'create_purchase_order',reload);}

    const list=node('div',undefined,'admin-list');
    if(!orders.length)list.append(node('p','No purchase orders yet.','helper'));
    const cards=orders.map(order=>({order,card:null}));
    function renderOrder(order){
      const card=node('article',undefined,'admin-record inventory-order'),detail=node('div'),actionStatus=node('p','','form-message');card.dataset.purchaseOrder=order.id;actionStatus.setAttribute('role','status');
      detail.append(node('h4','Order '+String(order.id).slice(0,8)+' · '+String(order.status).replace(/_/g,' ')));
      detail.append(node('p',(supplierNames.get(order.supplier_id)||'Supplier')+' · '+new Date(order.created_at).toLocaleDateString(),'helper'));
      if(order.closure_reason)detail.append(node('p','Closure: '+order.closure_reason+' · '+new Date(order.closed_at).toLocaleString(),'helper'));
      detail.append(actionStatus);
      const orderLines=lines.filter(line=>line.purchase_order_id===order.id);
      if(!orderLines.length){detail.append(node('p','Order lines unavailable. Refresh before taking action.','helper'));card.append(detail);return card;}
      const receiptKey='hotel-os.inventory-receipt.v1:'+property+':'+account+':'+order.id;
      inventoryRetryControl(detail,receiptKey,'receive_purchase_order',reload);
      const history=node('details',undefined,'inventory-history'),orderReceipts=receipts.filter(r=>r.purchase_order_id===order.id);history.append(node('summary','Delivery history ('+orderReceipts.length+')'));
      for(const receipt of orderReceipts){const entry=node('div',undefined,'inventory-receipt-history');entry.append(node('strong','Receipt '+receipt.id+' · '+new Date(receipt.created_at).toLocaleString()));for(const line of receiptLines.filter(l=>l.receipt_id===receipt.id))entry.append(node('p',(itemNames.get(line.stock_item_id)||'Stock item')+': '+line.quantity+' · '+money(Number(line.unit_cost_minor))+' per unit','helper'));history.append(entry);}
      detail.append(history);
      orderLines.forEach(line=>detail.append(node('p',(itemNames.get(line.stock_item_id)||'Stock item')+': '+line.received_quantity+' received of '+line.quantity+' · '+money(Number(line.unit_cost_minor))+' per unit','helper')));
      card.append(detail);
      if(order.status==='draft'){
        const controls=node('div',undefined,'admin-actions');
        const submitButton=node('button','Request manager approval','button outline');submitButton.type='button';
        submitButton.addEventListener('click',async()=>{if(!canEdit()||submitButton.disabled)return;submitButton.disabled=true;try{await operations('submit_purchase_order',{p_property:property,p_order:order.id});await loadInventoryPurchasing(sectionId,hostId);}catch(error){actionStatus.textContent=(error.message||'Approval request unconfirmed.')+' Refresh before retrying.';}finally{submitButton.disabled=false;}});
        if(inventory||approver)controls.append(submitButton);
        const cancelForm=node('form',undefined,'catalog-form'),reason=node('input'),cancelButton=node('button','Cancel draft','button outline');
        reason.minLength=10;reason.maxLength=1000;reason.required=true;reason.placeholder='Reason (10–1000 characters)';reason.setAttribute('aria-label','Draft cancellation reason');cancelButton.type='submit';cancelForm.append(reason,cancelButton);
        cancelForm.addEventListener('submit',async event=>{event.preventDefault();if(!canEdit()||!formValid(cancelForm)||cancelButton.disabled)return;cancelButton.disabled=true;try{await operations('cancel_draft_purchase_order',{p_property:property,p_order:order.id,p_reason:reason.value.trim()});await reload();}catch(error){actionStatus.textContent=(error.message||'Cancellation unconfirmed.')+' Refresh before retrying.';}finally{cancelButton.disabled=false;}});
        if(inventory||approver)controls.append(cancelForm);if(controls.childElementCount)card.append(controls);
      }else if(order.status==='pending_approval'){
        detail.append(node('p','Waiting for a manager to approve this order.','helper'));
        if(approver){
          const approve=node('button','Approve supplier order','button outline');approve.type='button';
          approve.addEventListener('click',async()=>{if(!current()||!['owner','manager'].includes(currentRole)||approve.disabled)return;approve.disabled=true;try{await operations('approve_purchase_order',{p_property:property,p_order:order.id});await loadInventoryPurchasing(sectionId,hostId);}catch(error){actionStatus.textContent=(error.message||'Approval unconfirmed.')+' Refresh before retrying.';}finally{approve.disabled=false;}});
          card.append(approve);
        }
      }else if(['submitted','part_received'].includes(order.status)){
        const receiveForm=node('form',undefined,'catalog-form'),receiveTitle=node('h4','Record delivery'),receiveStatus=node('p','','form-message form-wide');
        receiveStatus.setAttribute('role','status');receiveStatus.setAttribute('aria-live','polite');
        const pendingLines=[];
        orderLines.filter(line=>Number(line.received_quantity)<Number(line.quantity)).forEach(line=>{
          const item=itemNames.get(line.stock_item_id)||'Stock item',remaining=Math.round((Number(line.quantity)-Number(line.received_quantity))*1000)/1000,quantity=node('input');
          quantity.type='number';quantity.min='0';quantity.max=String(remaining);quantity.step='0.001';quantity.value='0';quantity.setAttribute('aria-label','Delivery quantity for '+item);
          const label=node('label',item+' · '+remaining+' outstanding');label.append(quantity);receiveForm.append(label);
          pendingLines.push({line,quantity});
        });
        const receiveButton=node('button','Record delivery','button');receiveButton.type='submit';
        receiveForm.prepend(receiveTitle);receiveForm.append(receiveButton,receiveStatus);
        receiveForm.addEventListener('submit',async event=>{
          event.preventDefault();if(!canEdit()||!formValid(receiveForm)||receiveButton.disabled)return;
          const received=pendingLines.filter(entry=>Number(entry.quantity.value)>0).map(({line,quantity})=>({stock_item_id:line.stock_item_id,quantity:Number(quantity.value)}));
          if(!received.length){receiveStatus.textContent='Enter at least one quantity received.';return;}
          const details={p_property:property,p_order:order.id,p_lines:received};
          const storageKey=receiptKey;let pending;
          receiveButton.disabled=true;receiveStatus.textContent='Recording delivery and updating balances…';
          try{pending=inventoryRequest(storageKey,details);await operations('receive_purchase_order',{...details,p_request_key:pending.requestKey});clearInventoryRequest(storageKey);await reload();}
          catch(error){inventoryFailure(storageKey,pending,error);receiveStatus.textContent=(error.message||'Could not confirm this delivery.')+' Retry unchanged to safely check this receipt.';}
          finally{receiveButton.disabled=false;}
        });
        card.append(receiveForm);
      }
      if(approver&&['pending_approval','submitted','part_received'].includes(order.status)){
        const form=node('form',undefined,'catalog-form'),label=node('label',order.status==='pending_approval'?'Rejection reason':'Reason for closing outstanding quantities'),reason=node('textarea'),status=node('p','','form-message form-wide');
        reason.required=true;reason.minLength=10;reason.maxLength=1000;label.append(reason);status.setAttribute('role','status');const button=node('button',order.status==='pending_approval'?'Reject order':'Close remaining delivery','button outline');button.type='submit';form.append(label,button,status);
        form.onsubmit=async event=>{event.preventDefault();if(!current()||!formValid(form)||button.disabled)return;if(!window.confirm('Close this order? Previously received stock stays recorded. Hotel OS will not contact or pay the supplier.'))return;button.disabled=true;try{await operations('close_purchase_order',{p_property:property,p_order:order.id,p_reason:reason.value.trim(),p_version:order.version});await reload();}catch(error){status.textContent=error.message||'Closure not confirmed. Refresh before retrying.';}finally{button.disabled=false;}};card.append(form);
      }
      return card;
    }
    const ordersHeading=node('h3','Purchase orders'),filters=node('div',undefined,'staff-queue-filters'),search=node('input'),select=node('select'),summary=node('p','','helper'),controls=node('div',undefined,'admin-actions'),prev=node('button','Previous page','button outline'),next=node('button','Next page','button outline');
    search.type='search';search.placeholder='Supplier or order reference';search.setAttribute('aria-label','Search purchase orders');select.setAttribute('aria-label','Purchase order status');for(const [value,label] of [['all','All statuses'],['draft','Draft'],['pending_approval','Awaiting approval'],['submitted','Approved'],['part_received','Part received'],['received','Received'],['cancelled','Cancelled'],['rejected','Rejected'],['closed_short','Closed with outstanding stock']])select.append(new Option(label,value));filters.append(search,select);prev.type=next.type='button';controls.append(prev,next);let page=0;
    const render=()=>{const q=search.value.trim().toLowerCase(),filtered=cards.filter(({order})=>(select.value==='all'||order.status===select.value)&&(!q||(order.id+' '+(supplierNames.get(order.supplier_id)||'')).toLowerCase().includes(q)));page=Math.min(page,Math.max(0,Math.ceil(filtered.length/20)-1));list.replaceChildren(...filtered.slice(page*20,page*20+20).map(x=>x.card||(x.card=renderOrder(x.order))));if(!filtered.length)list.append(node('p','No matching purchase orders.','helper'));summary.textContent=filtered.length+' matching orders · Page '+(page+1)+' of '+Math.max(1,Math.ceil(filtered.length/20));prev.disabled=page===0;next.disabled=(page+1)*20>=filtered.length;};search.oninput=select.onchange=()=>{page=0;render();};prev.onclick=()=>{page--;render();};next.onclick=()=>{page++;render();};render();
    content.append(ordersHeading,filters,summary,list,controls);if(current())host.replaceChildren(content);
  }catch(error){if(current()){host.replaceChildren(node('p',error.message||'Purchasing records could not be loaded. Refresh and try again.','helper'));const retry=node('button','Retry purchasing','button outline');retry.type='button';retry.onclick=reload;host.append(retry);}}
}
function formValid(form){return typeof form.reportValidity==='function'?form.reportValidity():true;}
let staffWorkspaceGeneration=0;
async function loadStaffWorkspace(notice=''){
  const generation=++staffWorkspaceGeneration,scope=staffScope(),refreshable=new Set([...reservationActionLocks].filter(([,phase])=>phase==='refresh_required').map(([key])=>key));
  const view=STAFF_VIEWS[currentRole];
  if(!view){msg('staffWorkspaceStatus','No staff workspace is configured for this role. Ask the owner for assistance.');return;}
  el('staffRoleLabel').textContent='HOTEL '+currentRole.replace(/_/g,' ').toUpperCase();
  el('staffWorkspaceTitle').textContent=view.title;
  el('staffWorkspaceDescription').textContent=view.description;
  const root=el('staffWorkspaceRecords');
  root.replaceChildren();msg('staffWorkspaceStatus','Loading your records…',true);
  const frontDeskFilters=maybeEl('staffReservationFilters');
  if(frontDeskFilters)frontDeskFilters.hidden=currentRole!=='front_desk';
  const inventoryFilters=maybeEl('staffInventoryFilters');if(inventoryFilters)inventoryFilters.hidden=currentRole!=='inventory';
  const roomCare=['housekeeping','facilities'].includes(currentRole),careFilters=maybeEl('staffRoomCareFilters');
  if(careFilters)careFilters.hidden=!roomCare;
  const enquiryOnly=['events','concierge'].includes(currentRole);
  if(enquiryOnly){el('staffWorkspaceTitle').textContent='Shift overview';el('staffWorkspaceDescription').textContent='Use the assigned guest requests below to review, confirm and update arrangements.';}
  void loadStayHandoffs('staffStayHandoffs',loadStaffWorkspace);
  void loadShiftHandoffs('staffShiftHandoffs');
  void loadPrivacyRequests('staffPrivacyRequests',loadStaffWorkspace);
  const enquiriesCard=maybeEl('staffEnquiriesCard');
  if(enquiriesCard)enquiriesCard.hidden=!ENQUIRY_ROLES.has(currentRole);
  if(ENQUIRY_ROLES.has(currentRole)&&maybeEl('staffEnquiriesList'))void loadEnquiries('staffEnquiriesList');
  try{
    if(roomCare){if(maybeEl('staffReservationApprovals')){el('staffReservationApprovals').hidden=true;el('staffReservationApprovals').replaceChildren();}if(maybeEl('staffInventoryPurchasing'))el('staffInventoryPurchasing').hidden=true;const ctx={scope,current:()=>generation===staffWorkspaceGeneration&&staffCurrent(scope),reload:loadStaffWorkspace,statusId:'staffWorkspaceStatus'};await loadStaffRoomCare(ctx,root,notice,careRefreshable());return;}
    const account=identity?.id,role=currentRole;
    const frontDesk=role==='front_desk';
    const [data,roomData,countData,typeData,guestData]=await Promise.all([
      enquiryOnly?Promise.resolve({data:[]}):role==='inventory'?inventoryRecords(view.resource):operations(view.resource),
      frontDesk?operations('rooms').catch(()=>null):Promise.resolve({data:[]}),
      role==='inventory'?inventoryRecords('stock_counts'):Promise.resolve({data:[]}),
      frontDesk?operations('room_types').catch(()=>null):Promise.resolve({data:[]}),
      frontDesk?operations('guests').catch(()=>null):Promise.resolve({data:[]})
    ]);
    if(generation!==staffWorkspaceGeneration||!staffCurrent(scope)||identity?.id!==account||currentRole!==role)return;
    const roomRows=frontDesk?reservationLookupRows(roomData,scope,'rooms'):[],typeRows=frontDesk?reservationLookupRows(typeData,scope,'room_types'):[],guestRows=frontDesk?reservationLookupRows(guestData,scope,'guests'):[];
    const directoryNotice=frontDesk?reservationReadNotice({'physical rooms':roomRows,'room categories':typeRows,'guest details':guestRows}):'';
    const roomNumbers=new Map((roomRows||[]).map(room=>[room.id,room.room_number]));
    const typeNames=new Map((typeRows||[]).map(type=>[type.id,type.name]));
    const people=new Map((guestRows||[]).map(guest=>[guest.id,guest]));
    const latestCounts=new Map();
    for(const count of Array.isArray(countData.data)?countData.data:[])if(!latestCounts.has(count.stock_item_id))latestCounts.set(count.stock_item_id,count);
    const rows=frontDesk?reservationLookupRows(data,scope,'reservations'):Array.isArray(data.data)?data.data:null;
    if(!rows)throw Error('Could not load current records. Refresh before continuing.');
    if(frontDesk)clearSettledReservationLocks(rows,scope,refreshable);
    let inventoryPage=0;
    function renderRows(){
      if(generation!==staffWorkspaceGeneration||!staffCurrent(scope))return;
      const query=frontDesk?(maybeEl('staffReservationSearch')?.value||'').trim().toLowerCase():'';
      const filter=frontDesk?maybeEl('staffReservationStatusFilter')?.value||'all':'all';
      const matches=(role==='inventory'?rows:rows.slice(0,100)).filter(record=>!frontDesk||((filter==='all'||record.status===filter)&&(!query||[record.id,record.check_in,record.check_out,roomNumbers.get(record.room_id),typeNames.get(record.room_type_id),reservationGuestName(people.get(record.guest_id))].some(value=>String(value||'').toLowerCase().includes(query)))));
      const inventoryQuery=(maybeEl('staffInventorySearch')?.value||'').trim().toLowerCase(),stockState=maybeEl('staffInventoryState')?.value||'all';
      const stockMatches=role==='inventory'?matches.filter(item=>(stockState==='all'||(stockState==='low'&&item.low_stock)||(stockState==='empty'&&Number(item.on_hand)<=0))&&(!inventoryQuery||[item.name,item.sku,item.unit].some(v=>String(v||'').toLowerCase().includes(inventoryQuery)))):matches;
      inventoryPage=Math.min(inventoryPage,Math.max(0,Math.ceil(stockMatches.length/20)-1));const visible=role==='inventory'?stockMatches.slice(inventoryPage*20,inventoryPage*20+20):stockMatches;
      root.replaceChildren();
      for(const [i,record] of visible.entries()){
        const card=frontDesk?frontDeskReservationCard(record,roomNumbers,typeNames,people):role==='inventory'?inventoryStaffItem(record,latestCounts.get(record.stock_item_id)):simpleStaffItem(record,i);
        root.append(card);
      }
      if(!visible.length&&!enquiryOnly)root.append(node('p',rows.length?'No loaded records match these filters.':'No records were returned for this role.','helper'));
      if(role==='inventory'){maybeEl('staffInventoryPrevious').disabled=inventoryPage===0;maybeEl('staffInventoryNext').disabled=(inventoryPage+1)*20>=stockMatches.length;msg('staffWorkspaceStatus',stockMatches.length+' matching stock items · Page '+(inventoryPage+1)+' of '+Math.max(1,Math.ceil(stockMatches.length/20)),true);return;}
      msg('staffWorkspaceStatus',enquiryOnly?'Review the team inbox below.':visible.length+' of '+rows.length+' loaded records'+(role!=='inventory'&&rows.length>=100?' · latest 100 only; refresh for changes.':'.')+(directoryNotice?' '+directoryNotice:''),!directoryNotice);
    }
    if(frontDesk){maybeEl('staffReservationSearch').oninput=renderRows;maybeEl('staffReservationStatusFilter').onchange=renderRows;}
    if(role==='inventory'){maybeEl('staffInventorySearch').oninput=maybeEl('staffInventoryState').onchange=()=>{inventoryPage=0;renderRows();};maybeEl('staffInventoryPrevious').onclick=()=>{inventoryPage--;renderRows();};maybeEl('staffInventoryNext').onclick=()=>{inventoryPage++;renderRows();};}
    renderRows();
    const approvalRoot=maybeEl('staffReservationApprovals');
    if(approvalRoot){approvalRoot.hidden=currentRole!=='front_desk';if(currentRole==='front_desk')void window.HotelReservationApprovals?.load(approvalRoot,approvalContext(loadStaffWorkspace));}
    void loadInventoryPurchasing();
  }catch(err){if(generation===staffWorkspaceGeneration&&staffCurrent(scope))msg('staffWorkspaceStatus',err.message||'Unable to load these records.');}
}
function filterStaffAccess(){
 const list=maybeEl('staffMembersList');if(!list||currentRole!=='owner')return;
 const query=el('staffAccessSearch').value.trim().toLowerCase(),filter=el('staffAccessFilter').value;
 let count=0,total=0;
 for(const card of list.querySelectorAll('[data-staff-account]')){total++;card.hidden=!(card.dataset.staffAccount.includes(query)&&(filter==='all'||card.dataset.staffActive===filter));if(!card.hidden)count++;}
 el('staffAccessMatches').textContent=total?count+' of '+total+' staff accounts shown.':'';
}
async function loadStaffMembers(){
  if(currentRole!=='owner')return;
  const root=el('staffMembersList'),status=el('staffMembersStatus'),scope=staffScope(),generation=++staffDirectoryGeneration;
  const isCurrent=()=>staffCurrent(scope)&&generation===staffDirectoryGeneration;
  el('staffAccessMatches').textContent='';
  root.replaceChildren();status.textContent='Loading staff access…';
  try{
    const data=await operations('list_staff_access',{p_property:config.propertyId});
    if(!isCurrent())return;
    if(!Array.isArray(data.data)||data.data.some(person=>!person||typeof person.user_id!=='string'||!['owner','manager','front_desk','concierge','facilities','events','restaurant','inventory','housekeeping','accountant'].includes(person.role)||typeof person.active!=='boolean'||typeof person.email!=='string')||new Set(data.data.map(person=>person.user_id)).size!==data.data.length)throw Error('Staff directory response is incomplete or invalid.');
    const rows=data.data;
    if(!rows.length){status.textContent='No staff accounts have access yet.';return;}
    for(const person of rows){
      const card=node('div',undefined,'admin-record');
      const info=node('div');
      const accountLabel=typeof person.email==='string'&&person.email?person.email:'Staff account · '+String(person.user_id||'').slice(-8);
      card.dataset.staffAccount=(accountLabel+' '+person.role.replaceAll('_',' ')).toLowerCase();card.dataset.staffActive=String(person.active);
      info.append(node('div',accountLabel,'name'));
      info.append(node('small',person.role==='owner'?'Hotel owner · ownership changes require a separate process':
        (person.active?'Active access':'Inactive access')+' · '+person.role.replaceAll('_',' ')));
      card.append(info);
      if(person.role!=='owner'&&typeof person.user_id==='string'&&typeof person.active==='boolean'){
        const controls=node('div',undefined,'admin-controls');
        const roleLabel=node('label','Role '),roleSelect=document.createElement('select');
        roleSelect.setAttribute('aria-label','Role for '+accountLabel);
        for(const [value,label] of [['manager','Manager'],['front_desk','Front desk'],['concierge','Concierge'],['facilities','Facilities'],['events','Events'],['restaurant','Restaurant'],['inventory','Inventory'],['housekeeping','Housekeeping'],['accountant','Accountant']]){
          const option=document.createElement('option');option.value=value;option.textContent=label;roleSelect.append(option);
        }
        roleSelect.value=person.role;
        const activeLabel=node('label','Access '),activeSelect=document.createElement('select');
        activeSelect.setAttribute('aria-label','Access for '+accountLabel);
        for(const [value,label] of [['true','Active'],['false','Inactive']]){const option=document.createElement('option');option.value=value;option.textContent=label;activeSelect.append(option);}
        activeSelect.value=String(person.active);
        roleLabel.append(roleSelect);activeLabel.append(activeSelect);
        const save=node('button','Save access','button outline');save.type='button';save.disabled=true;
        const message=node('p',undefined,'form-message');message.setAttribute('role','status');message.setAttribute('aria-live','polite');
        const changed=()=>{save.disabled=roleSelect.value===person.role&&activeSelect.value===String(person.active);};
        roleSelect.addEventListener('change',changed);activeSelect.addEventListener('change',changed);
        save.addEventListener('click',async()=>{
          if(save.disabled||currentRole!=='owner'||!isCurrent()||!card.isConnected)return;
          if(activeSelect.value==='false'&&person.active&&!window.confirm('Deactivate '+accountLabel+'? Their hotel access will be denied on their next request.'))return;
          save.disabled=true;roleSelect.disabled=true;activeSelect.disabled=true;message.textContent='Saving access…';
          try{
            const desiredRole=roleSelect.value,desiredActive=activeSelect.value==='true';
            const {data}=await operations('update_staff_access',{p_property:scope.property,p_user:person.user_id,
              p_expected_role:person.role,p_expected_active:person.active,p_role:desiredRole,p_active:desiredActive});
            if(!isCurrent()||!card.isConnected)return;
            if(data?.role!==desiredRole||data?.active!==desiredActive||typeof data.changed!=='boolean')throw Error('Staff access update could not be confirmed.');
            await loadStaffMembers();
            if(staffCurrent(scope))status.textContent='Staff access updated. The account change is recorded in the hotel audit log.';
          }catch(error){if(isCurrent()&&card.isConnected){message.textContent='Access change not confirmed. Refresh staff to verify the saved state before retrying. '+(error.message||'');}}

        });
        controls.append(roleLabel,activeLabel,save);card.append(controls,message);
      }
      root.append(card);
    }
    status.textContent='Staff loaded.';filterStaffAccess();
  }catch(err){if(isCurrent()){root.replaceChildren();status.textContent=err.message||'Unable to load staff access.';}}
}
async function loadStaffInvites(){
  if(currentRole!=='owner')return;
  const root=maybeEl('staffInvitesList'),status=maybeEl('staffInvitesStatus'),scope=staffScope(),generation=++staffInviteGeneration;
  const isCurrent=()=>staffCurrent(scope)&&generation===staffInviteGeneration;
  if(!root||!status)return;
  root.replaceChildren();status.textContent='Loading pending invitations…';
  try{
    const result=await operations('list_staff_invites',{p_property:config.propertyId});
    if(!isCurrent())return;
    if(!Array.isArray(result.data)||result.data.some(invite=>!invite||typeof invite.id!=='string'||typeof invite.email!=='string'||typeof invite.role!=='string'||typeof invite.expired!=='boolean'||!Number.isFinite(Date.parse(invite.expires_at)))||new Set(result.data.map(invite=>invite.id)).size!==result.data.length)throw Error('Invitation directory response is incomplete or invalid.');
    const rows=result.data;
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
        if(currentRole!=='owner'||revoke.disabled||!isCurrent()||!card.isConnected)return;
        if(!window.confirm('Withdraw hotel access for '+String(invite.email||'this invitation')+'?'))return;
        revoke.disabled=true;status.textContent='Withdrawing invitation…';
        try{
          await operations('revoke_staff_invite',{p_property:config.propertyId,p_invite:invite.id});
          if(isCurrent())await loadStaffInvites();
        }catch(error){if(isCurrent())status.textContent='Withdrawal not confirmed. Refresh invitations before retrying. '+(error.message||'');}
      });
      card.append(info,revoke);root.append(card);
    }
    status.textContent=rows.length+' unaccepted invitation'+(rows.length===1?'':'s')+'.';
  }catch(error){if(isCurrent()){status.textContent=error.message||'Could not load invitations.';root.replaceChildren(node('p','Invitations are unavailable. Refresh to try again.','helper'));}}
}
async function enterDashboard(){
  const scope=staffScope(),role=await validateStaff();
  requireSession(scope);
  if(role==='owner'||role==='manager'){
    const staffTab=maybeEl('managementTab-staff')||maybeEl('staffAccessTab');
    if(staffTab)staffTab.hidden=role!=='owner';
    loggedIn('admin');
    el('financeTab').append(el('financePanel'));
    openManagementTab(new URLSearchParams(location.search).get('view')==='finance'?'finance':'daily');
    msg('actionStatus','',true);
    void loadEnquiries('enquiriesList');
    if(role==='owner'){void loadStaffMembers();void loadStaffInvites();}
    void loadData().catch(()=>{
      if(sessionCurrent(scope))msg('actionStatus','Room and reservation records could not be loaded. Use Refresh records to try again.');
    });
  }else{
    loggedIn('staff');
    await loadStaffWorkspace();
    requireSession(scope);
    const mount=el('staffFinanceMount'),recordsCard=el('staffWorkspaceRecords').closest('.admin-card');
    if(role==='restaurant'&&recordsCard)recordsCard.before(mount);else if(recordsCard)recordsCard.after(mount);
    mount.append(el('financePanel'));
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
    if(saved?.access_token&&saved?.refresh_token){setSession(saved);await enterDashboard();}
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
  const token=session?.access_token,oldConfig=config;
  setSession(null);identity=null;currentRole=null;staffWorkspaceGeneration++;adminDataGeneration++;
  roomTypes=[];rooms=[];reservations=[];guests=[];reservationDirectoryNotice='';reservationReadState='idle';const directoryStatus=maybeEl('reservationDirectoryStatus');if(directoryStatus){directoryStatus.textContent='';directoryStatus.hidden=true;}pendingInventoryMovements.clear();inventoryPending.clear();reservationActionLocks.clear();
  serviceCalendarState.resources=[];serviceCalendarState.slots=[];serviceCalendarState.ready=false;serviceCalendarState.generation++;
  for(const id of ['metrics','ratesList','physicalRooms','reservationList','reservationStats','staffWorkspaceRecords','enquiriesList','staffEnquiriesList','serviceCalendarList','auditReviewList','staffStayHandoffs','adminStayHandoffs','staffPrivacyRequests','adminPrivacyRequests','staffShiftHandoffs','adminShiftHandoffs','staffInventoryPurchasingContent','adminInventoryPurchasingContent','serviceSlotResource'])maybeEl(id)?.replaceChildren();
  for(const id of ['staffReservationSearch','reservationSearch','roomSearch','loginPassword'])if(maybeEl(id))el(id).value='';
  for(const id of ['staffReservationStatusFilter','reservationStatusFilter','roomConditionFilter'])if(maybeEl(id))el(id).value='all';
  document.querySelectorAll('[data-find-enquiry]').forEach(form=>form.reset());
  loggedIn('login');
  msg('loginStatus','Signed out of this browser.',true);
  el('loginEmail').focus();
  // Local access ends immediately, even if the network or remote logout stalls.
  if(token&&oldConfig){
    try{await fetch(oldConfig.supabaseUrl+'/auth/v1/logout',{method:'POST',headers:{apikey:oldConfig.anonKey,Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)});}
    catch{/* Browser access was already cleared. */}
  }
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
  try{await loadData();await loadEnquiries('enquiriesList');if(el('dailyTab').hidden===false)await window.HotelDailyRecords?.load(true);if(!el('housekeepingTab').hidden)await loadHousekeepingDispatch();if(!el('financeTab').hidden)window.HotelFinance?.open(currentRole);if(!el('menuTab').hidden||!el('stockTab').hidden)await window.HotelCatalogAdmin?.load();if(!maybeEl('profileTab')?.hidden){await window.HotelPublicProfileAdmin?.load();await window.HotelReviewAdmin?.load();}msg('actionStatus','Refresh finished. Check each section for its current status.',true);}catch(e){msg('actionStatus',e.message);}
  finally{el('refreshButton').disabled=false;}
});
function revealManagementForm(target){const container=target?.closest('details.action-disclosure');if(container)container.open=true;}
function openManagementTab(tab){
  if(!['daily','rates','inventory','housekeeping','reservations','enquiries','menu','stock','finance','profile','staff'].includes(tab)||(tab==='staff'&&currentRole!=='owner'))return;
  el('dashboardSection').dataset.activeManagementTab=tab;
  document.querySelectorAll('[data-tab]').forEach(button=>{const selected=button.dataset.tab===tab;button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;
    if(selected&&window.matchMedia('(max-width: 1100px)').matches){
      const nav=button.parentElement;if(nav){const a=button.getBoundingClientRect(),b=nav.getBoundingClientRect();if(a.left<b.left||a.right>b.right)nav.scrollBy?.({left:a.left-b.left-(b.width-a.width)/2,behavior:'auto'});}
    }
  });
  for(const value of ['daily','rates','inventory','housekeeping','reservations','enquiries','menu','stock','finance','profile','staff']){
    const pane=maybeEl(value+'Tab');
    if(pane)pane.hidden=tab!==value;
  }
  if(tab==='profile')void window.HotelReviewAdmin?.load();else window.HotelReviewAdmin?.clear();
  if(tab==='finance')window.HotelFinance?.open(currentRole);else window.HotelFinance?.clear();
  if(tab==='profile')void window.HotelPublicProfileAdmin?.load();
  if(tab==='daily')void window.HotelDailyRecords?.load();
  if(tab==='housekeeping')void loadHousekeepingDispatch();
  if(tab==='reservations')void window.HotelReservationApprovals?.load(maybeEl('reservationApprovalWorkspace'),approvalContext(loadData));
  if(tab==='menu'||tab==='stock')void window.HotelCatalogAdmin?.load();
  if(tab==='stock')void loadInventoryPurchasing('adminInventoryPurchasing','adminInventoryPurchasingContent');
  const titles={daily:'Overview',rates:'Rooms & rates',inventory:'Room status',housekeeping:'Room care',reservations:'Reservations',enquiries:'Guest inbox',menu:'Food & menu',stock:'Stock & supplies',finance:'Payments & receipts',profile:'Website',staff:'Your team'};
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
maybeEl('staffAccessSearch')?.addEventListener('input',filterStaffAccess);maybeEl('staffAccessFilter')?.addEventListener('change',filterStaffAccess);
maybeEl('openDiningQueue')?.addEventListener('click',()=>{openManagementTab('finance');maybeEl('foodOrderTools')?.scrollIntoView({block:'start'});});
const workspaceMedia=window.matchMedia('(min-width: 1101px)');
const setTabOrientation=()=>document.querySelector('.admin-tabs')?.setAttribute('aria-orientation',workspaceMedia.matches?'vertical':'horizontal');
workspaceMedia.addEventListener('change',setTabOrientation);setTabOrientation();
document.querySelectorAll('[data-open-tab]').forEach(button=>button.addEventListener('click',()=>{
  openManagementTab(button.dataset.openTab);
  const pane=maybeEl(button.dataset.openTab+'Tab');
  const target=button.dataset.openTarget?maybeEl(button.dataset.openTarget):pane;
  if(target&&pane&&!pane.hidden){revealManagementForm(target);target.scrollIntoView({behavior:window.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});if(button.dataset.openTarget)target.querySelector('input')?.focus({preventScroll:true});}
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
  event.preventDefault();if(!serviceCalendarState.ready||serviceSlotForm.querySelector('button[type=submit]').disabled||!formValid(serviceSlotForm))return;
  const fields=new FormData(serviceSlotForm),resourceId=String(fields.get('resource')),resource=serviceCalendarState.resources.find(item=>item.id===resourceId);
  const start=String(fields.get('start')),end=String(fields.get('end')),date=String(fields.get('date'));
  if(!resource||end<=start){msg('serviceSlotStatus','Choose a resource and an end time after the start time.');return;}
  const submit=serviceSlotForm.querySelector('button[type=submit]');submit.disabled=true;
  try{await operations('create_service_slot',{p_property:config.propertyId,p_resource:resourceId,p_date:date,p_start:start,p_end:end,p_max_bookings:exclusiveServiceSlots.has(resource.department)?1:Number(fields.get('maxBookings'))});serviceSlotForm.reset();await loadServiceCalendar();await loadEnquiries('enquiriesList');msg('serviceSlotStatus','Availability added in hotel local time.',true);}
  catch(error){msg('serviceSlotStatus',error.message||'Could not add availability.');}
  finally{submit.disabled=!serviceCalendarState.ready||!serviceCalendarState.resources.some(resource=>resource.active);}
});
for(const id of ['serviceCalendarDepartment','serviceCalendarDate','serviceCalendarInactive'])maybeEl(id)?.addEventListener('change',renderServiceCalendar);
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
    revealManagementForm(el('newRoomForm'));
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
