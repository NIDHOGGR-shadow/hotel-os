/* The paid dining queue uses authoritative, versioned operations. Payment
 * checks and final attendance stay in the existing receipt workspace. */
'use strict';(()=>{
const $=id=>document.getElementById(id),REF=/^food-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const ROLES=['owner','manager','restaurant','accountant'],OPERATORS=['owner','manager','restaurant'];
const stages={received:'Awaiting preparation',preparing:'Preparing',preparation_issue:'Preparation issue',ready:'Ready for handoff',in_progress:'Service in progress',exception:'Delivery issue',delivered:'Attended',review:'Needs review'};
const root=$('foodOrdersList'),status=$('foodOrdersStatus'),refresh=$('refreshFoodOrders'),lane=$('foodQueueLane'),search=$('foodQueueSearch'),filter=$('foodQueueStage'),previous=$('foodQueuePrevious'),next=$('foodQueueNext'),summary=$('foodQueueSummary');
if(!root||!status||!refresh||!lane||!search||!filter||!previous||!next||!summary)return;
let ctx=null,epoch=0,readId=0,controller=null,readTimer=null,records=[],cursor=null,nextCursor=null,history=[],loading=false,unavailable=false,members=[],membersAvailable=false,lockScope=null;
const locks=new Map();
const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e};
const say=text=>status.textContent=text;
const validTime=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const stage=x=>x.redeemedAt?'delivered':x.handoff_status==='delivered'||(x.handoff_status!=='waiting'&&x.preparation_status!=='ready')?'review':x.preparation_status==='exception'?'preparation_issue':x.handoff_status==='exception'?'exception':x.handoff_status==='in_progress'?'in_progress':x.preparation_status;
const valid=x=>x&&REF.test(x.reference||'')&&typeof x.item_name==='string'&&x.item_name.trim()&&Number.isSafeInteger(x.quantity)&&x.quantity>=1&&x.quantity<=20&&Number.isSafeInteger(x.amount_minor)&&x.amount_minor>0&&['room','table'].includes(x.delivery_kind)&&typeof x.delivery_label==='string'&&x.delivery_label.trim()&&validTime(x.paid_at)&&['received','preparing','exception','ready'].includes(x.preparation_status)&&['pending','deducted','not_tracked','legacy_review'].includes(x.inventory_status)&&['waiting','in_progress','exception','delivered'].includes(x.handoff_status)&&Number.isSafeInteger(x.handoff_version)&&x.handoff_version>=1&&x.handoff_version<2147483647&&(x.assigned_to===null||UUID.test(x.assigned_to||''))&&(x.redeemedAt===null||validTime(x.redeemedAt))&&['preparation_issue_note','handoff_issue_note'].every(k=>x[k]===undefined||(typeof x[k]==='string'&&x[k].length<=1000));
const needsInventoryReview=x=>x.inventory_status==='legacy_review'&&x.preparation_status!=='ready'&&x.handoff_status==='waiting'&&!x.redeemedAt;
const current=c=>ctx===c&&c.current();
const keyFor=c=>c.scope?[c.scope.epoch,c.scope.property,c.scope.user,c.scope.role].join(':'):null;
const locked=x=>locks.has(x.reference);
const canAct=x=>ctx?.mutate&&OPERATORS.includes(ctx.role)&&!['delivered','review'].includes(stage(x))&&(ctx.role!=='restaurant'||!x.assigned_to||x.assigned_to===ctx.scope?.user);
function setPaging(){previous.disabled=loading||history.length===0;next.disabled=loading||!nextCursor;refresh.disabled=false;lane.disabled=false;}
function card(x,c){
 const art=node('article',undefined,'food-queue-card');art.dataset.reference=x.reference;
 const state=stage(x),isLocked=locked(x),editable=canAct(x)&&!isLocked;
 const header=node('div',undefined,'food-queue-header'),title=node('div');title.append(node('h3',x.quantity+' × '+x.item_name),node('p',(x.delivery_kind==='room'?'Room ':'Table ')+x.delivery_label+' · '+new Date(x.paid_at).toLocaleString('en-NG'),'helper'));
 header.append(title,node('span',stages[state]||'Needs review','food-queue-stage'));art.append(header);
 const details=node('div',undefined,'food-queue-details');details.append(node('p','Recorded amount: '+new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(x.amount_minor/100)),node('p',x.assigned_to?(x.assigned_to===c.scope?.user?'Assigned to you':'Assigned staff ID: '+x.assigned_to):'Unassigned · shared restaurant queue'));art.append(details);
 if(x.redeemedAt)art.append(node('p','Attended at '+new Date(x.redeemedAt).toLocaleString('en-NG')+'. Do not serve again.','food-queue-note'));
 if(state==='review')art.append(node('p','The delivery record and receipt attendance do not agree. Verify the receipt or ask a manager.','food-queue-note'));
 if(state==='preparation_issue')art.append(node('p',x.preparation_issue_note||'Preparation issue recorded. Ask the team for details.','food-queue-note'));
 if(state==='exception')art.append(node('p',x.handoff_issue_note||'Delivery issue recorded. Ask the team for details.','food-queue-note'));
 if(x.inventory_status==='legacy_review')art.append(node('p',needsInventoryReview(x)?'Inventory review required before preparation. A manager must confirm the current recipe; stock will not be deducted until readiness.':'Historical inventory needs manual reconciliation. No automatic historical stock deduction is authorized.','food-queue-note'));
 if(x.inventory_status==='deducted')art.append(node('p','Ingredient stock recorded.','food-queue-note'));
 if(isLocked)art.append(node('p',locks.get(x.reference)==='pending'?'Saving this order…':'Previous action requires a fresh order read. Refresh before continuing.','food-queue-note'));
 const actions=node('div',undefined,'food-queue-actions');
 const add=(label,fn,enabled=true)=>{const b=node('button',label,'button outline');b.type='button';b.disabled=!enabled;b.onclick=fn;actions.append(b);return b};
 const change=(action,args,expected)=>mutate(c,x,action,args,expected);
 const prep=(p_status,p_note='')=>change('update_food_preparation',{p_status,p_note},p_status);
 const handoff=(p_status,p_note='')=>change('update_food_handoff',{p_status,p_note},p_status);
 const assign=p_assignee=>change('assign_food_order',{p_assignee},x.reference);
 // A queue row never independently authorizes a new fulfillment. The receipt
 // verification request checks the provider, current role and exact reference.
 add('Verify receipt',()=>{if(current(c))c.verify(x.reference)},!isLocked);
 if(editable&&needsInventoryReview(x)){
  if(['owner','manager'].includes(c.role)){
   const form=node('form',undefined,'food-queue-issue'),label=node('label','I have checked the current recipe and authorize its use for this historical unprepared order.');
   const check=node('input');check.type='checkbox';check.required=true;label.prepend(check);
   const submit=node('button','Confirm inventory review','button outline');submit.type='submit';submit.disabled=true;
   check.onchange=()=>{submit.disabled=!check.checked;};
   form.append(label,submit);form.onsubmit=e=>{e.preventDefault();if(!check.checked||!current(c)||locked(x))return;void change('review_food_inventory',{p_confirmed:true},['pending','not_tracked']);};art.append(form);
  }
 }else if(editable){
  if(c.role==='restaurant'){
   add(x.assigned_to?'Release assignment':'Assign to me',()=>assign(x.assigned_to?null:c.scope.user));
  }else if(membersAvailable){
   const label=node('label','Responsible staff');const select=node('select');select.setAttribute('aria-label','Responsible staff for '+x.reference);
   select.append(new Option('Unassigned',''));for(const member of members)select.append(new Option('Restaurant staff '+member.user_id,member.user_id));
   if(x.assigned_to&&!members.some(m=>m.user_id===x.assigned_to))select.append(new Option('Current assignee (not in active staff list)',x.assigned_to));
   select.value=x.assigned_to||'';label.append(select);const dispatch=node('button','Save assignment','button outline');dispatch.type='button';dispatch.onclick=()=>assign(select.value||null);const a=node('div',undefined,'food-queue-assignment');a.append(label,dispatch);art.append(a);
  }
  if(state==='received'||state==='preparation_issue')add(state==='received'?'Start preparing':'Resume preparation',()=>prep('preparing'));
  if(state==='preparing')add('Mark ready for handoff',()=>prep('ready'));
  if(state==='ready'||state==='exception')add(state==='exception'?'Resume handoff':x.delivery_kind==='room'?'Start room delivery':'Start table service',()=>handoff('in_progress'));
  if(state==='in_progress')add('Verify and record attendance',()=>{if(current(c))c.verify(x.reference)});
  if(['received','preparing','in_progress'].includes(state)){
   const form=node('form',undefined,'food-queue-issue');const lab=node('label',state==='in_progress'?'Delivery problem':'Unavailable item / preparation problem');const note=node('textarea');note.required=true;note.minLength=10;note.maxLength=1000;note.rows=2;note.placeholder='Explain the problem (10–1000 characters)';lab.append(note);const b=node('button','Report issue','button outline');b.type='submit';form.append(lab,b);
   form.onsubmit=e=>{e.preventDefault();if(!current(c)||locked(x))return;const text=note.value.trim();if(text.length<10||text.length>1000){say('Describe the issue in at least 10 characters.');note.focus();return;}void(state==='in_progress'?handoff('exception',text):prep('exception',text));};art.append(form);
  }
 }
 art.append(actions,node('p',x.reference,'food-queue-reference'));return art;
}
function render(){
 const c=ctx;if(!c||!current(c))return;
 const q=search.value.trim().toLowerCase(),f=filter.value;
 const visible=records.filter(x=>(f==='all'||stage(x)===f)&&(!q||[x.reference,x.item_name,x.delivery_kind,x.delivery_label,x.assigned_to].some(v=>String(v||'').toLowerCase().includes(q))));
 root.replaceChildren(...visible.map(x=>card(x,c)));
 if(!visible.length&&!loading)root.append(node('p',unavailable?'Queue could not be checked. Refresh orders to recover.':records.length?'No orders match the current page filters.':'No orders in this page.','helper'));
 const counts=Object.keys(stages).map(k=>[k,records.filter(x=>stage(x)===k).length]).filter(([,n])=>n);
 summary.textContent=records.length?visible.length+' of '+records.length+' orders on this page · '+counts.map(([k,n])=>stages[k]+': '+n).join(' · '):'';
 setPaging();
}
async function loadPage({reset=false,notice=''}={}){
 const c=ctx;if(!c||!current(c))return;
 if(reset){cursor=null;history=[];}const ticket=++readId,run=epoch;controller?.abort();clearTimeout(readTimer);const abort=new AbortController();controller=abort;
 const live=()=>current(c)&&run===epoch&&ticket===readId&&!abort.signal.aborted;
 // Only an authoritative read initiated after a write completed may clear its lock.
 const recoverable=new Set([...locks].filter(([,phase])=>phase==='refresh').map(([ref])=>ref));
 loading=true;unavailable=false;records=[];nextCursor=null;root.setAttribute('aria-busy','true');root.replaceChildren();summary.textContent='';say(notice+(notice?' ':'')+'Loading '+(lane.value==='active'?'active':'completed')+' orders…');setPaging();
 const deadline=setTimeout(()=>{
  if(!live())return;
  readId++;abort.abort();controller=null;readTimer=null;loading=false;unavailable=true;records=[];nextCursor=null;
  root.setAttribute('aria-busy','false');say('Order check timed out. Refresh before taking any action.');render();
 },15000);readTimer=deadline;
 try{
  const credential=await c.token();if(!live())return;if(!credential)throw Error('Sign in again.');
  const query=new URLSearchParams({service:'food-orders',lane:lane.value});if(cursor)query.set('cursor',cursor);
  const r=await fetch('/api/admin-reconciliation?'+query,{headers:{Authorization:'Bearer '+credential},cache:'no-store',signal:abort.signal});const d=await r.json();if(!live())return;
  if(!r.ok)throw Error(r.status===401?'Sign in again.':r.status===403?'Your role cannot view this queue.':'The hotel could not return the current orders.');
  if(!d||!UUID.test(d.propertyId||'')||!UUID.test(d.actorId||'')||!ROLES.includes(d.role)||d.lane!==lane.value||(c.scope&&(d.propertyId!==c.scope.property||d.actorId!==c.scope.user||d.role!==c.scope.role))||!Array.isArray(d.orders)||d.orders.length>50||(d.nextCursor!==null&&(typeof d.nextCursor!=='string'||! /^[A-Za-z0-9_-]{1,256}$/.test(d.nextCursor)||!d.orders.length)))throw Error('Queue response could not be verified.');
  const seen=new Set();for(const x of d.orders){if(!valid(x)||seen.has(x.reference)||(lane.value==='active'&&x.handoff_status==='delivered'&&!x.redeemedAt)||(lane.value==='history'&&x.handoff_status!=='delivered'))throw Error('Queue contains inconsistent records.');seen.add(x.reference);}
  for(const ref of recoverable)if(seen.has(ref)&&locks.get(ref)==='refresh')locks.delete(ref);
  records=d.orders;nextCursor=d.nextCursor;
  say((notice?notice+' ':'')+'Page '+(history.length+1)+'. '+(nextCursor?'More orders are available.':'End of this queue.')+' Search and stage filters apply to this page.');
 }catch(error){if(live()){unavailable=true;records=[];nextCursor=null;say('Orders unavailable. '+(error.message||'')+' Refresh to recover; no action can be taken from an unavailable queue.');}}
 finally{clearTimeout(deadline);if(live()){loading=false;controller=null;readTimer=null;root.setAttribute('aria-busy','false');render();}}
}
async function mutate(c,x,action,args,expected){
 if(!current(c)||!canAct(x)||locked(x)||!records.includes(x))return;
 const scopeKey=keyFor(c);locks.set(x.reference,'pending');render();
 let notice;
 try{
  const result=await c.mutate(action,{p_property:c.scope.property,p_reference:x.reference,p_version:x.handoff_version,...args});
  if(Array.isArray(expected)?!expected.includes(result?.data):result?.data!==expected)throw Error('Operation acknowledgement could not be verified');
  notice='Order update acknowledged.';
 }catch(error){notice='Order update not confirmed. Refresh the same order before retrying. '+(error.message||'');}
 finally{
  if(lockScope===scopeKey)locks.set(x.reference,'refresh');
  if(current(c))await loadPage({notice});
 }
}
async function loadMembers(c){
 if(!c.members||!['owner','manager'].includes(c.role))return;
 try{const result=await c.members();if(!current(c))return;const seen=new Set();if(!Array.isArray(result.data))throw Error('Staff unavailable');members=result.data.filter(m=>m.property_id===c.scope.property&&m.role==='restaurant'&&m.active===true&&UUID.test(m.user_id||'')&&!seen.has(m.user_id)&&seen.add(m.user_id));membersAvailable=true;render();}
 catch{if(current(c)){members=[];membersAvailable=false;render();}}
}
function clear(){epoch++;readId++;controller?.abort();clearTimeout(readTimer);readTimer=null;controller=null;ctx=null;records=[];members=[];membersAvailable=false;cursor=null;nextCursor=null;history=[];loading=false;unavailable=false;root.replaceChildren();summary.textContent='';say('');root.removeAttribute('aria-busy');setPaging();}
function open(c){clear();const nextScope=keyFor(c);if(lockScope!==nextScope){locks.clear();lockScope=nextScope;}ctx=c;lane.value='active';filter.value='all';search.value='';void loadPage({reset:true});void loadMembers(c);}
refresh.onclick=()=>void loadPage({reset:true});lane.onchange=()=>{search.value='';filter.value='all';void loadPage({reset:true});};search.oninput=filter.onchange=render;
next.onclick=()=>{if(loading||!nextCursor)return;history.push(cursor);cursor=nextCursor;void loadPage();};previous.onclick=()=>{if(loading||!history.length)return;cursor=history.pop();void loadPage();};
window.HotelFoodQueue={open,clear,refresh:()=>loadPage({reset:true})};
})();
