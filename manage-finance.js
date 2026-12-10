(() => {
'use strict';
const $=id=>document.getElementById(id);
let report=null,view='all',serial=0,activeRole=null;
let reconciliationReviews=new Map(),page=0,kind='all',lookup='';
const receiptPattern=/^(hotel|food)-[a-f0-9-]{36}$/;
const financeRoles=['owner','manager','accountant'];
const pendingReviews=new Map();
function pendingKey(reference){return 'hotel-os.finance-review.v1:'+config.propertyId+':'+(typeof identity==='undefined'?'unknown':identity?.id)+':'+reference}
function loadPending(key){try{const value=JSON.parse(sessionStorage.getItem(key)||'null');if(value&&typeof value.id==='string'&&typeof value.text==='string'&&typeof value.followUp==='boolean')return value;}catch{}return pendingReviews.get(key)||null}
function savePending(key,value){pendingReviews.set(key,value);try{sessionStorage.setItem(key,JSON.stringify(value));}catch{/* Preserve the exact request for this page session. */}}
function clearPending(key,id){if(loadPending(key)?.id!==id)return;pendingReviews.delete(key);try{sessionStorage.removeItem(key);}catch{}}
function setPaging(){const paging=report?.paging;$("financePrevious").disabled=!paging?.hasPrevious;$("financeNext").disabled=!paging?.hasNext;msg('financePage','Page '+(page+1));}

const validMinor=n=>Number.isSafeInteger(n)&&n>=0;
const money=(n,currency='NGN')=>{
 if(!validMinor(n)||!['NGN','USD'].includes(currency))return 'Unavailable';
 const amountFormat=new Intl.NumberFormat('en-NG',{style:'currency',currency,minimumFractionDigits:2});
 const minor=BigInt(n);
 return amountFormat.formatToParts(minor/100n).map(part=>part.type==='fraction'?String(minor%100n).padStart(2,'0'):part.value).join('');
};
const count=n=>validMinor(n)?n:'Unavailable';
function msg(id,text){$(id).textContent=text}
const reconciliationLabels={reconciled:'Historical ledger match',amount_mismatch:'Amount mismatch',paid_needs_review:'Payment recorded; booking needs review',
 missing_charge_record:'Payment ledger missing',sandbox_only:'Sandbox · no real income',payment_environment_unknown:'Payment mode unknown',invalid_charge_identity:'Invalid charge identity',awaiting_payment:'Awaiting payment',failed:'Checkout failed',expired:'Checkout expired'};
const localLabels={pending:'Pending',initialized:'Initialized',verified:'Locally verified',failed:'Failed',expired:'Expired',manual_review:'Manual review'};
function reconciliationState(r){
 if(!['room','food'].includes(r.kind)||!['NGN','USD'].includes(r.currency)||!Object.hasOwn(localLabels,r.status)||!Object.hasOwn(reconciliationLabels,r.reconciliation))return 'unknown';
 // The historical endpoint can classify a manual-review session without a charge as awaiting_payment.
 if(r.status==='manual_review'&&r.reconciliation==='awaiting_payment')return 'manual_review';
 return r.reconciliation;
}
function statusName(value){
 if(value==='manual_review')return 'Payment needs staff review';
 return Object.hasOwn(reconciliationLabels,value)?reconciliationLabels[value]:'Unknown state; needs review';
}
function isException(r){return !['reconciled','sandbox_only','awaiting_payment','failed','expired'].includes(reconciliationState(r))}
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
   const token=await withToken();
   if(report!==snapshot||!note.isConnected)return;
   if(typeof token!=='string'||!token)throw Error('Sign in again to audit this payment.');
   const response=await fetch('/api/admin-reconciliation?service=payment-audit&reference='+encodeURIComponent(record.reference),{headers:{Authorization:'Bearer '+token},cache:'no-store'});
   const data=await response.json();
   if(report!==snapshot||!note.isConnected)return;
   if(!response.ok||data.reference!==record.reference||data.currency!==record.currency)throw Error('Current audit could not be verified.');
   const states={verified_current:'Currently verified; no recorded adjustments',pending:'Payment pending',failed:'Payment unsuccessful',reversed:'Payment reversed',refund_pending:'Refund in progress',refunded:'Refund recorded',disputed:'Dispute requires review',review:'Payment needs staff review',sandbox_only:'Test payment only',unavailable:'Current evidence unavailable'};
   const complete=data.adjustmentsComplete===true;
   const known=Object.hasOwn(states,data.state);
   const parts=[known?(data.state==='verified_current'&&!complete?'Current evidence incomplete; needs review':states[data.state]):'Unknown audit state; needs review'];
   if(record.status==='manual_review')parts.push('Local checkout requires review');
   if(complete){
    parts.push('Processed refunds: '+money(data.refunds?.processedMinor,data.currency));
    parts.push('Pending refunds: '+money(data.refunds?.pendingMinor,data.currency));
    if(validMinor(data.disputes?.count)&&data.disputes.count>0)parts.push('Disputes: '+data.disputes.count);
   }else parts.push('Adjustment history not confirmed complete');
   const remaining=known&&complete&&['verified_current','refunded'].includes(data.state)?data.remainingAfterRefundsMinor:null;
   parts.push('After refunds, before fees: '+money(remaining,data.currency));
   note.textContent=parts.join(' · ');
  }catch(error){if(report===snapshot&&note.isConnected)note.textContent='Current audit unavailable. After refunds, before fees: Unavailable. Do not assume settlement.';}
  finally{button.disabled=false;}
 });
 cell.append(document.createElement('br'),button,note);
}
function addReconciliationReview(cell,record){
 if(!receiptPattern.test(record.reference||''))return;
 const details=document.createElement('details'),summary=document.createElement('summary');
 summary.textContent='Reconciliation review';details.append(summary);
 const last=document.createElement('p');last.setAttribute('role','status');
 function showReview(review){
  last.textContent=review?(review.disposition==='follow_up'?'Follow-up needed':'Reviewed')+' · '+
    new Date(review.reviewedAt).toLocaleString('en-NG')+' · '+review.note:'Review history not checked. Open the history to verify.';
 }
 showReview(reconciliationReviews.get(record.reference));
 const form=document.createElement('form'),noteLabel=document.createElement('label'),note=document.createElement('textarea');
 noteLabel.textContent='Review note (no guest personal details)';noteLabel.append(note);note.required=true;note.minLength=10;note.maxLength=1000;note.rows=2;
 const followLabel=document.createElement('label'),follow=document.createElement('input');
 follow.type='checkbox';followLabel.append(follow,' Follow-up needed');
 const save=document.createElement('button');save.type='submit';save.className='button outline';save.textContent='Save review';
 const status=document.createElement('p');status.setAttribute('role','status');
 const snapshot=report;
 const key=pendingKey(record.reference);
 let request=loadPending(key);
 const history=document.createElement('div');history.className='finance-review-history';
 const loadHistory=document.createElement('button');loadHistory.type='button';loadHistory.className='button outline';loadHistory.textContent='Load review history';
 const historyStatus=document.createElement('p');historyStatus.setAttribute('role','status');
 const refreshHistory=async()=>{
  if(loadHistory.disabled||report!==snapshot)return;
  loadHistory.disabled=true;history.replaceChildren();historyStatus.textContent='Loading review history…';
  try{
   const {data}=await operations('reconciliation_review_history',{p_property:config.propertyId,p_reference:record.reference});
   if(report!==snapshot||!history.isConnected)return;
   if(data?.reference!==record.reference||typeof data.hasMore!=='boolean'||!Array.isArray(data.reviews)||data.reviews.length>50||data.reviews.some(r=>r.reference!==record.reference||!['reviewed','follow_up'].includes(r.disposition)||typeof r.note!=='string'||!Number.isFinite(Date.parse(r.reviewedAt))))throw Error('Review history could not be verified.');
   if(data.reviews.length){reconciliationReviews.set(record.reference,data.reviews[0]);showReview(data.reviews[0]);}
   else {reconciliationReviews.delete(record.reference);last.textContent='No review recorded.';}
   for(const review of data.reviews){const p=document.createElement('p');p.textContent=new Date(review.reviewedAt).toLocaleString('en-NG')+' · '+(review.disposition==='follow_up'?'Follow-up needed':'Reviewed')+' · '+review.note+' · Staff '+String(review.actorId||'unknown');history.append(p);}
   historyStatus.textContent=data.reviews.length+' review records'+(data.hasMore?' · More than 50 reviews; older records omitted.':'')+'.';
  }catch(error){if(report===snapshot&&history.isConnected)historyStatus.textContent=error.message||'Review history unavailable.';}
  finally{loadHistory.disabled=false;}
 };
 loadHistory.addEventListener('click',refreshHistory);
 if(request){note.value=request.text;follow.checked=request.followUp;status.textContent='Previous review is unconfirmed. Retry the same note and disposition to recover its outcome.';}
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(save.disabled||!form.isConnected||snapshot!==report)return;
  const text=note.value.trim(),followUp=follow.checked;
  if(text.length<10){status.textContent='Enter a review note of at least 10 characters.';note.focus();return;}
  if(request&&(request.text!==text||request.followUp!==followUp)){status.textContent='Previous review is unconfirmed. Restore the original note and disposition before retrying.';return;}
  if(!request){request={id:crypto.randomUUID(),text,followUp};savePending(key,request);}
  save.disabled=true;status.textContent='Recording review…';
  try{
   const {data}=await operations('record_reconciliation_review',{p_property:config.propertyId,p_review:request.id,
    p_reference:record.reference,p_follow_up:followUp,p_note:text});
   if(data?.reference!==record.reference||data.note!==request.text||data.disposition!==(request.followUp?'follow_up':'reviewed')||!Number.isFinite(Date.parse(data.reviewedAt)))throw Error('Could not confirm the review. Retry this entry.');
   clearPending(key,request.id);request=null;
   if(!form.isConnected||snapshot!==report)return;
   reconciliationReviews.set(record.reference,data);showReview(data);
   form.reset();status.textContent='Review saved. Payment and attendance states are unchanged.';
   void refreshHistory();
  }catch(error){if(form.isConnected&&snapshot===report)status.textContent=error.message||'Could not confirm the review. Retry this entry.';}
  finally{save.disabled=false;}
 });
 form.append(noteLabel,followLabel,save,status);details.append(last,loadHistory,historyStatus,history,form);cell.append(details);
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
  const booking=cell((r.kind==='food'?'Food · ':r.kind==='room'?'Room · ':'Unknown type · ')+(Object.hasOwn(localLabels,r.status)?localLabels[r.status]:'Unknown local state'));
  const payment=cell(r.paidAt?'Timestamp recorded; not current proof':'No payment timestamp');
  const state=reconciliationState(r);
  const recon=cell(statusName(state));
  const pill=recon.textContent;recon.textContent='';
  const sp=document.createElement('span');sp.textContent=pill;
  sp.className='state '+(state==='reconciled'?'ok':isException(r)?'review':'');
  recon.append(sp);
  if(r.paymentProvider==='stripe')recon.append(document.createTextNode(' · Stripe historical record'));
  else addCurrentAudit(recon,r);
  addReconciliationReview(recon,r);
  const date=cell(r.createdAt?new Date(r.createdAt).toLocaleDateString('en-NG'):'—');
  tr.append(ref,amount,booking,payment,recon,date);$('reportRows').append(tr);
 }
 const historical=report.summaryBasis==='historical_gross_ledger_match'&&report.currency==='NGN';
 $('reconciled').textContent=historical?count(report.summary.reconciledCount):'Unavailable';
 $('total').textContent=historical?money(report.summary.reconciledMinor)+(report.summary.reconciledUsdMinor?' · '+money(report.summary.reconciledUsdMinor,'USD'):''):'Unavailable';
 // Count visible report exceptions, including local manual review and unknown states.
 $('attention').textContent=rows.filter(isException).length;
 $('allTab').setAttribute('aria-selected',String(view==='all'));
 $('exceptionsTab').setAttribute('aria-selected',String(view==='exceptions'));
 msg('reportMessage','Last refreshed: '+new Date(report.generatedAt).toLocaleString('en-NG')+' · Page '+(page+1)+' · '+shown.length+' of '+rows.length+' records · Totals cover all loaded records on this page. Gross, not net revenue.'+(report.paging?.limitReached?' Page limit reached; use exact reference lookup.':report.coverage?.truncated?' More records available; use Next page.':'')+(page>0?' Use exact reference lookup for a receipt.':''));
}
function clearReport(){report=null;setPaging();reconciliationReviews.clear();$('reportRows').replaceChildren();for(const id of ['reconciled','total','attention'])$(id).textContent='Unavailable'}
async function fetchReport(){
 if(!['owner','manager','accountant'].includes(activeRole))return;
 const run=++serial;clearReport();msg('reportMessage','Reading historical room and food payment records…');
 try{
  const token=await withToken();
  if(run!==serial)return;
  const [res,reviews]=await Promise.all([
   fetch('/api/admin-reconciliation?includeFood=1&page='+page+'&kind='+encodeURIComponent(kind)+(lookup?'&lookup='+encodeURIComponent(lookup):''),{headers:{Authorization:'Bearer '+token},cache:'no-store'}),
   operations('list_reconciliation_reviews',{p_property:config.propertyId}).catch(()=>null)
  ]);
  const body=await res.json();
  if(run!==serial)return;
  if(!res.ok||!Array.isArray(body.records)||!body.summary||body.currency!=='NGN')throw Error(body.error||'Could not load records.');
  if(body.paging&&(body.paging.page!==page||body.paging.kind!==kind||body.paging.lookup!==lookup||typeof body.paging.hasNext!=='boolean'||typeof body.paging.hasPrevious!=='boolean'))throw Error('Unexpected reconciliation page. Refresh to try again.');
  if(body.records.some(r=>!r||typeof r.reference!=='string'||(lookup&&r.reference!==lookup)||(kind!=='all'&&r.kind!==kind))||new Set(body.records.map(r=>r.reference)).size!==body.records.length)throw Error('Inconsistent reconciliation records.');
  if((page>0||kind!=='all'||lookup)&&!body.paging)throw Error('This server does not support the selected reconciliation page.');
  if(Array.isArray(reviews?.data))reconciliationReviews=new Map(reviews.data.map(review=>[review.reference,review]));
  report=body;render();setPaging();
  if(!reviews)$('reportMessage').append(' Saved reviews could not be loaded.');
 }catch(e){if(run===serial){clearReport();msg('reportMessage',e.message||'Unable to load finance records')}}
}
$('refresh').addEventListener('click',fetchReport);
$('financeFilterForm').addEventListener('submit',event=>{
 event.preventDefault();if(!financeRoles.includes(activeRole))return;
 const nextKind=$('financeKind').value,nextLookup=$('financeLookup').value.trim();
 if(!['all','room','food'].includes(nextKind)||(nextLookup&&!receiptPattern.test(nextLookup))||(nextLookup&&nextKind!=='all'&&!nextLookup.startsWith(nextKind==='room'?'hotel-':'food-'))){msg('reportMessage','Enter a valid receipt reference matching the selected service.');return;}
 page=0;kind=nextKind;lookup=nextLookup;void fetchReport();
});
$('financePrevious').addEventListener('click',()=>{if(!report?.paging?.hasPrevious)return;page--;void fetchReport();});
$('financeNext').addEventListener('click',()=>{if(!report?.paging?.hasNext)return;page++;void fetchReport();});
$('allTab').addEventListener('click',()=>{view='all';if(report)render()});
$('exceptionsTab').addEventListener('click',()=>{view='exceptions';if(report)render()});
$('printReport').addEventListener('click',()=>window.print());
function csvValue(v) {
 let s=String(v??'');
 if(/^[\s\uFEFF]*[=+\-@]|^[\t\r\n]/.test(s))s="'"+s;
 return '"'+s.replaceAll('"','""')+'"';
}
$('exportCsv').addEventListener('click',()=>{
 if(!report)return;
 const columns=['reference','kind','amountMinor','currency','status','reconciliation','paymentEnvironment','paymentProvider','reservationId','paidAt','createdAt'];
 const rows=[columns.join(','),...report.records.map(r=>columns.map(k=>csvValue(r[k])).join(','))];
 const csv='\uFEFF'+rows.join('\r\n');
 const blob=new Blob([csv],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download='hotel-os-reconciliation-page-'+(page+1)+'-'+new Date().toISOString().slice(0,10)+'.csv';
 document.body.appendChild(a);a.click();a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),3000);
});
function clear(){globalThis.HotelFolioFinance?.clear();serial++;activeRole=null;report=null;view='all';page=0;kind='all';lookup='';$('financeKind').value='all';$('financeLookup').value='';reconciliationReviews.clear();setPaging();$('financePanel').hidden=true;$('reportRows').replaceChildren();for(const id of ['reconciled','total','attention'])$(id).textContent='—';msg('reportMessage','');window.HotelReceiptTools?.clear()}
function open(role){clear();if(!['owner','manager','accountant','front_desk','restaurant'].includes(role))return;activeRole=role;const full=['owner','manager','accountant'].includes(role);$('financeReportTools').hidden=!full;$('receiptTools').hidden=false;$('foodOrderTools').hidden=!(full||role==='restaurant');$('financePanel').prepend($(role==='restaurant'?'foodOrderTools':'receiptTools'));$('financePanel').hidden=false;window.HotelReceiptTools?.open(role);if(full){globalThis.HotelFolioFinance?.open({role,token:withToken,current:()=>activeRole===role&&['owner','manager','accountant'].includes(activeRole)});void fetchReport()}}
window.HotelFinance={open,clear};
})();
