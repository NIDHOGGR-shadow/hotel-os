import {createHash,randomBytes} from 'node:crypto';
import {checkoutReference} from './checkout-attempt.js';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const DATE=/^\d{4}-\d{2}-\d{2}$/;
const CHANGE_STATES=new Set(['pending','executing','executed','declined','expired','review_required']);
const validDate=value=>typeof value==='string'&&DATE.test(value)&&
 new Date(value+'T00:00:00Z').toJSON()?.slice(0,10)===value;
function readChange(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||
    Object.keys(input).some(key=>!['requestId','kind','reason','checkIn','checkOut','consentedTotalMinor'].includes(key)))return null;
 const {requestId,kind,checkIn,checkOut,consentedTotalMinor}=input,reason=typeof input.reason==='string'?input.reason.trim():'';
 if(!UUID.test(requestId||'')||!['cancel','reschedule'].includes(kind)||reason.length<10||reason.length>1000)return null;
 if(kind==='cancel')return checkIn==null&&checkOut==null&&consentedTotalMinor==null?{requestId,kind,reason,checkIn:null,checkOut:null,consentedTotalMinor:null}:null;
 if(!validDate(checkIn)||!validDate(checkOut)||checkOut<=checkIn||
    Date.parse(checkOut)-Date.parse(checkIn)>30*86400000||!Number.isSafeInteger(consentedTotalMinor)||consentedTotalMinor<=0)return null;
 return {requestId,kind,reason,checkIn,checkOut,consentedTotalMinor};
}
function readQuote(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['checkIn','checkOut'].includes(key)))return null;
 const {checkIn,checkOut}=input;
 return validDate(checkIn)&&validDate(checkOut)&&checkOut>checkIn&&Date.parse(checkOut)-Date.parse(checkIn)<=30*86400000?{checkIn,checkOut}:null;
}
const FOLIO_KINDS=new Set(['room_charge','restaurant_charge','adjustment','payment','refund','reversal']);
const FOLIO_LIMIT=50;
const TRANSFER_TTL=15*60*1000;
const TRANSFER_PATTERN=/^stay2\.([A-Za-z0-9_-]{43})\.(\d{13})$/;
function transferCredential(code,now){
 const match=typeof code==='string'&&TRANSFER_PATTERN.exec(code);
 if(!match)return null;
 const [,token,expires]=match,expiry=Number(expires);
 if(expiry<=now||expiry>now+TRANSFER_TTL)return null;
 return {tokenHash:createHash('sha256').update(token).digest('hex'),expiry};
}
const STATES=new Set(['confirmed','checked_in','checked_out','cancelled','no_show']);
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE=/^\+?[0-9][0-9 ()-]{6,24}$/;
function readPrivacyRequest(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||
    Object.keys(input).some(key=>!['requestId','kind','email','phone'].includes(key))||
    !UUID.test(input.requestId||'')||!['contact_change','data_access','data_erasure'].includes(input.kind))return null;
 const email=typeof input.email==='string'?input.email.trim().toLowerCase():'';
 const phone=typeof input.phone==='string'?input.phone.trim():'';
 if(input.kind==='contact_change'){
  if(!email&&!phone)return null;
  if(email&&(!EMAIL.test(email)||email.length>254))return null;
  if(phone&&!PHONE.test(phone))return null;
 }else if(email||phone)return null;
 return {requestId:input.requestId,kind:input.kind,email:email||null,phone:phone||null};
}
function readConsent(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['marketing'].includes(key))||
    typeof input.marketing!=='boolean')return null;
 return {marketing:input.marketing};
}

