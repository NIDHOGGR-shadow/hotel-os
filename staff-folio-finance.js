/* Read-only folio reconciliation. Existing room/food totals are unchanged. */
'use strict';(()=>{
const $=id=>document.getElementById(id),root=$('folioFinance');
if(!root)return;
const refresh=$('folioFinanceRefresh'),form=$('folioFinanceForm'),input=$('folioFinanceReference'),status=$('folioFinanceStatus'),list=$('folioFinanceRecords');
const REF=/^folio-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const roles=['owner','manager','accountant'],states={pending:'Pending',initialized:'Initialized',manual_review:'Needs review',verified:'Recorded verified',expired:'Expired'};
const currentStates={unavailable:'Current provider verification unavailable',verified_current:'Current capture and financial posting verified',manual_review:'Needs financial review',expired:'Provider session expired',pending:'Provider payment pending'};
const ledgerStates={historical_match:'Historical ledger match',conflict:'Ledger conflict',missing:'Ledger missing',matched:'Current ledger matched'};
let scope=null,generation=0,task=null;
function clear(){generation++;task?.abort();task=null;scope=null;root.hidden=true;status.textContent='';list.replaceChildren();input.value='';refresh.disabled=false;form.querySelector('button').disabled=false;}
function open(ctx){clear();if(!ctx||!roles.includes(ctx.role)||typeof ctx.token!=='function'||typeof ctx.current!=='function'||!ctx.current())return;scope=ctx;root.hidden=false;}
const valid=r=>r&&typeof r.reference==='string'&&REF.test(r.reference)&&r.currency==='NGN'&&Number.isSafeInteger(r.amountMinor)&&r.amountMinor>0&&r.paymentProvider==='stripe'&&Object.hasOwn(states,r.status)&&typeof r.recoveryRequired==='boolean';
const money=n=>new Intl.NumberFormat('en-NG',{style:'currency',currency:'NGN'}).format(n/100);
function row(r,detail){const li=document.createElement('li');li.textContent=r.reference+' · '+money(r.amountMinor)+' · '+states[r.status]+(detail?' · '+currentStates[r.currentState]+' · '+ledgerStates[r.ledgerState]:' · Recorded state only');return li;}
async function read(reference=null){
 if(!scope?.current()||task)return;
 if(reference!==null&&!REF.test(reference)){status.textContent='Enter an exact folio payment reference.';return;}
 const s=scope,g=generation,c=new AbortController();task=c;
 const button=form.querySelector('button');refresh.disabled=true;button.disabled=true;list.replaceChildren();status.textContent='Checking folio records…';
 const current=()=>scope===s&&generation===g&&s.current()&&!c.signal.aborted;
 const timer=setTimeout(()=>c.abort(),45000);
 try{
  const token=await s.token();if(!current())return;if(!token)throw Error('Sign in');
  const r=await fetch('/api/admin-reconciliation?service=folio-payment'+(reference?'&reference='+encodeURIComponent(reference):''),{cache:'no-store',headers:{Authorization:'Bearer '+token},signal:c.signal}),d=await r.json();
  if(!current())return;if(!r.ok)throw Error('Unavailable');
  if(reference){if(!valid(d)||d.reference!==reference||!Object.hasOwn(currentStates,d.currentState)||!Object.hasOwn(ledgerStates,d.ledgerState))throw Error('Invalid status');list.replaceChildren(row(d,true));status.textContent='Payment check complete. This is not a bank settlement report.';}
  else{if(!d||d.basis!=='recorded_attempt_state'||typeof d.hasMore!=='boolean'||!Array.isArray(d.records)||d.records.length>100||d.records.some(r=>!valid(r))||new Set(d.records.map(r=>r.reference)).size!==d.records.length)throw Error('Invalid list');list.replaceChildren(...d.records.map(r=>row(r,false)));status.textContent=d.records.length?(d.hasMore?'Latest 100 attempts. Use an exact reference to check older payments.':'Recorded folio attempts loaded.'):'No recorded folio attempts.';}
 }catch{if(scope===s&&generation===g&&s.current()){list.replaceChildren();status.textContent='Folio records could not be verified. Try again or contact the property administrator.';}}
 finally{clearTimeout(timer);if(scope===s&&generation===g&&task===c){task=null;refresh.disabled=false;button.disabled=false;}}
}
refresh.addEventListener('click',()=>void read());form.addEventListener('submit',e=>{e.preventDefault();void read(input.value.trim());});window.addEventListener('pagehide',clear);
window.HotelFolioFinance={open,clear};
})();
