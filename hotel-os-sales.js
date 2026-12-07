/* Hotel OS owner-facing ad/lead tracking. Separate from individual hotel guest pixels. */
(()=>{'use strict';
const $=id=>document.getElementById(id), form=$('ownerLeadForm'),button=$('submitLead'),status=$('formStatus'),retry=$('retryLead');
const CONSENT='hotel_os_b2b_marketing_consent_v1',PENDING='hotel_os_b2b_pending_enquiry_v1';
const recovery=$('checkLeadReceipt'),uuidV4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
let submissionKey=null,storageBlocked=false;
try{const saved=localStorage.getItem(PENDING);if(saved){if(!uuidV4.test(saved))throw Error('Invalid recovery key');submissionKey=saved;}}catch{storageBlocked=true;}
let config=null,turnstileToken='',widgetId=null,gaActive=false,metaActive=false;
let submitting=false,checking=false,submissionUnknown=!!submissionKey,verificationGeneration=0;
function syncSubmit(){
 const unavailable=storageBlocked||checking||submitting||config?.ready!==true||!turnstileToken;
 button.disabled=unavailable||submissionUnknown;
 recovery.hidden=!submissionUnknown;
 recovery.disabled=unavailable||!submissionUnknown;
}
function persistAttempt(){
 const saved=localStorage.getItem(PENDING);
 if(saved&&(!uuidV4.test(saved)||saved!==submissionKey)){
  if(!uuidV4.test(saved))throw Error('Invalid recovery key');
  submissionKey=saved;submissionUnknown=true;throw Error('Unresolved enquiry');
 }
 if(!submissionKey)submissionKey=crypto.randomUUID();
 localStorage.setItem(PENDING,submissionKey);
 if(localStorage.getItem(PENDING)!==submissionKey)throw Error('Recovery key not stored');
}
function confirmReceipt(reference){
 try{if(localStorage.getItem(PENDING)===submissionKey)localStorage.removeItem(PENDING);}catch{/* The saved receipt can still be recovered on reload. */}
 submissionKey=null;submissionUnknown=false;
 try{track('generate_lead',reference);}catch{/* Attribution cannot invalidate a receipt. */}
 form.reset();show('Request received. We can follow up using the details you provided. Reference: '+reference,false,true);
}
function resetVerification(){
 turnstileToken='';syncSubmit();
 if(widgetId!==null&&window.turnstile){try{window.turnstile.reset(widgetId);}catch{retry.hidden=false;}}
}
function unavailable(message){turnstileToken='';syncSubmit();if(submitting)return;retry.hidden=false;show(submissionUnknown?'Earlier enquiry delivery is unconfirmed. '+message:message,true);}
function show(message,isError=false,isGood=false){status.textContent=message;status.className=isError?'error':isGood?'good':'';}
function choice(){
 try{const c=JSON.parse(localStorage.getItem(CONSENT)||'null');return c&&c.version===1?c:null;}
 catch{return null;}
}
function script(src,callback,onError){
 const el=document.createElement('script');el.async=true;el.src=src;
 if(callback)el.onload=callback;if(onError)el.onerror=()=>{el.remove();onError()};document.head.appendChild(el);
}
function enableTracking(){
 const c=choice();
 if(c?.analytics&&config?.ga4Id&&!gaActive){
  gaActive=true;window.dataLayer=window.dataLayer||[];
  window.gtag=window.gtag||function(){window.dataLayer.push(arguments);};
  window.gtag('js',new Date());window.gtag('config',config.ga4Id,{send_page_view:true});
  script('https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(config.ga4Id));
 }
 if(c?.ads&&config?.pixelId&&!metaActive){
  metaActive=true;
  if(!window.fbq){
   const n=window.fbq=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments);};
   n.push=n;n.loaded=true;n.version='2.0';n.queue=[];
   script('https://connect.facebook.net/en_US/fbevents.js');
  }
  window.fbq('init',config.pixelId);window.fbq('track','PageView');
 }
}
function track(name,leadId){
 const c=choice();
 if(c?.analytics&&gaActive&&typeof window.gtag==='function')
  window.gtag('event',name,{event_category:'hotel_os_b2b'});
 if(c?.ads&&metaActive&&typeof window.fbq==='function'){
  if(name==='generate_lead')window.fbq('track','Lead',{},leadId?{eventID:leadId}:undefined);
  else window.fbq('trackCustom',name);
 }
}
function consentUi(){
 if(!config?.ga4Id&&!config?.pixelId)return;
 const panel=document.createElement('aside');
 panel.id='b2bPrivacy';panel.style.cssText='position:fixed;bottom:12px;left:12px;right:12px;margin:auto;max-width:590px;padding:16px 18px;border:1px solid #dbcfd1;border-radius:9px;background:#fff;z-index:50;box-shadow:0 10px 28px #0002;font:14px/1.5 system-ui';
 panel.setAttribute('aria-label','Advertising privacy choices');
 const p=document.createElement('p');p.textContent='Optional analytics and advertising measurement are off until you choose. These tools are separate from your enquiry form.';p.style.margin='0 0 10px';
 const actions=document.createElement('div');actions.style.cssText='display:flex;flex-wrap:wrap;gap:9px';
 const options=[['Reject',false,false],['Analytics only',true,false],['Analytics and ads',true,true]];
 for(const [label,analytics,ads] of options){
  const b=document.createElement('button');b.type='button';b.textContent=label;
  b.style.cssText='padding:9px 12px;background:#f5f1ef;border:1px solid #d1c9c9;border-radius:6px;cursor:pointer';
  b.addEventListener('click',()=>{
   const prev=choice();localStorage.setItem(CONSENT,JSON.stringify({version:1,analytics,ads}));
   panel.remove();
   // Unload already active optional tags by reloading if consent is withdrawn.
   if((prev?.analytics&&!analytics&&gaActive)||(prev?.ads&&!ads&&metaActive)){location.reload();return;}
   enableTracking();
  });
  actions.appendChild(b);
 }
 panel.append(p,actions);document.body.appendChild(panel);
}
function attribution(){
 const p=new URLSearchParams(location.search);
 const clean=(s,max)=>String(s||'').replace(/[^a-zA-Z0-9 _.-]/g,'').slice(0,max);
 return {source:clean(p.get('utm_source'),100),medium:clean(p.get('utm_medium'),100),
   name:clean(p.get('utm_campaign'),160),id:clean(p.get('utm_id'),30)};
}
async function submit(event){
 event.preventDefault();
 if(submitting||submissionUnknown||checking||storageBlocked)return;
 if(config?.ready!==true){show('Online enquiries are not enabled for this property yet.',true);return;}
 if(!form.reportValidity()){show('Please check the required details.',true);return;}
 if(!$('email').value.trim()&&!$('phone').value.trim()){show('Enter an email or phone number so we can reach you.',true);return;}
 if(!turnstileToken){show('Complete bot verification to submit.',true);return;}
 try{persistAttempt();}catch{
  if(submissionUnknown){show('An earlier enquiry is unconfirmed. Check its receipt first.',true);}else{storageBlocked=true;show('We cannot safely save an enquiry recovery key in this browser. No request has been sent.',true);}
  syncSubmit();return;
 }
 submitting=true;syncSubmit();retry.hidden=true;show('Sending your request…');
 const body={
   submissionKey,hotelName:$('hotelName').value,roomCount:$('roomCount').value,
   contactName:$('contactName').value,city:$('city').value,
   email:$('email').value,phone:$('phone').value,
   message:$('message').value,website:$('website').value,
   consentToContact:$('consentToContact').checked,
   consentToAttribution:$('consentToAttribution').checked,
   campaign:$('consentToAttribution').checked?attribution():null,
   turnstileToken
 };
 try{
  const response=await fetch('/api/hotel-os-leads',{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(32000)});
  const result=await response.json();
  if(response.status>=500||response.status===409)throw Error('Unconfirmed delivery');
  if(!response.ok){show(typeof result?.error==='string'?result.error:'Enquiry was rejected. Check the details and try again.',true);return;}
  if(result?.received!==true||typeof result.reference!=='string'||!result.reference.trim())throw Error('Unconfirmed delivery');
  confirmReceipt(result.reference);
 }catch{
  // A lost response may follow a durable insert. Keep the recovery key even
  // across reloads; never start a different enquiry while this is unresolved.
  submissionUnknown=true;show('We could not confirm whether your enquiry was received. Complete fresh verification, then check the earlier receipt.',true);
 }finally{
  submitting=false;resetVerification();
 }
}
async function checkReceipt(){
 if(!submissionUnknown||!submissionKey||checking||submitting||storageBlocked||config?.ready!==true||!turnstileToken)return;
 submitting=true;syncSubmit();show('Checking the earlier enquiry receipt…');
 try{
  const response=await fetch('/api/hotel-os-leads',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'status',submissionKey,turnstileToken}),signal:AbortSignal.timeout(22000)});
  const result=await response.json();
  if(!response.ok)throw Error('Receipt lookup unavailable');
  if(result?.received===true&&typeof result.reference==='string'&&result.reference.trim()){confirmReceipt(result.reference);}
  else if(result?.received===false){submissionUnknown=false;show('No receipt was found yet. Complete verification again and retry the original enquiry using the same details. Its recovery key has been kept.',true);}
  else throw Error('Receipt lookup unavailable');
 }catch{show('The earlier receipt could not be checked. Verify again and retry the receipt check.',true);}
 finally{submitting=false;resetVerification();}
}
function mountVerification(generation){
 if(generation!==verificationGeneration)return;
 if(!window.turnstile){unavailable('Bot verification could not load. Try again.');return;}
 try{
  if(widgetId!==null){window.turnstile.remove(widgetId);widgetId=null;}
  widgetId=window.turnstile.render('#turnstileWidget',{sitekey:config.siteKey,
    callback:token=>{if(generation!==verificationGeneration)return;turnstileToken=typeof token==='string'?token:'';syncSubmit();},
    'expired-callback':()=>{if(generation!==verificationGeneration)return;turnstileToken='';syncSubmit();},
    'error-callback':()=>{if(generation===verificationGeneration)unavailable('Verification unavailable. Try again.');}
  });
  show(storageBlocked?'Enquiry recovery storage is unavailable. No new request can be submitted.':submissionUnknown?'An earlier enquiry is unconfirmed. Complete bot verification to check its receipt.':'Complete bot verification to submit your enquiry.',storageBlocked||submissionUnknown);
 }catch{unavailable('Bot verification could not load. Try again.');}
}
async function checkReadiness(){
 if(checking||submitting)return;
 const generation=++verificationGeneration;
 checking=true;config=null;turnstileToken='';retry.hidden=true;syncSubmit();show('Checking whether enquiries are available…');
 try{
  const response=await fetch('/api/hotel-os-leads',{cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Failed to check enquiry service');
  config=await response.json();
  if(config?.pixelId||config?.ga4Id){
   if(choice())enableTracking();else if(!$('b2bPrivacy'))consentUi();
   if(!$('b2bPrivacyButton')){
    const b=document.createElement('button');b.id='b2bPrivacyButton';b.type='button';b.textContent='Privacy choices';
    b.style.cssText='position:fixed;right:10px;bottom:9px;z-index:49;border:1px solid #aaa;background:#fff;padding:6px 9px;border-radius:5px;font:12px system-ui';
    b.addEventListener('click',()=>{const old=$('b2bPrivacy');if(old)old.remove();consentUi();});document.body.appendChild(b);
   }
  }
  if(config?.ready!==true||typeof config.siteKey!=='string'||!config.siteKey){unavailable('Online enquiries are not connected yet. No request has been submitted.');return;}
  if(window.turnstile)mountVerification(generation);
  else script('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',()=>mountVerification(generation),()=>{if(generation===verificationGeneration)unavailable('Bot verification could not load. Try again.');});
 }catch{unavailable('The enquiry service is currently unavailable. No request has been submitted.');}
 finally{checking=false;syncSubmit();}
}
form.addEventListener('submit',submit);
retry.addEventListener('click',()=>void checkReadiness());
recovery.addEventListener('click',checkReceipt);
document.querySelectorAll('[data-demo-click]').forEach(a=>a.addEventListener('click',()=>track('demo_cta_click')));
void checkReadiness();
})();