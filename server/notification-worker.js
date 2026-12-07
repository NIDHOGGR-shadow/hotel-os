import {timingSafeEqual} from 'node:crypto';
import {drainNotificationQueue} from './notification-outbox.js';

function reply(res,status,body){res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');return res.status(status).json(body);}
function authorized(req,secret){
 const value=req.headers?.authorization??req.headers?.Authorization;
 const token=typeof value==='string'?value.match(/^Bearer\s+(\S+)$/i)?.[1]:null;
 if(typeof secret!=='string'||secret.length<32||typeof token!=='string')return false;
 const a=Buffer.from(token),b=Buffer.from(secret);
 return a.length===b.length&&timingSafeEqual(a,b);
}

export async function handleNotificationWorker(req,res,env=process.env,request=fetch){
 if(req.method!=='POST'){res.setHeader('Allow','POST');return reply(res,405,{error:'Method not allowed'});}
 if(!env.HOTEL_NOTIFICATION_WORKER_SECRET||!authorized(req,env.HOTEL_NOTIFICATION_WORKER_SECRET))
  return reply(res,403,{error:'Worker authorization required'});
 const result=await drainNotificationQueue({env,request});
 if(result.status==='not_configured'||result.status==='unavailable')return reply(res,503,{error:'Notification worker unavailable'});
 return reply(res,200,{processed:result.claimed,accepted:result.accepted,retried:result.retried,failed:result.failed});
}
