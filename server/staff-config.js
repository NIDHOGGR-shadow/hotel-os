import {supabaseUrl,supabasePublishableKey} from './supabase-keys.js';
// Supabase publishable/anon keys are intentionally public; the service-role key never leaves the server.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export function driveConfig(env){
 const clientId=env.HOTEL_GOOGLE_DRIVE_CLIENT_ID,apiKey=env.HOTEL_GOOGLE_PICKER_API_KEY,appId=env.HOTEL_GOOGLE_CLOUD_PROJECT_NUMBER;
 if(typeof clientId!=='string'||!/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)||typeof apiKey!=='string'||!/^AIza[A-Za-z0-9_-]{20,80}$/.test(apiKey)||typeof appId!=='string'||!/^[0-9]{6,20}$/.test(appId))return null;
 return {clientId,apiKey,appId};
}
export default function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'Method not allowed'});}
  const url=supabaseUrl(process.env);
  const key=supabasePublishableKey(process.env);
  const propertyId=process.env.HOTEL_PROPERTY_ID;
  if(!url||!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)||!key||!UUID.test(propertyId||''))
    return res.status(503).json({error:'Hotel staff access is awaiting its dedicated property configuration.'});
  const drive=driveConfig(process.env);
  return res.status(200).json({supabaseUrl:url,anonKey:key,propertyId,...(drive?{mediaDrive:drive}:{})});
}
