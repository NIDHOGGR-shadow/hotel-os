import {createHmac,timingSafeEqual} from 'node:crypto';

const REF=/^[A-Za-z0-9.=-]{1,120}$/;
const UINT64_MAX=18446744073709551615n;
const HEX=/^[a-f0-9]{128}$/;
const SIGNATURE=/^v1=whk_[A-Za-z0-9_-]+:([a-f0-9]{128})$/;

export function paymentMode(key){
 return typeof key==='string'&&/^sk_(test|live)_[A-Za-z0-9]+$/.test(key)?key.split('_')[1]:null;
}
export function isNonProduction(env){return env.VERCEL_ENV==='preview'||env.VERCEL_ENV==='development';}

// Paystack IDs are uint64, not necessarily safe JavaScript Numbers. Node 22
// exposes the original JSON token in the reviver. Never round a provider ID.
export async function readProviderJson(response){
 return JSON.parse(await response.text(),(key,value,context)=>{
  if(key==='id'&&typeof value==='number'&&!Number.isSafeInteger(value)&&/^\d+$/.test(context?.source||''))return context.source;
  return value;
 });
}
export function transactionId(value){
 if(typeof value==='number')return Number.isSafeInteger(value)&&value>0?String(value):null;
 if(typeof value!=='string'||!(/^[1-9]\d{0,19}$/).test(value))return null;
 return BigInt(value)<=UINT64_MAX?value:null;
}
export function validPaidAt(value){
 return typeof value==='string'&&value.length<=64&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&Number.isFinite(Date.parse(value))?value:null;
}
export function verifiedCharge(tx,reference,key){
 const mode=paymentMode(key),id=transactionId(tx?.id);
 if(!tx||typeof tx!=='object'||Array.isArray(tx)||!mode||!id||typeof reference!=='string'||!REF.test(reference)||
    tx.reference!==reference||tx.status!=='success'||tx.domain!==mode||
    !Number.isSafeInteger(tx.amount)||tx.amount<=0||typeof tx.currency!=='string'||!/^[A-Z]{3}$/.test(tx.currency))return null;
 return {reference,paystack_transaction_id:id,amount_minor:tx.amount,currency:tx.currency,environment:mode,paid_at:validPaidAt(tx.paid_at)};
}
export function sameCharge(stored,expected){
 return !!(stored&&expected&&stored.reference===expected.reference&&
  transactionId(stored.paystack_transaction_id)===expected.paystack_transaction_id&&
  stored.amount_minor===expected.amount_minor&&stored.currency===expected.currency&&stored.environment===expected.environment);
}

// An acknowledged INSERT with ignore-duplicates does not prove an existing
// reference matches. Read the durable row before allowing settlement/redeem.
export async function persistVerifiedCharge(base,headers,charge,request){
 const stored=await request(base+'/rest/v1/paystack_verified_charges?on_conflict=reference',{
  method:'POST',headers:{...headers,Prefer:'resolution=ignore-duplicates,return=minimal'},
  body:JSON.stringify(charge),signal:AbortSignal.timeout(10000)
 });
 if(!stored.ok)throw Error('Payment record could not be saved');
 const read=await request(base+'/rest/v1/paystack_verified_charges?reference=eq.'+encodeURIComponent(charge.reference)+'&select=reference,paystack_transaction_id,amount_minor,currency,environment,paid_at&limit=2',{
  method:'GET',headers,signal:AbortSignal.timeout(10000)
 });
 if(!read.ok)throw Error('Payment record could not be read');
 const rows=await read.json();
 if(!Array.isArray(rows)||rows.length!==1)throw Error('Payment record missing or ambiguous');
 return sameCharge(rows[0],charge);
}
function matchesHmac(secret,content,signature){
 if(typeof secret!=='string'||!secret||typeof signature!=='string'||!HEX.test(signature))return false;
 return timingSafeEqual(createHmac('sha512',secret).update(content).digest(),Buffer.from(signature,'hex'));
}
export function validatePaystackSignature(rawBody,headers,env,now=Date.now()){
 if(!Buffer.isBuffer(rawBody)||rawBody.length>128*1024||!Number.isFinite(now))return false;
 const modern=headers?.['paystack-signature'],legacy=headers?.['x-paystack-signature'];
 if(Array.isArray(modern)||Array.isArray(legacy))return false;
 if(env.PAYSTACK_WEBHOOK_SECRET&&modern!==undefined){
  if(typeof modern!=='string'||modern.length>8192)return false;
  const parts=modern.split(',').map(x=>x.trim());
  const timestamps=parts.filter(x=>x.startsWith('t='));
  if(timestamps.length!==1||!/^t=(0|[1-9]\d*)$/.test(timestamps[0]))return false;
  const timestamp=Number(timestamps[0].slice(2));
  if(!Number.isSafeInteger(timestamp)||Math.abs(now/1000-timestamp)>300)return false;
  const signed=Buffer.concat([Buffer.from(String(timestamp)+'.'),rawBody]);
  return parts.some(part=>{const match=SIGNATURE.exec(part);return !!match&&matchesHmac(env.PAYSTACK_WEBHOOK_SECRET,signed,match[1]);});
 }
 // Explicit opt-in after the provider signing-secret migration is verified.
 if(env.PAYSTACK_REQUIRE_MODERN_SIGNATURE==='true')return false;
 return matchesHmac(env.PAYSTACK_SECRET_KEY,rawBody,legacy);
}
