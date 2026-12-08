// Service identifiers are not user sessions, receipts, or authority to fulfill.
// The deployed Worthkind service verifies Ed25519 signatures and scope.
const BASE='https://hknumofcnaywhepntnbb.supabase.co/functions/v1/service-identity';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TYPES=Object.freeze({stay:1,food:3});
const MAX_RESPONSE=128*1024;
export class ServiceIdentityError extends Error{
 constructor(status=503){super('Service identity unavailable');this.status=status}
}
function canonicalBytes(value,size){
 if(typeof value!=='string'||!/^[A-Za-z0-9_-]+$/.test(value))return null;
 const b=Buffer.from(value,'base64url');
 return b.length===size&&b.toString('base64url')===value?b:null;
}
function tokenBytes(token){
 return typeof token==='string'&&token.length===142&&token.startsWith('WK1.')?canonicalBytes(token.slice(4),103):null;
}
function config(env,tenantId){
 const environment=env.VERCEL_ENV==='production'?'live':['preview','development'].includes(env.VERCEL_ENV)?'test':null;
 const key=env.WK_IDENTITY_API_KEY;
 if(env.HOTEL_WORTHKIND_IDENTITY_ENABLED!=='true'||!environment||
    !UUID.test(tenantId||'')||env.HOTEL_PROPERTY_ID?.toLowerCase()!==tenantId||
    typeof key!=='string'||key.length!==46||!key.startsWith('wk_')||!canonicalBytes(key.slice(3),32))throw new ServiceIdentityError();
 return {key,environment};
}
function validIdentity(identity,token,cfg,tenantId,type,recordId){
 const b=tokenBytes(token);
 if(!b||!identity||identity.version!==1||identity.product!=='hotel-os'||identity.environment!==cfg.environment||
    identity.tenantId!==tenantId||!Object.hasOwn(TYPES,identity.type)||!UUID.test(identity.recordId||'')||
    (type!==undefined&&identity.type!==type)||(recordId!==undefined&&identity.recordId!==recordId)||
    !Number.isInteger(identity.keyId)||identity.keyId<1||identity.keyId>65535)return false;
 // Header agreement is a response integrity check, never local signature verification.
 return b[0]===(cfg.environment==='live'?2:1)&&b.readUInt16BE(1)===1&&b.readUInt16BE(3)===TYPES[identity.type]&&
  b.readUInt16BE(5)===identity.keyId&&b.subarray(7,23).toString('hex')===tenantId.replaceAll('-','')&&
  b.subarray(23,39).toString('hex')===identity.recordId.replaceAll('-','');
}
async function invoke(path,payload,cfg,request){
 try{
  const response=await request(BASE+path,{method:'POST',headers:{Authorization:'Bearer '+cfg.key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify(payload),redirect:'error',signal:AbortSignal.timeout(6000)});
  if(response.status!==200)throw new ServiceIdentityError([403,404,422].includes(response.status)?response.status:503);
  if(!response.headers.get('content-type')?.toLowerCase().startsWith('application/json')||!response.body)throw new ServiceIdentityError();
  const reader=response.body.getReader();let size=0;const chunks=[];
  try{
   for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_RESPONSE){await reader.cancel();throw new ServiceIdentityError()}chunks.push(Buffer.from(value))}
  }finally{reader.releaseLock()}
  const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(!result||typeof result!=='object'||Array.isArray(result))throw new ServiceIdentityError();
  return result;
 }catch(error){if(error instanceof ServiceIdentityError)throw error;throw new ServiceIdentityError()}
}
export async function resolveServiceIdentity({env,tenantId,token},request=fetch){
 if(!tokenBytes(token))throw new ServiceIdentityError(422);
 const cfg=config(env,tenantId);
 const result=await invoke('/v1/identities/resolve',{tenantId,token},cfg,request);
 if(!validIdentity(result.identity,token,cfg,tenantId))throw new ServiceIdentityError();
 return result.identity;
}
function validQr(data){
 const prefix='data:image/png;base64,';
 if(typeof data!=='string'||data.length>MAX_RESPONSE||!data.startsWith(prefix))return false;
 const value=data.slice(prefix.length),b=Buffer.from(value,'base64');
 return b.length>=45&&b.toString('base64')===value&&b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&
  b.readUInt32BE(8)===13&&b.toString('ascii',12,16)==='IHDR'&&b.readUInt32BE(16)===488&&b.readUInt32BE(20)===488&&
  b.subarray(-12,-4).equals(Buffer.from([0,0,0,0,73,69,78,68]));
}
export async function receiptIdentityFields({env,tenantId,type,recordId},request=fetch){
 if(env.HOTEL_WORTHKIND_IDENTITY_ENABLED!=='true')return {};
 try{
  const cfg=config(env,tenantId);
  if(!Object.hasOwn(TYPES,type)||!UUID.test(recordId||''))throw new ServiceIdentityError();
  const result=await invoke('/v1/identities/issue',{tenantId,type,recordId,includeQr:true},cfg,request);
  if(!validIdentity(result.identity,result.token,cfg,tenantId,type,recordId)||!validQr(result.qrDataUrl))throw new ServiceIdentityError();
  return {serviceIdentityStatus:'ready',serviceIdentityToken:result.token,serviceIdentityQr:result.qrDataUrl};
 }catch{return {serviceIdentityStatus:'unavailable'}}
}
