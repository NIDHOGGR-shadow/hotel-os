'use strict';
(()=>{
 const root=document.getElementById('reviewModerationList'),status=document.getElementById('reviewModerationStatus');if(!root||!status)return;
 const state=document.getElementById('reviewModerationState'),refresh=document.getElementById('reviewModerationRefresh'),prev=document.getElementById('reviewModerationPrev'),next=document.getElementById('reviewModerationNext');
 const allowed=()=>!!session&&['owner','manager'].includes(currentRole);
 let generation=0,page=0,busy=false;
 const labels={published:'Publish',rejected:'Reject',hidden:'Unpublish'};
 const readError=error=>error?.httpStatus===401?'Sign in again to view reviews.':error?.httpStatus===403?'Your role cannot view reviews.':'Reviews could not be loaded. Refresh to try again.';
 function clear(){generation++;page=0;busy=false;root.replaceChildren();root.setAttribute('aria-busy','false');status.textContent='';refresh.disabled=false;state.disabled=false;prev.disabled=true;next.disabled=true;}
 async function load(){
  if(!allowed()||busy)return;const scope=staffScope(),id=++generation,filter=state.value;const offset=page*100;
  const current=()=>id===generation&&staffCurrent(scope)&&allowed();
  busy=true;root.replaceChildren();root.setAttribute('aria-busy','true');status.textContent='Loading reviews…';refresh.disabled=state.disabled=prev.disabled=next.disabled=true;
  try{
   const {data}=await operations('hotel_guest_reviews',undefined,{state:filter,offset});if(!current())return;
   if(!Array.isArray(data)||data.length>100||new Set(data.map(r=>r?.id)).size!==data.length||data.some(r=>!r||r.property_id!==scope.property||r.status!==filter||typeof r.id!=='string'||!/^[0-9a-f-]{36}$/i.test(r.id)||!Number.isInteger(r.version)||r.version<1||typeof r.comment!=='string'||(filter!=='withdrawn'&&(!Number.isInteger(r.rating)||r.rating<1||r.rating>5))))throw Error('Invalid review response.');
   status.textContent=data.length?`Showing ${offset+1}–${offset+data.length}.`:'No reviews in this page.';
   for(const r of data){const item=node('article',undefined,'admin-record'),body=node('div');body.append(node('strong',filter==='withdrawn'?'Consent withdrawn':r.rating+' / 5'),node('p',r.comment||'Review text removed.'));body.style.overflowWrap='anywhere';item.append(body);
    const decisions=filter==='pending'?['published','rejected']:filter==='published'?['hidden']:[];
    for(const decision of decisions){const button=node('button',labels[decision],'button outline');button.type='button';button.addEventListener('click',async()=>{
     if(!current()||busy)return;if(!window.confirm(decision==='published'?'Publish this exact review? Confirm it contains no private information.':decision==='hidden'?'Remove this review from the public website?':'Reject this review for a valid moderation reason?'))return;
     busy=true;root.setAttribute('aria-busy','true');for(const el of root.querySelectorAll('button'))el.disabled=true;refresh.disabled=state.disabled=prev.disabled=next.disabled=true;status.textContent='Saving moderation decision…';
     try{const {data:result}=await operations('moderate_guest_review',{p_property:scope.property,p_review:r.id,p_expected_version:r.version,p_decision:decision});if(!current())return;if(result?.id!==r.id||result.status!==decision||result.version!==r.version+1)throw Error('Moderation response not confirmed.');busy=false;await load();}catch(error){if(current()){status.textContent=(error?.httpStatus===403?'Your role cannot moderate this review.':error?.httpStatus===401?'Sign in again.':'Moderation result could not be confirmed.')+' Reload the reviews before retrying.';root.setAttribute('aria-busy','false');busy=false;refresh.disabled=state.disabled=false;}}});item.append(button);}
    root.append(item);
   }
   prev.disabled=page===0;next.disabled=data.length!==100||offset>=10000;
  }catch(error){if(current()){root.replaceChildren();status.textContent=readError(error);}}
  finally{if(current()){root.setAttribute('aria-busy','false');busy=false;refresh.disabled=state.disabled=false;}}
 }
 refresh.addEventListener('click',load);state.addEventListener('change',()=>{page=0;void load();});prev.addEventListener('click',()=>{if(page>0){page--;void load();}});next.addEventListener('click',()=>{page++;void load();});
 window.HotelReviewAdmin=Object.freeze({clear,load});
 if(document.getElementById('profileTab')?.hidden===false&&allowed())void load();
})();
