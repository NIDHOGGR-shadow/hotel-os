'use strict';
(()=>{
  const form=document.getElementById('dailyDateForm'),input=document.getElementById('dailyDate');
  const target=document.getElementById('dailyResults');
  if(!form||!input||!target)return;
  const closeForm=el('dailyCloseForm'),closeNote=el('dailyCloseNote'),closeExport=el('dailyCloseExport');
  let requestIndex=0,loadedDay=null,loadedAt=0,timeZone='Africa/Lagos',closeState=null;
  const today=()=>{const parts=new Intl.DateTimeFormat('en-GB',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const part=type=>parts.find(p=>p.type===type)?.value;return part('year')+'-'+part('month')+'-'+part('day');};
  const validDay=day=>/^\d{4}-\d{2}-\d{2}$/.test(day)&&day>='2000-01-01'&&day<='2100-12-31'&&Number.isFinite(Date.parse(day+'T12:00:00Z'))&&new Date(day+'T12:00:00Z').toISOString().slice(0,10)===day;
  const quantity=value=>new Intl.NumberFormat('en-NG',{maximumFractionDigits:3}).format(Number(value));
  const clear=()=>{window.HotelAdminCharts?.clear();requestIndex++;loadedDay=null;closeState=null;closeNote.value='';target.hidden=true;['dailyMetrics','dailyRooms','dailyFood','dailyWebFood','dailyStock'].forEach(id=>el(id).replaceChildren());msg('dailyStatus','');};
  function table(rootId,headers,rows,label){
    const root=el(rootId);root.replaceChildren();
    if(!rows.length){root.append(node('p',label,'helper'));root.removeAttribute('tabindex');return;}
    root.tabIndex=0;root.setAttribute('role','region');root.setAttribute('aria-label',label);
    const table=node('table',undefined,'daily-table'),head=node('thead'),heading=node('tr'),body=node('tbody');
    headers.forEach(title=>{const th=node('th',title);th.scope='col';heading.append(th);});head.append(heading);
    rows.forEach(values=>{const tr=node('tr');values.forEach((value,index)=>{const cell=node(index===0?'th':'td',String(value));if(index===0)cell.scope='row';tr.append(cell);});body.append(tr);});
    table.append(head,body);root.append(table);
  }
  function render(state){
    const data=state.report;
    timeZone=data.timeZone||timeZone;
    const currency=/^[A-Z]{3}$/.test(data.currency)?data.currency:'NGN';
    const price=value=>{
      if(!Number.isSafeInteger(value)||value<0)return 'Unavailable';
      const minor=BigInt(value);return new Intl.NumberFormat('en-NG',{style:'currency',currency,minimumFractionDigits:2}).formatToParts(minor/100n).map(part=>part.type==='fraction'?String(minor%100n).padStart(2,'0'):part.value).join('');
    };
    const room=data.roomSummary,pay=data.payments,food=data.foodSummary;
    el('dailyMetrics').replaceChildren(metric('Available rooms',String(room.available)),metric('Reserved rooms',String(room.reserved)),metric('Payment holds',String(room.held)),metric('Room charges for this night',price(room.nightlyChargesMinor)),metric('Verified receipts · gross',price(pay.receiptsMinor)),metric('Internal POS sales',price(food.totalMinor)));
    el('dailyContext').textContent=new Intl.DateTimeFormat('en-GB',{dateStyle:'long',timeZone:'UTC'}).format(new Date(data.day+'T12:00:00Z'))+' · '+timeZone+' · '+room.arrivals+' arrivals · '+room.departures+' departures · '+room.total+' total rooms · '+room.unpublished+' unpublished';
    table('dailyRooms',['Room','Category','Booking','Housekeeping'],data.rooms.map(item=>[item.number,item.category,({available:'Available',reserved:'Reserved',held:'Payment hold',unpublished:'Not published'})[item.status]||item.status,item.condition]),'Room availability and housekeeping');
    table('dailyFood',['Menu item','Servings','Orders','Sales'],data.food.map(item=>[item.name,quantity(item.servings),String(item.orders),price(item.totalMinor)]),'No finalized food sales for this day.');
    const web=data.webFoodSummary;
    const webRoot=el('dailyWebFood');
    if(web&&['matchedCount','matchedGrossMinor','attendedCount','reviewCount'].every(k=>Number.isSafeInteger(web[k])&&web[k]>=0)&&web.attendedCount<=web.matchedCount){
      table('dailyWebFood',['Matched paid orders','Matched gross','Attended of matched','Requires review'],[[String(web.matchedCount),price(web.matchedGrossMinor),String(web.attendedCount),String(web.reviewCount)]],'Paid web dining records');
    }else{webRoot.replaceChildren(node('p','Web dining summary unavailable for this snapshot. Do not assume zero.','helper'));}
    table('dailyStock',['Item','Unit','Opening','Received','Food use','Waste','Other changes','Closing'],data.stock.map(item=>[item.name+(item.active&&item.lowStock?' · low stock':''),item.unit,quantity(item.opening),quantity(item.received),quantity(item.foodUsed),quantity(item.waste),quantity(item.adjustments),quantity(item.closing)]),'No stock items have been recorded.');
    const notes=[pay.verifiedCount+' verified receipt'+(pay.verifiedCount===1?'':'s')+'; '+food.finalizedOrders+' finalized food order'+(food.finalizedOrders===1?'':'s')+'. Charges by stay night; receipts by payment date.'];
    if(food.openOrders)notes.push(food.openOrders+' food orders remain open.');
    if(pay.unverifiedCount)notes.push(pay.unverifiedCount+' payment records are unverified or failed.');
    if(pay.otherCurrencyCount)notes.push(pay.otherCurrencyCount+' receipts use another currency and are excluded from the '+currency+' total.');
    if(!food.menuItems)notes.push('No menu items have been recorded.');
    msg('dailyStatus',notes.join(' '),!pay.unverifiedCount&&!pay.otherCurrencyCount);
    closeState=state;
    closeForm.hidden=!!state.closedAt||data.day>=data.today;
    closeExport.hidden=!state.closedAt;
    el('dailyCloseStatus').textContent=state.closedAt
      ?'Closed '+new Intl.DateTimeFormat('en-GB',{dateStyle:'medium',timeStyle:'short',timeZone}).format(new Date(state.closedAt))+'. Review note: '+state.note
      :closeForm.hidden?'Close after the hotel day ends.':'Review totals and add a close note.';
    el('dailyCloseDrift').textContent=state.closedAt?(state.currentReportChanged===true?'Current operational records differ from this closed snapshot. Investigate changes in the live ledger; the original close remains unchanged.':state.currentReportChanged===false?'Current report matches the archived snapshot.':'Comparison with current records unavailable. This is an archived snapshot.') :'';
    const trend=el('revenueChart').closest('section');
    trend.hidden=!!state.closedAt;
    if(trend.hidden)window.HotelAdminCharts?.clear();
    else window.HotelAdminCharts?.trend(data.day);
    target.hidden=false;
  }
  async function load(force=false){
    if(!['owner','manager'].includes(currentRole)||!session)return;
    if(!input.value)input.value=today();
    const day=input.value;
    if(!validDay(day)){msg('dailyStatus','Choose a valid date between 2000 and 2100.');return;}
    if(!force&&day===loadedDay&&Date.now()-loadedAt<15000)return;
    const index=++requestIndex,user=identity?.id;
    target.hidden=true;closeState=null;closeNote.value='';msg('dailyStatus','Loading daily records…',true);
    const controls=[...form.querySelectorAll('input,button')];controls.forEach(control=>control.disabled=true);
    try{
      const response=await operations('daily_close_state',{p_property:config.propertyId,p_day:day});
      if(index!==requestIndex||!session||identity?.id!==user||!['owner','manager'].includes(currentRole))return;
      const state=response.data,data=state?.report;
      if(!data||data.day!==day||!Array.isArray(data.rooms)||!Array.isArray(data.food)||!Array.isArray(data.stock)||!data.roomSummary||!data.payments||!data.foodSummary)throw Error('Daily records are temporarily unavailable.');
      render(state);loadedDay=day;loadedAt=Date.now();
    }catch(error){if(index===requestIndex&&session)msg('dailyStatus',error.message||'Could not load daily records.');}
    finally{controls.forEach(control=>control.disabled=false);}
  }
  form.addEventListener('submit',event=>{event.preventDefault();if(form.reportValidity())void load(true);});
  closeForm.addEventListener('submit',async event=>{
    event.preventDefault();
    const state=closeState,note=closeNote.value.trim(),index=requestIndex;
    if(!state||state.closedAt||state.report.day!==input.value||!session)return;
    if(note.length<10){el('dailyCloseStatus').textContent='Enter a review note of at least 10 characters.';closeNote.focus();return;}
    const submit=closeForm.querySelector('button');
    if(submit.disabled)return;
    submit.disabled=true;el('dailyCloseStatus').textContent='Recording the day close…';
    try{
      const response=await operations('record_daily_close',{p_property:config.propertyId,p_day:state.report.day,p_fingerprint:state.fingerprint,p_note:note});
      if(index!==requestIndex||!session)return;
      const saved=response.data;
      if(saved?.report?.day!==state.report.day||!Number.isFinite(Date.parse(saved.closedAt)))throw Error('Close outcome unavailable. Reload this day before trying again.');
      render(saved);
      closeExport.focus();
    }catch(error){if(index===requestIndex&&session){el('dailyCloseStatus').textContent='Close outcome not confirmed. Reload the day before trying again.';closeForm.hidden=true;const retry=node('button','Reload day to verify close','button outline');retry.type='button';retry.addEventListener('click',()=>void load(true));el('dailyCloseStatus').append(' ',retry);}}
    finally{submit.disabled=false;}
  });
  closeExport.addEventListener('click',()=>{
    if(!closeState?.closedAt||closeState.report.day!==input.value)return;
    const {report,closedAt}=closeState,{roomSummary:rooms,payments,foodSummary:food}=report;
    const rows=[['Business day',report.day],['Hotel time zone',report.timeZone],['Currency',report.currency],['Closed at (UTC)',closedAt],
      ['Rooms reserved',rooms.reserved],['Arrivals',rooms.arrivals],['Departures',rooms.departures],
      ['Nightly room charges (minor units)',rooms.nightlyChargesMinor],['Verified gross receipts (minor units)',payments.receiptsMinor],
      ['Verified receipts',payments.verifiedCount],['Unverified or failed records',payments.unverifiedCount],['Other-currency receipts',payments.otherCurrencyCount],
      ['Finalized internal POS sales (minor units)',food.totalMinor],['Open internal food orders',food.openOrders],
      ['Web dining matched gross (minor units)',report.webFoodSummary?.matchedGrossMinor??'Unavailable'],['Web dining matched orders',report.webFoodSummary?.matchedCount??'Unavailable'],['Web dining attended',report.webFoodSummary?.attendedCount??'Unavailable'],['Web dining needs review',report.webFoodSummary?.reviewCount??'Unavailable'],['Current report differs from snapshot',closeState.currentReportChanged===true?'Yes':closeState.currentReportChanged===false?'No':'Not checked']];
    const csv=rows.map(row=>row.map(field=>'"'+String(field).replaceAll('"','""')+'"').join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv+'\r\n'],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='hotel-day-close-'+report.day+'.csv';link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  function move(days){
    const base=validDay(input.value)?input.value:today();
    const date=new Date(base+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+days);
    const next=date.toISOString().slice(0,10);if(!validDay(next))return;
    input.value=next;void load(true);
  }
  el('dailyPrevious').addEventListener('click',()=>move(-1));el('dailyNext').addEventListener('click',()=>move(1));
  window.HotelDailyRecords=Object.freeze({load,clear});
})();
