import {createHmac,timingSafeEqual} from 'node:crypto';

const SECRET=/^sk_(test|live)_[A-Za-z0-9]+$/;
const SIGNING=/^whsec_[A-Za-z0-9]+$/;
const SESSION=/^cs_(test|live)_[A-Za-z0-9]+$/;
const REFERENCE=/^hotel-[a-f0-9-]{36}$/i;
const FOLIO_REFERENCE=/^folio-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const INTENT=/^pi_[A-Za-z0-9]+$/;
const CHARGE=/^ch_[A-Za-z0-9]+$/;

export function stripeMode(secret){return typeof secret==='string'?SECRET.exec(secret)?.[1]||null:null;}

export function validateStripeSignature(rawBody,signature,secret,now=Date.now(),toleranceSeconds=300){
 if(!Buffer.isBuffer(rawBody)||rawBody.length>1024*1024||typeof signature!=='string'||signature.length>8192||!SIGNING.test(secret||''))return false;
 let timestamp=null;const signatures=[];
 for(const part of signature.split(',')){
  const index=part.indexOf('=');if(index<1)continue;
  const key=part.slice(0,index).trim(),value=part.slice(index+1).trim();
  if(key==='t'){
   if(timestamp!==null||!/^(0|[1-9]\d{0,11})$/.test(value))return false;
   timestamp=Number(value);
  }
  if(key==='v1'&&/^[a-f0-9]{64}$/i.test(value))signatures.push(value.toLowerCase());
 }
 if(timestamp===null||!signatures.length||!Number.isFinite(now)||!Number.isFinite(toleranceSeconds)||toleranceSeconds<1)return false;
 const nowSeconds=Math.floor(now/1000);
 if(Math.abs(nowSeconds-timestamp)>toleranceSeconds)return false;
 const expected=createHmac('sha256',secret).update(String(timestamp)+'.').update(rawBody).digest();
 return signatures.some(value=>{
  const received=Buffer.from(value,'hex');
  return received.length===expected.length&&timingSafeEqual(received,expected);
 });
}

export function validStripeSession(session,{reference,amountMinor,currency='NGN',environment}={}){
 const id=session?.id,mode=typeof id==='string'?SESSION.exec(id)?.[1]:null;
 // Both settlement entrypoints request an expanded PaymentIntent. An ID alone
 // cannot establish successful capture, the expected amount, currency or scope.
 const intent=session?.payment_intent;
 return !!(mode&&['test','live'].includes(environment)&&Number.isSafeInteger(amountMinor)&&amountMinor>0&&
  session.object==='checkout.session'&&session.mode==='payment'&&
  session.payment_status==='paid'&&session.status==='complete'&&
  session.client_reference_id===reference&&session.metadata?.hotel_reference===reference&&
  (REFERENCE.test(reference||'')||FOLIO_REFERENCE.test(reference||''))&&Number.isSafeInteger(session.amount_total)&&session.amount_total===amountMinor&&
  typeof session.currency==='string'&&session.currency.toUpperCase()===currency&&
  session.livemode===(environment==='live')&&mode===environment&&
  Number.isSafeInteger(session.created)&&session.created>0&&session.created<=8640000000000&&
  intent&&typeof intent==='object'&&!Array.isArray(intent)&&intent.object==='payment_intent'&&
  typeof intent.id==='string'&&INTENT.test(intent.id)&&intent.status==='succeeded'&&
  intent.amount===amountMinor&&intent.amount_received===amountMinor&&
  typeof intent.currency==='string'&&intent.currency.toUpperCase()===currency&&
  intent.livemode===(environment==='live')&&intent.metadata?.hotel_reference===reference);
}