export async function handleGuestStay(req,res,env=process.env,request=fetch,now=Date.now()){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 res.setHeader('Referrer-Policy','no-referrer');
 const reply=(status,body)=>res.status(status).json(body);
 const unavailable=()=>reply(404,{error:'No stay is available in this tab. Check your payment status or contact the hotel.'});
 if(req.method!=='POST'){
  res.setHeader('Allow','POST');
  return reply(405,{error:'Method not allowed'});
 }
 if(req.headers?.['sec-fetch-site']==='cross-site')return reply(403,{error:'Please use the hotel website.'});
 const origin=req.headers?.origin;
 if(origin){
  try{if(origin!==new URL(env.HOTEL_PUBLIC_URL).origin)return reply(403,{error:'Please use the hotel website.'});}
  catch{return reply(403,{error:'Please use the hotel website.'});}
 }
 const contentType=req.headers?.['content-type'];
 if(typeof contentType!=='string'||contentType.split(';')[0].trim().toLowerCase()!=='application/json')
  return reply(415,{error:'JSON required'});
 let body=req.body;
 if(typeof body==='string'){
  if(body.length>4000)return reply(422,{error:'Invalid stay request'});
  try{body=JSON.parse(body);}catch{return reply(422,{error:'Invalid stay request'});}
 }
 const property=env.HOTEL_PROPERTY_ID?.toLowerCase(),admin=supabaseAdminConfig(env);
 if(!UUID.test(property||'')||!admin)return reply(503,{error:'Stay access is temporarily unavailable.'});
 if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(key=>!['checkoutAttemptId','transferCode','change','view','handoff','revokeTransfer','quote','privacyRequest','consent','review'].includes(key)))
  return reply(422,{error:'Invalid stay request'});
 const transferred=body.transferCode!==undefined;
 if(transferred&&body.checkoutAttemptId!==undefined)return reply(422,{error:'Use one stay credential.'});
 const transfer=transferred?transferCredential(body.transferCode,now):null;
 let reference=transferred?null:checkoutReference(property,body.checkoutAttemptId);
 if(transferred&&!transfer)return unavailable();
 if(!transferred&&!reference)return reply(422,{error:'Invalid stay request'});
 if(body.revokeTransfer!==undefined&&body.revokeTransfer!==true)return reply(422,{error:'Invalid stay request'});
 const revoking=body.revokeTransfer===true;
 const wantsFolio=body.view==='folio',wantsTransfer=body.view==='transfer',wantsQuote=body.view==='quote',wantsProfile=body.view==='profile';
 const wantsStatement=body.view==='statement',wantsReview=body.view==='review';
 const review=body.review;
 if(review!==undefined){
  const keys=review&&typeof review==='object'&&!Array.isArray(review)?Object.keys(review):[];
  if(!(review?.action==='withdraw'&&keys.length===1)&&!(review?.action==='submit'&&keys.length===4&&review.consentVersion===1&&Number.isInteger(review.rating)&&review.rating>=1&&review.rating<=5&&typeof review.comment==='string'&&review.comment===review.comment.trim()&&review.comment.length>=10&&review.comment.length<=1500&&!/[\u0000-\u001f\u007f]/u.test(review.comment)))return reply(422,{error:'Check your review and explicit publication consent.'});
 }
 if((wantsReview||review!==undefined)&&(body.change!==undefined||body.handoff!==undefined||body.quote!==undefined||body.privacyRequest!==undefined||body.consent!==undefined||body.revokeTransfer!==undefined||review!==undefined&&body.view!==undefined))return reply(422,{error:'Send one stay request at a time.'});
 const quote=wantsQuote?readQuote(body.quote):null;
 if(wantsQuote&&!quote)return reply(422,{error:'Choose valid replacement dates to see the room-price estimate.'});
 if(body.quote!==undefined&&!wantsQuote)return reply(422,{error:'Invalid room-price estimate request.'});
 if(transferred&&(body.change!==undefined||body.handoff!==undefined||body.privacyRequest!==undefined||body.consent!==undefined||body.review!==undefined||wantsReview||wantsTransfer||wantsQuote||wantsProfile||wantsStatement||wantsFolio&&!revoking))
  return reply(403,{error:'Transferred access can view the stay only.'});
 if(revoking&&(!transferred||body.view!==undefined||body.change!==undefined||body.handoff!==undefined))
  return reply(422,{error:'Invalid access-code revocation request.'});
 if(body.view!==undefined&&((!wantsFolio&&!wantsTransfer&&!wantsQuote&&!wantsProfile&&!wantsStatement&&!wantsReview)||body.change!==undefined||body.handoff!==undefined||body.privacyRequest!==undefined||body.consent!==undefined))
  return reply(422,{error:'Invalid stay request'});
 const handoff=body.handoff;
 if(handoff!==undefined&&(!handoff||typeof handoff!=='object'||Array.isArray(handoff)
   ||Object.keys(handoff).length!==2||!UUID.test(handoff.requestId||'')
   ||!['arrival_handoff','departure_handoff'].includes(handoff.category)
   ||body.view!==undefined||body.change!==undefined))
  return reply(422,{error:'Invalid arrival or departure request.'});
 const change=body.change===undefined?null:readChange(body.change);
 if(body.change!==undefined&&!change)return reply(422,{error:'Check the request reason and dates, then review and accept the replacement total.'});
 const privacyRequest=body.privacyRequest===undefined?null:readPrivacyRequest(body.privacyRequest);
 if(body.privacyRequest!==undefined&&!privacyRequest)return reply(422,{error:'Check the privacy request details and try again.'});
 const consent=body.consent===undefined?null:readConsent(body.consent);
 if(body.consent!==undefined&&!consent)return reply(422,{error:'Choose a valid contact preference.'});
 if((privacyRequest||consent)&&(body.change!==undefined||body.handoff!==undefined||body.view!==undefined)||privacyRequest&&consent)
  return reply(422,{error:'Send one stay request at a time.'});

 const one=async(resource,filters)=>{
  const query=new URLSearchParams({...filters,property_id:'eq.'+property,limit:'2'});
  const response=await request(admin.url+'/rest/v1/'+resource+'?'+query,{
   headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000)
  });
  if(!response.ok)throw Error('Stay data unavailable');
  const rows=await response.json();
  if(!Array.isArray(rows)||rows.length>1)throw Error('Invalid stay data');
  return rows[0]??null;
 };
 try{
  if(transferred){
   const action=revoking?'hotel_revoke_guest_stay_transfer':'hotel_validate_guest_stay_transfer';
   const response=await request(admin.url+'/rest/v1/rpc/'+action,{
    method:'POST',headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_property:property,p_token_hash:transfer.tokenHash})
   });
   const result=await response.json().catch(()=>null);
   if(revoking){
    if(!response.ok||result!==true)return unavailable();
    return reply(200,{revoked:true});
   }
   if(!response.ok||typeof result!=='string'||!/^hotel-[a-f0-9-]{36}$/.test(result))return unavailable();
   reference=result;
  }
  const checkout=await one('hotel_checkout_sessions',{
   reference:'eq.'+reference,status:'eq.verified',select:'reference,property_id,reservation_id,status'
  });
  if(!checkout||checkout.status!=='verified'||checkout.reference!==reference||
     checkout.property_id!==property||!UUID.test(checkout.reservation_id||''))return unavailable();
  if(handoff){
   const response=await request(admin.url+'/rest/v1/rpc/hotel_request_stay_handoff',{
    method:'POST',headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(15000),
    body:JSON.stringify({p_property:property,p_reference:reference,p_request:handoff.requestId,p_category:handoff.category})
   });
   const result=await response.json().catch(()=>null);
   if(!response.ok&&result?.code==='42501')return unavailable();
   if(!response.ok&&result?.code==='22023')return reply(422,{error:'This stay cannot request that handoff now. Contact front desk for help.'});
   if(!response.ok||typeof result!=='string'||!UUID.test(result))return reply(503,{error:'Could not confirm receipt. Please retry.'});
   return reply(200,{recorded:true});
  }
  if(change){
   const response=await request(admin.url+'/rest/v1/rpc/hotel_request_guest_reservation_change',{
    method:'POST',headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(15000),
    body:JSON.stringify({p_property:property,p_reference:reference,p_request_key:change.requestId,
     p_kind:change.kind,p_reason:change.reason,p_replacement_check_in:change.checkIn,p_replacement_check_out:change.checkOut,
     p_consented_replacement_total_minor:change.consentedTotalMinor})
   });
   const result=await response.json().catch(()=>null);
   if(!response.ok){
    if(result?.code==='42501')return unavailable();
    if(result?.code==='23505')return reply(409,{error:'A change request already exists. Check its status before trying again.'});
    if(result?.code==='22023')return reply(422,{error:'This change could not be requested under the booking terms. Contact the hotel for help.'});
    return reply(503,{error:'Could not confirm receipt. Retry this request or check your stay.'});
   }
   if(result!==change.requestId)return reply(503,{error:'Could not confirm receipt. Retry this request or check your stay.'});
   return reply(200,{recorded:true});
  }
  const stay=await one('reservations',{
   id:'eq.'+checkout.reservation_id,select:'id,property_id,guest_id,status,check_in,check_out'+(wantsFolio||wantsStatement?',currency':'')
  });
  if(!stay||stay.id!==checkout.reservation_id||stay.property_id!==property||
     !STATES.has(stay.status)||!DATE.test(stay.check_in)||!DATE.test(stay.check_out)||
     stay.check_out<=stay.check_in)return unavailable();
  if(wantsReview||review!==undefined){
   if(stay.status!=='checked_out')return reply(403,{error:'Only a verified completed stay can submit a public review.'});
   const response=await request(admin.url+'/rest/v1/rpc/hotel_guest_review',{
    method:'POST',headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_property:property,p_reference:reference,p_action:review?.action||'view',p_rating:review?.rating??null,p_comment:review?.comment??null,p_consent_version:review?.consentVersion??null})
   });
   const value=await response.json().catch(()=>null);
   if(!response.ok){if(value?.code==='42501')return unavailable();if(value?.code==='23505')return reply(409,{error:'A review already exists. Refresh its status before retrying.'});if(value?.code==='22023')return reply(422,{error:'Check your review and publication consent.'});return reply(503,{error:'Review status is uncertain. Refresh before retrying.'});}
   if(value?.status==='not_submitted')return reply(200,{status:'not_submitted'});
   if(!value||!['pending','published','rejected','hidden','withdrawn'].includes(value.status)||!Number.isInteger(value.version)||value.version<1||typeof value.comment!=='string'||(value.status==='withdrawn'?(value.rating!==null||value.comment!==''):(!Number.isInteger(value.rating)||value.rating<1||value.rating>5||value.comment.length<10||value.comment.length>1500)))return reply(503,{error:'Review response could not be verified.'});
   return reply(200,{status:value.status,version:value.version,rating:value.rating,comment:value.comment});
  }
  if(privacyRequest){
   const response=await request(admin.url+'/rest/v1/rpc/hotel_request_guest_privacy_action',{
    method:'POST',headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_property:property,p_reference:reference,p_request:privacyRequest.requestId,p_kind:privacyRequest.kind,
     p_email:privacyRequest.email,p_phone:privacyRequest.phone})
   });
   const value=await response.json().catch(()=>null);
   if(!response.ok&&value?.code==='42501')return unavailable();
   if(!response.ok&&value?.code==='23505')return reply(409,{error:'A matching privacy request is already open. Contact the hotel if you need help.'});
   if(!response.ok||value!==privacyRequest.requestId)return reply(503,{error:'Could not record the privacy request. Please retry.'});
   return reply(200,{recorded:true,requestId:value});
  }
  if(consent){
   const response=await request(admin.url+'/rest/v1/rpc/hotel_set_guest_contact_consent',{
    method:'POST',headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_property:property,p_reference:reference,p_marketing:consent.marketing})
   });
   const value=await response.json().catch(()=>null);
   if(!response.ok&&value?.code==='42501')return unavailable();
   if(!response.ok||value!==true)return reply(503,{error:'Could not save the contact preference. Please retry.'});
   return reply(200,{saved:true,marketing:consent.marketing});
  }
  if(wantsProfile){
   const guest=await one('guests',{id:'eq.'+stay.guest_id,select:'id,property_id,full_name,email,phone'});
   if(!guest||guest.id!==stay.guest_id||guest.property_id!==property||typeof guest.full_name!=='string')return unavailable();
   const response=await request(admin.url+'/rest/v1/rpc/hotel_get_guest_contact_consent',{
    method:'POST',headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_property:property,p_reference:reference})
   });
   const preference=await response.json().catch(()=>null);
   if(!response.ok||!preference||typeof preference.marketing!=='boolean')throw Error('Preference unavailable');
   return reply(200,{name:guest.full_name,email:typeof guest.email==='string'?guest.email:null,
    phone:typeof guest.phone==='string'?guest.phone:null,marketing:preference.marketing,access:'accountless'});
  }
  if(wantsQuote){
   if(stay.status!=='confirmed')return reply(422,{error:'Only a confirmed stay can request different dates.'});
   const response=await request(admin.url+'/rest/v1/rpc/hotel_quote_guest_reschedule',{
    method:'POST',headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_property:property,p_reference:reference,p_replacement_check_in:quote.checkIn,p_replacement_check_out:quote.checkOut})
   });
   const value=await response.json().catch(()=>null);
   if(!response.ok){
    if(value?.code==='42501')return unavailable();
    if(value?.code==='22023')return reply(422,{error:'Those dates cannot be quoted under the booking terms. Contact the hotel for help.'});
    return reply(503,{error:'Could not estimate the replacement room price. Please retry.'});
   }
   if(!value||!['NGN','USD'].includes(value.currency)||!Number.isSafeInteger(value.originalTotalMinor)||
      !Number.isSafeInteger(value.replacementTotalMinor)||!Number.isSafeInteger(value.differenceMinor)||
      !Number.isSafeInteger(value.nightlyRateMinor)||!Number.isInteger(value.nights)||
      value.nights<1||value.nights>30||value.replacementTotalMinor!==value.nightlyRateMinor*value.nights||
      value.differenceMinor!==value.replacementTotalMinor-value.originalTotalMinor)
    return reply(503,{error:'Could not estimate the replacement room price. Please retry.'});
   return reply(200,{currency:value.currency,originalTotalMinor:value.originalTotalMinor,replacementTotalMinor:value.replacementTotalMinor,
    differenceMinor:value.differenceMinor,nightlyRateMinor:value.nightlyRateMinor,nights:value.nights,
    checkIn:quote.checkIn,checkOut:quote.checkOut,availability:'subject_to_hotel_approval'});
  }
  if(wantsTransfer){
   const expiresAt=now+TRANSFER_TTL;
   const token=randomBytes(32).toString('base64url');
   const code='stay2.'+token+'.'+expiresAt;
   const tokenHash=createHash('sha256').update(token).digest('hex');
   const response=await request(admin.url+'/rest/v1/rpc/hotel_issue_guest_stay_transfer',{
    method:'POST',headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_property:property,p_reference:reference,p_token_hash:tokenHash,p_expires_at:new Date(expiresAt).toISOString()})
   });
   const issued=await response.json().catch(()=>null);
   if(!response.ok||issued!==true)throw Error('Stay access could not be saved');
   return reply(200,{code,expiresAt});
  }
  if(wantsStatement){
   const response=await request(admin.url+'/rest/v1/rpc/hotel_guest_folio_statement',{
    method:'POST',headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000),
    body:JSON.stringify({p_property:property,p_reference:reference})
   });
   const data=await response.json();
   if(!response.ok||!data||data.currency!==stay.currency||!/^[A-Z]{3}$/.test(data.currency)||
      !validDate(data.checkIn)||!validDate(data.checkOut)||!Number.isFinite(Date.parse(data.through))||
      !Array.isArray(data.entries)||data.entries.length>1000||typeof data.hasMore!=='boolean')throw Error('Statement unavailable');
   if(data.hasMore)return reply(422,{error:'This statement needs to be prepared by the hotel. Please contact the front desk.'});
   if(data.entries.some(entry=>!FOLIO_KINDS.has(entry?.kind)||!Number.isSafeInteger(entry.amountMinor)||entry.amountMinor<0||
      typeof entry.postedAt!=='string'||!Number.isFinite(Date.parse(entry.postedAt))))throw Error('Invalid statement entries');
   return reply(200,{currency:data.currency,checkIn:data.checkIn,checkOut:data.checkOut,through:data.through,
    entries:data.entries.map(({kind,amountMinor,postedAt})=>({kind,amountMinor,postedAt}))});
  }
  if(wantsFolio){
   if(!['NGN','USD'].includes(stay.currency))throw Error('Invalid folio currency');
   const folio=await one('folios',{reservation_id:'eq.'+stay.id,select:'id,property_id,reservation_id'});
   if(!folio)return reply(200,{currency:stay.currency,entries:[],hasMore:false});
   if(!UUID.test(folio.id||'')||folio.property_id!==property||folio.reservation_id!==stay.id)
    throw Error('Folio does not match stay');
   const query=new URLSearchParams({property_id:'eq.'+property,folio_id:'eq.'+folio.id,
    select:'kind,amount_minor,created_at',order:'created_at.desc,id.desc',limit:String(FOLIO_LIMIT+1)});
   const response=await request(admin.url+'/rest/v1/folio_entries?'+query,{
    headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000)
   });
   if(!response.ok)throw Error('Folio unavailable');
   const rows=await response.json();
   if(!Array.isArray(rows)||rows.length>FOLIO_LIMIT+1||rows.some(row=>!FOLIO_KINDS.has(row?.kind)||
      !Number.isSafeInteger(row.amount_minor)||row.amount_minor<0||
      typeof row.created_at!=='string'||!Number.isFinite(Date.parse(row.created_at))))
    throw Error('Invalid folio entries');
   return reply(200,{currency:stay.currency,hasMore:rows.length>FOLIO_LIMIT,
    entries:rows.slice(0,FOLIO_LIMIT).map(row=>({kind:row.kind,amountMinor:row.amount_minor,postedAt:row.created_at}))});
  }
  const changes=new URLSearchParams({
   property_id:'eq.'+property,reservation_id:'eq.'+stay.id,requested_by:'is.null',
   select:'kind,status',order:'created_at.desc,id.desc',limit:'1'
  });
  const upstream=await request(admin.url+'/rest/v1/reservation_change_requests?'+changes,{
   headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000)
  });
  if(!upstream.ok)throw Error('Change status unavailable');
  const records=await upstream.json();
  const latest=Array.isArray(records)?records[0]:null;
  const changeStatus=latest&&['cancel','reschedule'].includes(latest.kind)&&CHANGE_STATES.has(latest.status)
   ?{kind:latest.kind,status:latest.status}:null;
  const handoffs=new URLSearchParams({property_id:'eq.'+property,reservation_id:'eq.'+stay.id,
   category:'in.(arrival_handoff,departure_handoff)',select:'category,status',order:'created_at.desc,id.desc',limit:'1'});
  const handoffResult=await request(admin.url+'/rest/v1/guest_requests?'+handoffs,{
   headers:supabaseAdminHeaders(admin),signal:AbortSignal.timeout(10000)
  });
  if(!handoffResult.ok)throw Error('Arrival or departure status unavailable');
  const handoffRows=await handoffResult.json(),lastHandoff=Array.isArray(handoffRows)?handoffRows[0]:null;
  const handoffStatus=lastHandoff&&['arrival_handoff','departure_handoff'].includes(lastHandoff.category)
   &&['open','resolved','cancelled'].includes(lastHandoff.status)
   ?{category:lastHandoff.category,status:lastHandoff.status}:null;
  return reply(200,{status:stay.status,checkIn:stay.check_in,checkOut:stay.check_out,changeStatus,handoffStatus});
 }catch{return reply(503,{error:'Stay access is temporarily unavailable. Please try again.'});}
}
