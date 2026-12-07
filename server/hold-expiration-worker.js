import {timingSafeEqual} from 'node:crypto';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';

const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;

function reply(res,status,body){
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 return res.status(status).json(body);
}

function authorized(req,secret){
 const value=req.headers?.authorization??req.headers?.Authorization;
 const token=typeof value==='string'?value.match(/^Bearer\s+(\S+)$/i)?.[1]:null;
 if(typeof secret!=='string'||secret.length<32||typeof token!=='string')return false;
 const supplied=Buffer.from(token),expected=Buffer.from(secret);
 return supplied.length===expected.length&&timingSafeEqual(supplied,expected);
}

export async function handleHoldExpirationWorker(req,res,env=process.env,request=fetch){
 if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(res,405,{error:'Method not allowed'});}
 if(!authorized(req,env.HOTEL_HOLD_EXPIRY_WORKER_SECRET))return reply(res,403,{error:'Worker authorization required'});
 if(env.HOTEL_HOLD_EXPIRY_ENABLED!=='true')return reply(res,503,{error:'Hold expiration worker is disabled'});
 const property=typeof env.HOTEL_PROPERTY_ID==='string'?env.HOTEL_PROPERTY_ID.toLowerCase():'';
 const db=supabaseAdminConfig(env);
 if(!UUID.test(property)||!db)return reply(res,503,{error:'Hold expiration worker is not configured'});
 try{
  const result=await request(db.url+'/rest/v1/rpc/hotel_expire_checkout_holds',{
   method:'POST',headers:supabaseAdminHeaders(db),body:JSON.stringify({p_property:property,p_batch:100}),
   signal:AbortSignal.timeout(12000)
  });
  if(!result.ok)return reply(res,503,{error:'Hold expiration is temporarily unavailable'});
  const processed=await result.json();
  if(!Number.isInteger(processed)||processed<0||processed>100)
   return reply(res,503,{error:'Hold expiration returned an invalid result'});
  return reply(res,200,{processed,batchLimit:100});
 }catch{return reply(res,503,{error:'Hold expiration is temporarily unavailable'});}
}
