import {createHmac} from 'node:crypto';
import {isIP} from 'node:net';
import {supabaseAdminHeaders} from './supabase-admin.js';

function clientAddress(req,env){
 const forwarded=env.VERCEL==='1'
  ?(typeof req.headers?.['x-vercel-forwarded-for']==='string'?req.headers['x-vercel-forwarded-for']:
    typeof req.headers?.['x-forwarded-for']==='string'?req.headers['x-forwarded-for']:'')
  :'';
 const address=(forwarded||req.socket?.remoteAddress||'').split(',')[0].trim();
 return isIP(address)?address:'unknown';
}

export function publicRoomRateLimitKey(db,req,scope,env=process.env){
 return createHmac('sha256',db.key)
  .update('hotel-public-room-rate:'+db.property.toLowerCase()+':'+scope+':'+clientAddress(req,env))
  .digest('hex');
}

export async function consumePublicRoomRateLimit(db,req,scope,env=process.env,request=fetch){
 const response=await request(db.url+'/rest/v1/rpc/hotel_consume_public_room_rate_limit',{
  method:'POST',headers:supabaseAdminHeaders(db),
  body:JSON.stringify({p_property:db.property,p_scope:scope,p_subject_key:publicRoomRateLimitKey(db,req,scope,env)}),
  signal:AbortSignal.timeout(8000)
 });
 const result=await response.json().catch(()=>null);
 if(!response.ok&&result?.message==='Public request rate exceeded'){
  const seconds=Number.parseInt(result.details||'',10);
  return {limited:true,retryAfter:Number.isSafeInteger(seconds)?Math.max(1,Math.min(3600,seconds)):3600};
 }
 if(!response.ok||result!==true)return {unavailable:true};
 return {allowed:true};
}
