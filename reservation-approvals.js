(() => {
'use strict';
const roles=new Set(['owner','manager','front_desk']);
const canDecide=role=>role==='owner'||role==='manager';
const mounts=new Map();
const kindLabels={cancel:'Cancellation',reschedule:'Change dates',no_show:'No-show'};
const stateLabels={pending:'Awaiting hotel decision',executed:'Approved and applied',declined:'Declined',expired:'Expired',review_required:'Additional review required',executing:'Processing'};
const money=(minor,currency='NGN')=>Number.isSafeInteger(minor)?new Intl.NumberFormat('en-NG',{style:'currency',currency}).format(minor/100):'Not verified';
const localDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&!Number.isNaN(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const timeLabel=value=>{const date=new Date(value);return Number.isFinite(date.valueOf())?date.toLocaleString('en-NG',{timeZone:'Africa/Lagos',dateStyle:'medium',timeStyle:'short'})+' WAT':'Deadline unavailable'};
function e(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n}
function button(text,cls='button outline'){const b=e('button',text,cls);b.type='button';return b}
function status(){const n=e('p','','form-message');n.setAttribute('role','status');n.setAttribute('aria-live','polite');return n}
function field(text,input){const label=e('label',text);label.append(input);return label}
function input(type,props={}){const n=e('input');n.type=type;Object.assign(n,props);return n}
function textarea(){const n=e('textarea');n.required=true;n.minLength=10;n.maxLength=1000;n.rows=3;return n}
function select(options){const n=e('select');for(const [value,label] of options){const op=e('option',label);op.value=value;n.append(op)}return n}
function integer(value,min,max){if(!/^\d+$/.test(String(value)))return null;const n=Number(value);return Number.isSafeInteger(n)&&n>=min&&n<=max?n:null}
function exactBps(value){if(!/^\d+(?:\.\d{1,2})?$/.test(String(value)))return null;const [a,b='']=String(value).split('.');const result=Number(a)*100+Number(b.padEnd(2,'0'));return Number.isSafeInteger(result)&&result>=0&&result<=10000?result:null}
function current(ctx){return roles.has(ctx?.role)&&typeof ctx?.request==='function'&&ctx.isCurrent?.()===true}
function requestForm(item,ctx){
 const box=e('details',undefined,'reservation-close reservation-change-form');
 box.append(e('summary','Request cancellation, date change or no-show'));
 if(!current(ctx)||item?.status!=='confirmed'||item.property_id!==ctx.property){
  box.append(e('p','This reservation is not available for change.','helper'));return box;
 }
 box.append(e('p','Record the guest’s or hotel’s request. Only management can decide. The original stay remains confirmed until an approved change is applied.','helper'));
 const form=e('form'),kind=select(Object.entries(kindLabels)),start=input('date'),end=input('date'),reason=textarea(),dateFields=e('div',undefined,'approval-fields'),message=status(),submit=button('Submit for hotel review','button');
 submit.type='submit';dateFields.append(field('Replacement check-in',start),field('Replacement check-out',end));
 form.append(field('Request type',kind),dateFields,field('Reason and contact outcome',reason),submit,message);box.append(form);
 kind.value='cancel';
 function sync(){const isChange=kind.value==='reschedule';dateFields.hidden=!isChange;start.required=isChange;end.required=isChange;if(!isChange){start.value='';end.value='';}}
 kind.addEventListener('change',sync);sync();
 let attempt=null,busy=false;
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!current(ctx))return;
  const why=reason.value.trim(),type=kind.value;
  if(!Object.hasOwn(kindLabels,type)||why.length<10||why.length>1000){message.textContent='Choose a request type and record a reason of 10–1000 characters.';return;}
  const a=type==='reschedule'?start.value:null,b=type==='reschedule'?end.value:null;
  if(type==='reschedule'&&(!localDate(a)||!localDate(b)||b<=a||(Date.parse(b)-Date.parse(a))/86400000>30)){message.textContent='Choose valid replacement dates, up to 30 nights.';return;}
  const draft={p_property:ctx.property,p_reservation:item.id,p_kind:type,p_reason:why,p_replacement_check_in:a,p_replacement_check_out:b},fingerprint=JSON.stringify(draft);
  if(attempt&&attempt.fingerprint!==fingerprint){message.textContent='An earlier submission may exist. Refresh the reservation approval queue before changing the request.';return;}
  if(!attempt)attempt={fingerprint,id:crypto.randomUUID()};
  if(!window.confirm('Submit for management review? This does not cancel or change the reservation and does not authorize a refund.'))return;
  busy=true;for(const control of [kind,start,end,reason,submit])control.disabled=true;message.textContent='Submitting request…';
  try{
   const result=await ctx.request('request_reservation_change',{...draft,p_request_key:attempt.id});
   if(!current(ctx))return;
   if(result?.data!==attempt.id)throw Error('Request acknowledgement unavailable. Refresh the queue before starting a new request.');
   message.textContent='Request recorded. Awaiting hotel decision. No booking or payment changed.';
   attempt=null;submit.textContent='Request recorded';await ctx.refresh?.();return;
  }catch(error){if(current(ctx))message.textContent=(error.message||'Could not verify submission')+' Refresh the queue or retry the same request.';}
  finally{busy=false;if(current(ctx)){for(const control of [kind,start,end,reason,submit])control.disabled=false;}}
 });
 return box;
}
function policyPanel(policy,ctx,root){
 const panel=e('section');panel.append(e('h3','Reservation rules'));
 if(policy){
  panel.append(e('p','Published version '+policy.version+' · Arrival '+String(policy.arrival_time).slice(0,5)+' local time · Cancellation notice '+policy.cancellation_notice_minutes+' min · Reschedule notice '+policy.reschedule_notice_minutes+' min · Review target '+policy.response_minutes+' min · Booked-price refund estimate '+(policy.cancellation_refund_bps/100)+'%.','approval-details'));
 }else panel.append(e('p','No policy published. Requests cannot use automatic eligibility until the hotel has approved its rules. Existing reservations without a recorded snapshot require manual review.','helper'));
 panel.append(e('p','New policies apply only to new bookings. A policy estimate is not proof that money is owed or that a refund has been sent.','helper'));
 if(ctx.role!=='owner')return panel;
 const form=e('form',undefined,'approval-policy-form'),fields=e('div',undefined,'approval-fields');
 const arrival=input('time',{required:true,value:policy?String(policy.arrival_time).slice(0,5):''});
 const cancel=input('number',{min:0,max:525600,step:1,required:true,value:policy?String(policy.cancellation_notice_minutes):''});
 const reschedule=input('number',{min:0,max:525600,step:1,required:true,value:policy?String(policy.reschedule_notice_minutes):''});
 const response=input('number',{min:1,max:10080,step:1,required:true,value:policy?String(policy.response_minutes):''});
 const refund=input('number',{min:0,max:100,step:'0.01',required:true,value:policy?String(policy.cancellation_refund_bps/100):''});
 const message=status(),submit=button('Publish new policy version','button');submit.type='submit';
 for(const [label,control] of [['Scheduled check-in time',arrival],['Cancellation notice (minutes)',cancel],['Reschedule notice (minutes)',reschedule],['Review response deadline (minutes)',response],['Cancellation refund estimate (%)',refund]])fields.append(field(label,control));
 form.append(fields,submit,message);panel.append(form);
 let busy=false;
 form.addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!current(ctx)||ctx.role!=='owner')return;
  const c=integer(cancel.value,0,525600),r=integer(reschedule.value,0,525600),deadline=integer(response.value,1,10080),bps=exactBps(refund.value);
  if(!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(arrival.value)||[c,r,deadline,bps].some(x=>x===null)){message.textContent='Provide every rule, within the indicated limits.';return;}
  if(!window.confirm('Publish these rules for future reservations? Earlier bookings keep their original policy.'))return;
  busy=true;submit.disabled=true;message.textContent='Publishing…';
  try{
   const expected=policy?.version??0;
   const result=await ctx.request('publish_reservation_policy',{p_property:ctx.property,p_expected_version:expected,p_arrival_time:arrival.value,p_cancellation_notice_minutes:c,p_reschedule_notice_minutes:r,p_response_minutes:deadline,p_cancellation_refund_bps:bps});
   if(!current(ctx))return;
   if(result?.data!==expected+1)throw Error('Publication result could not be verified.');
   await load(root,ctx);
  }catch(error){if(current(ctx))message.textContent=(error.message||'Policy unavailable')+' Refresh the current version before retrying.';}
  finally{busy=false;submit.disabled=false;}
 });
 return panel;
}
function requestRow(record,ctx,root){
 const card=e('article',undefined,'admin-record approval-row');
 card.append(e('h3',(kindLabels[record.kind]||'Reservation change')+' · '+String(record.id).slice(0,8)),
  e('p',stateLabels[record.status]||'Unknown state','reservation-meta'),
  e('p','Reservation '+String(record.reservation_id).slice(0,8)+' · Original '+record.original_check_in+' → '+record.original_check_out+' · '+money(record.original_total_minor,record.currency),'approval-details'),
  e('p','Original policy v'+record.policy_version+' · Decision deadline '+timeLabel(record.expires_at),'approval-details'),
  e('p',record.reason,'approval-details'));
 if(record.requested_by===null)card.append(e('p','Requested by guest from verified checkout','approval-details'));
 if(record.kind==='reschedule'){
  card.append(e('p','Proposed '+record.replacement_check_in+' → '+record.replacement_check_out+' · Quoted total '+money(record.replacement_total_minor,record.currency)+'. Price differences require separate financial review.','approval-details'));
  if(record.requested_by===null){
   const consented=Number.isSafeInteger(record.guest_consented_replacement_total_minor)&&
    record.guest_consented_replacement_total_minor===record.replacement_total_minor&&
    typeof record.guest_price_consented_at==='string'&&Number.isFinite(Date.parse(record.guest_price_consented_at));
   card.append(e('p',consented?'Guest accepted this exact quoted total on '+timeLabel(record.guest_price_consented_at)+'. Hotel approval and availability checks still apply.':'Guest price consent is missing or does not match this quote. This request cannot be applied.',consented?'approval-details':'helper'));
  }
 }
 if(record.kind==='cancel')card.append(e('p','Booked-price refund estimate '+money(record.refund_estimate_minor,record.currency)+'; not a refund authorization.','approval-details'));
 if(record.financial_review_required)card.append(e('p','Financial review required. No money is moved by a reservation decision.','helper'));
 if(record.outcome_reason)card.append(e('p',record.outcome_reason,'approval-details'));
 if(record.decision_note)card.append(e('p','Hotel note: '+record.decision_note,'approval-details'));
 if(record.status!=='pending'||!canDecide(ctx.role))return card;
 const form=e('div',undefined,'approval-decision-form'),note=textarea(),message=status(),actions=e('div',undefined,'approval-actions');
 const approve=button('Approve and apply','button'),decline=button('Decline request');
 let busy=false;
 async function decide(approved){
  if(busy||!current(ctx)||!canDecide(ctx.role))return;
  const n=note.value.trim();
  if(n.length<10||n.length>1000){message.textContent='Record the management decision reason (10–1000 characters).';note.focus();return;}
  if(!window.confirm(approved?'Approve this exact request? Inventory and price will be checked again. This does not send a refund.':'Decline this request and preserve the original reservation?'))return;
  busy=true;approve.disabled=decline.disabled=note.disabled=true;message.textContent='Recording decision…';
  try{
   const result=await ctx.request('decide_reservation_change',{p_property:ctx.property,p_request:record.id,p_approve:approved,p_note:n});
   if(!current(ctx))return;
   if(!['executed','declined','expired','review_required'].includes(result?.data))throw Error('Decision result could not be verified.');
   message.textContent=stateLabels[result.data]+'. No refund has been dispatched.';
   await ctx.refresh?.();await load(root,ctx);
  }catch(error){if(current(ctx))message.textContent=(error.message||'Unable to verify decision')+' Refresh request status before retrying.';}
  finally{busy=false;approve.disabled=decline.disabled=note.disabled=false;}
 }
 approve.addEventListener('click',()=>void decide(true));decline.addEventListener('click',()=>void decide(false));
 actions.append(approve,decline);form.append(field('Decision reason',note),actions,message);card.append(form);return card;
}
async function load(root,ctx){
 if(!root||!current(ctx))return;
 const generation=(mounts.get(root)||0)+1;mounts.set(root,generation);
 const active=()=>current(ctx)&&mounts.get(root)===generation;
 const heading=e('div',undefined,'section-caption'),intro=e('div'),refresh=button('Refresh requests');
 intro.append(e('span','RESERVATION CONTROL','eyebrow'),e('h2','Hotel approval queue'));heading.append(intro,refresh);
 const message=status();message.textContent='Loading reservation rules and requests…';
 root.replaceChildren(heading,message);
 refresh.addEventListener('click',()=>void load(root,ctx));
 try{
  const [policies,pending,history]=await Promise.all([
   ctx.request('reservation_change_policies'),
   ctx.request('reservation_change_requests',undefined,{state:'pending'}),
   ctx.request('reservation_change_requests')
  ]);
  if(!active())return;
  if(![policies,pending,history].every(result=>Array.isArray(result?.data)))throw Error('Approval records unavailable.');
  const all=[...policies.data,...pending.data,...history.data];
  if(all.some(record=>record?.property_id!==ctx.property))throw Error('Invalid property scope.');
  const currentPolicy=policies.data[0]??null;
  root.append(policyPanel(currentPolicy,ctx,root));
  root.append(e('h3','Awaiting review'));
  if(!pending.data.length)root.append(e('p','No pending requests.','helper'));
  for(const record of pending.data)root.append(requestRow(record,ctx,root));
  const recent=e('section',undefined,'approval-history');recent.append(e('h3','Recent decisions'));
  const historical=history.data.filter(record=>record.status!=='pending');
  if(!historical.length)recent.append(e('p','No recorded decisions.','helper'));
  for(const record of historical)recent.append(requestRow(record,ctx,root));
  root.append(recent);
  message.textContent=pending.data.length+' pending request(s). Showing up to 100 pending and 100 recent records.'+(pending.data.length===100?' More pending records may exist.':'');
 }catch(error){if(active())message.textContent=error.message||'Approval workspace unavailable. No decisions have been assumed.';}
}
function clear(){for(const root of mounts.keys())root.replaceChildren();mounts.clear();}
window.HotelReservationApprovals={requestForm,load,clear};
})();
