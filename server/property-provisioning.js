import {timingSafeEqual} from 'node:crypto';
import {supabaseAdminConfig,supabaseAdminHeaders} from './supabase-admin.js';

const UUID4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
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
function parseBody(input){
 let body=input;
 if(typeof body==='string'){
  if(body.length>3000)return null;
  try{body=JSON.parse(body);}catch{return null;}
 }
 if(!body||typeof body!=='object'||Array.isArray(body)||
    Object.keys(body).some(key=>!['name','timezone','ownerEmail','requestKey'].includes(key)))return null;
 const name=typeof body.name==='string'?body.name.trim():'';
 const timezone=typeof body.timezone==='string'?body.timezone.trim():'';
 const ownerEmail=typeof body.ownerEmail==='string'?body.ownerEmail.trim().toLowerCase():'';
 const requestKey=typeof body.requestKey==='string'?body.requestKey.toLowerCase():'';
 if(name.length<2||name.length>140||timezone.length<2||timezone.length>80||
    !EMAIL.test(ownerEmail)||ownerEmail.length>254||!UUID4.test(requestKey))return null;
 try{new Intl.DateTimeFormat('en',{timeZone:timezone});}catch{return null;}
 return {name,timezone,ownerEmail,requestKey};
}

export async function handlePropertyProvisioning(req,res,env=process.env,request=fetch){
 if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(res,405,{error:'Method not allowed'});}
 if(!authorized(req,env.HOTEL_PROPERTY_PROVISIONING_SECRET))return reply(res,403,{error:'Provisioning authorization required'});
 if(env.HOTEL_PROPERTY_PROVISIONING_ENABLED!=='true')return reply(res,503,{error:'Property provisioning is disabled'});
 const contentType=req.headers?.['content-type'];
 if(typeof contentType!=='string'||contentType.split(';')[0].trim().toLowerCase()!=='application/json')
  return reply(res,415,{error:'JSON required'});
 const body=parseBody(req.body);
 if(!body)return reply(res,422,{error:'Invalid property provisioning request'});
 const db=supabaseAdminConfig(env);
 if(!db)return reply(res,503,{error:'Property provisioning is not configured'});
 try{
  const response=await request(db.url+'/rest/v1/rpc/hotel_provision_property',{
   method:'POST',headers:supabaseAdminHeaders(db),body:JSON.stringify({
    p_name:body.name,p_timezone:body.timezone,p_owner_email:body.ownerEmail,p_request_key:body.requestKey
   }),signal:AbortSignal.timeout(12000)
  });
  const result=await response.json().catch(()=>null);
  if(!response.ok){
   if(result?.code==='22023')return reply(res,422,{error:'Invalid property provisioning request'});
   if(result?.code==='23505')return reply(res,409,{error:'Provisioning request key was already used for different details'});
   return reply(res,503,{error:'Property provisioning is temporarily unavailable'});
  }
  if(typeof result!=='string'||!UUID.test(result))return reply(res,503,{error:'Property provisioning is temporarily unavailable'});
  return reply(res,200,{propertyId:result});
 }catch{return reply(res,503,{error:'Property provisioning is temporarily unavailable'});}
}
