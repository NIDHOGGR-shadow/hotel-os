(() => {
'use strict';
const $=id=>document.getElementById(id);
const KEY='hotel_os_finance_session_v1';
let session=null,report=null,view='all';
const money=(n,currency='NGN')=>new Intl.NumberFormat('en-NG',{style:'currency',currency,minimumFractionDigits:2}).format(n/100);
function msg(id,text){$(id).textContent=text}
function safeSession(){
 try{
  const raw=JSON.parse(sessionStorage.getItem(KEY)||'null');
  if(raw&&typeof raw.token==='string'&&raw.token.length>30&&Number.isFinite(raw.expiresAt)&&raw.expiresAt>Date.now()+15000)return raw;
 }catch{}
 return null;
}
function saveSession(accessToken,expiresIn){
 session={token:accessToken,expiresAt:Date.now()+Math.min(3600,Number(expiresIn)||3600)*1000};
 try{sessionStorage.setItem(KEY,JSON.stringify(session))}catch{}
}
function logout(){
 session=null;report=null;try{sessionStorage.removeItem(KEY)}catch{}
 $('staffReport').hidden=true;$('staffLogin').hidden=false;$('signOut').hidden=true;
 $('password').value='';msg('loginMessage','');
}
function statusName(value){
 return ({reconciled:'Historical ledger match',amount_mismatch:'Amount mismatch',paid_needs_review:'Paid; booking needs review',
  missing_charge_record:'Payment ledger missing',sandbox_only:'Sandbox · no real income',payment_environment_unknown:'Payment mode unknown',invalid_charge_identity:'Invalid charge identity',awaiting_payment:'Awaiting payment',failed:'Failed',expired:'Expired'})[value]||'Needs review';
}
function isException(r){return ['amount_mismatch','paid_needs_review','missing_charge_record','payment_environment_unknown','invalid_charge_identity'].includes(r.reconciliation)}
function cell(value,klass){
 const td=document.createElement('td');td.textContent=String(value??'—');if(klass)td.className=klass;return td;
}
function addCurrentAudit(cell,record){
 const note=document.createElement('p');note.setAttribute('role','status');note.setAttribute('aria-live','polite');
 const button=document.createElement('button');button.type='button';button.className='button outline';button.textContent='Audit current payment';
 const snapshot=report;
 button.addEventListener('click',async()=>{
  if(button.disabled||report!==snapshot)return;
  button.disabled=true;note.textContent='Checking Paystack, refunds and disputes…';
  try{
   const token=session?.token;
   if(typeof token!=='string'||!token)throw Error('Sign in again to audit this payment.');
   const response=await fetch('/api/admin-reconciliation?service=payment-audit&reference='+encodeURIComponent(record.reference),{headers:{Authorization:'Bearer '+token},cache:'no-store'});
   const data=await response.json();
   if(report!==snapshot||!note.isConnected)return;
   if(!response.ok||data.reference!==record.reference)throw Error(data.error||'Audit could not be verified.');
   const states={verified_current:'Currently verified; no recorded adjustments',pending:'Payment pending',failed:'Payment unsuccessful',reversed:'Payment reversed',refund_pending:'Refund in progress',refunded:'Refund recorded',disputed:'Dispute requires review',review:'Payment needs staff review',sandbox_only:'Test payment only',unavailable:'Current evidence unavailable'};
   const parts=[states[data.state]||'Needs review'];
   if(data.refunds&&Number.isSafeInteger(data.refunds.processedMinor))parts.push('Processed refunds: '+money(data.refunds.processedMinor,data.currency));
   if(data.refunds&&Number.isSafeInteger(data.refunds.pendingMinor)&&data.refunds.pendingMinor>0)parts.push('Pending refunds: '+money(data.refunds.pendingMinor,data.currency));
   if(data.disputes&&Number.isSafeInteger(data.disputes.count)&&data.disputes.count>0)parts.push('Disputes: '+data.disputes.count);
   if(Number.isSafeInteger(data.remainingAfterRefundsMinor))parts.push('After refunds, before fees: '+money(data.remainingAfterRefundsMinor,data.currency));
   if(!data.adjustmentsComplete)parts.push('Adjustment history not confirmed complete');
   note.textContent=parts.join(' · ');
  }catch(error){if(report===snapshot&&note.isConnected)note.textContent=error.message||'Current audit unavailable. Do not assume settlement.';}
  finally{button.disabled=false;}
 });
 cell.append(document.createElement('br'),button,note);
}
function render(){
 const rows=report?.records||[];
 const shown=view==='exceptions'?rows.filter(isException):rows;
 $('reportRows').replaceChildren();
 if(!shown.length){
  const tr=document.createElement('tr'),td=cell(view==='exceptions'?'No exceptions found.':'No recorded checkouts yet.');
  td.colSpan=6;tr.append(td);$('reportRows').append(tr);
 }
 for(const r of shown){
  const tr=document.createElement('tr');
  const ref=cell(r.reference,'reference');
  const amount=cell(money(r.amountMinor,r.currency));
  const booking=cell((r.kind==='food'?'Food · ':'Room · ')+r.status);
  const payment=cell(r.paidAt?'Recorded':'Not recorded');
  const recon=cell(statusName(r.reconciliation));
  const pill=recon.textContent;recon.textContent='';
  const sp=document.createElement('span');sp.textContent=pill;
  sp.className='state '+(r.reconciliation==='reconciled'?'ok':isException(r)?'review':'');
  recon.append(sp);
  addCurrentAudit(recon,r);
  const date=cell(r.createdAt?new Date(r.createdAt).toLocaleDateString('en-NG'):'—');
  tr.append(ref,amount,booking,payment,recon,date);$('reportRows').append(tr);
 }
 $('reconciled').textContent=report.summary.reconciledCount;
 $('total').textContent=money(report.summary.reconciledMinor)+(report.summary.reconciledUsdMinor?' · '+money(report.summary.reconciledUsdMinor,'USD'):'');
 $('attention').textContent=report.summary.attentionCount;
 $('allTab').setAttribute('aria-selected',String(view==='all'));
 $('exceptionsTab').setAttribute('aria-selected',String(view==='exceptions'));
 msg('reportMessage','Last refreshed: '+new Date(report.generatedAt).toLocaleString('en-NG')+' · '+shown.length+' of '+rows.length+' checkout records · Gross historical amounts, not current net revenue.'+(report.coverage?.truncated?' Older records omitted from this view.':''));
}
async function fetchReport(){
 if(!session || session.expiresAt<Date.now()+10000){logout();msg('loginMessage','Your session expired. Please sign in again.');return}
 msg('reportMessage','Reading historical room and food payment records…');
 try{
  const res=await fetch('/api/admin-reconciliation?includeFood=1',{headers:{Authorization:'Bearer '+session.token},cache:'no-store'});
  const body=await res.json();
  if(res.status===401||res.status===403){logout();msg('loginMessage','Finance session expired or access denied.');return}
  if(!res.ok||!Array.isArray(body.records)||!body.summary)throw Error(body.error||'Could not load records.');
  report=body;$('staffReport').hidden=false;$('staffLogin').hidden=true;$('signOut').hidden=false;render();
 }catch(error){msg('reportMessage',error.message||'Unable to load the finance report.')}
}
$('staffLogin').addEventListener('submit',async e=>{
 e.preventDefault();
 if(!$('staffLogin').reportValidity())return;
 const button=$('loginButton');button.disabled=true;msg('loginMessage','Signing in securely…');
 try{
  const res=await fetch('/api/staff-login',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email:$('email').value.trim(),password:$('password').value})});
  const body=await res.json();
  if(!res.ok)throw Error(body.error||'Sign-in unavailable.');
  if(typeof body.accessToken!=='string'||!Number.isFinite(body.expiresIn))throw Error('Invalid staff session.');
  saveSession(body.accessToken,body.expiresIn);
  $('password').value='';msg('loginMessage','');
  await fetchReport();
 }catch(error){msg('loginMessage',error.message||'Unable to sign in.')}
 finally{button.disabled=false}
});
$('signOut').addEventListener('click',logout);
$('refresh').addEventListener('click',fetchReport);
$('allTab').addEventListener('click',()=>{view='all';if(report)render()});
$('exceptionsTab').addEventListener('click',()=>{view='exceptions';if(report)render()});
$('printReport').addEventListener('click',()=>window.print());
function csvValue(v) {
 let s=String(v??'');
 if(/^[=+\-@]/.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"';
}
$('exportCsv').addEventListener('click',()=>{
 if(!report)return;
 const columns=['reference','kind','amountMinor','currency','status','reconciliation','paymentEnvironment','reservationId','paidAt','createdAt'];
 const rows=[columns.join(','),...report.records.map(r=>columns.map(k=>csvValue(r[k])).join(','))];
 const csv='\uFEFF'+rows.join('\r\n');
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download='hotel-os-reconciliation-'+new Date().toISOString().slice(0,10)+'.csv';
 document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),3000);
});
session=safeSession();
if(session)fetchReport();else logout();
})();