// Charge creation time is stable provider evidence for the automatic card
// capture path, not the Checkout Session creation time or bank payout time.
export function stripeChargeEvidence(session,expected){
 if(!validStripeSession(session,expected))return null;
 const intent=session.payment_intent,charge=intent.latest_charge;
 if(!['automatic','automatic_async'].includes(intent.capture_method)||
    !charge||charge.object!=='charge'||typeof charge.id!=='string'||!CHARGE.test(charge.id)||
    charge.payment_intent!==intent.id||charge.status!=='succeeded'||charge.paid!==true||charge.captured!==true||
    charge.amount!==expected.amountMinor||charge.amount_captured!==expected.amountMinor||
    charge.currency?.toUpperCase()!==expected.currency||charge.livemode!==(expected.environment==='live')||
    !Number.isSafeInteger(charge.created)||charge.created<session.created||charge.created>8640000000000)return null;
 return {reference:expected.reference,stripe_checkout_session_id:session.id,stripe_payment_intent_id:intent.id,
  amount_minor:expected.amountMinor,currency:expected.currency,environment:expected.environment,
  paid_at:new Date(charge.created*1000).toISOString()};
}
export async function stripeRequest(path,secret,request=fetch,options={}){
 const mode=stripeMode(secret);
 if(!mode)throw Error('Stripe configuration unavailable');
 const response=await request('https://api.stripe.com/v1/'+path,{
  ...options,headers:{Authorization:'Bearer '+secret,Accept:'application/json',...options.headers},
  redirect:'error',signal:AbortSignal.timeout(12000)
 });
 const body=await response.json().catch(()=>null);
 if(!response.ok||!body||typeof body!=='object'||Array.isArray(body))throw Error('Stripe request unavailable');
 return body;
}

export async function retrieveStripeSession(id,secret,request=fetch){
 if(typeof id!=='string'||!SESSION.test(id))throw Error('Invalid Stripe session');
 const query=new URLSearchParams({'expand[]':'payment_intent.latest_charge'});
 const session=await stripeRequest('checkout/sessions/'+encodeURIComponent(id)+'?'+query,secret,request);
 if(session.id!==id||session.object!=='checkout.session')throw Error('Invalid Stripe session response');
 return session;
}

export function stripeCheckoutForm({reference,amountMinor,email,callback,expiresAt}){
 if(!REFERENCE.test(reference||'')||!Number.isSafeInteger(amountMinor)||amountMinor<=0||
    typeof email!=='string'||email.length>254||typeof callback!=='string'||!Number.isInteger(expiresAt))throw Error('Invalid Stripe checkout fields');
 const success=new URL(callback);success.searchParams.set('provider','stripe');success.searchParams.set('reference',reference);
 const cancel=new URL(success);cancel.searchParams.set('cancelled','1');
 const form=new URLSearchParams();
 form.set('mode','payment');form.set('payment_method_types[0]','card');
 form.set('line_items[0][price_data][currency]','ngn');
 form.set('line_items[0][price_data][unit_amount]',String(amountMinor));
 form.set('line_items[0][price_data][product_data][name]','Hotel reservation');
 form.set('line_items[0][quantity]','1');form.set('client_reference_id',reference);
 form.set('metadata[hotel_reference]',reference);form.set('payment_intent_data[metadata][hotel_reference]',reference);
 form.set('customer_email',email);form.set('success_url',success.href);form.set('cancel_url',cancel.href);
 form.set('expires_at',String(expiresAt));
 return form;
}

export function validStripeCheckoutResponse(body,reference,mode){
 const url=body?.url;
 try{
  const parsed=new URL(url);
  return body?.object==='checkout.session'&&SESSION.test(body.id||'')&&body.id.startsWith('cs_'+mode+'_')&&
   body.client_reference_id===reference&&body.metadata?.hotel_reference===reference&&
   body.currency?.toUpperCase()==='NGN'&&body.livemode===(mode==='live')&&
   parsed.origin==='https://checkout.stripe.com'&&!parsed.username&&!parsed.password&&
   /^\/c\/pay\/[A-Za-z0-9_-]+$/.test(parsed.pathname)&&parsed.search.length<2048&&parsed.hash.length<4096;
 }catch{return false;}
}
