'use strict';
// Video goes directly to the scoped Supabase bucket. Profile publication is
// a separate, versioned RPC that checks the stored object and its metadata.
(()=>{
 const types={'video/mp4':'mp4','video/webm':'webm'},max=5*1024*1024;
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
 const allowed=scope=>staffCurrent(scope)&&['owner','manager'].includes(scope.role);
 function validPath(property,path){
  if(path==='')return true;
  if(!UUID.test(property||'')||typeof path!=='string')return false;
  const prefix=property+'/property-video/',parts=path.slice(prefix.length).split('.');
  return path.startsWith(prefix)&&parts.length===2&&UUID.test(parts[0])&&['mp4','webm'].includes(parts[1]);
 }
 function url(scope,path){
  return path&&validPath(scope.property,path)&&/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config?.supabaseUrl||'')?config.supabaseUrl+'/storage/v1/object/public/hotel-promo-video/'+path:null;
 }
 async function signature(file){
  if(!(file instanceof File)||!Object.hasOwn(types,file.type))throw Error('Select an MP4 or WebM video.');
  if(file.size<12||file.size>max)throw Error('Welcome videos must be no larger than 5 MB.');
  const b=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const mp4=b[4]===102&&b[5]===116&&b[6]===121&&b[7]===112,webm=b[0]===26&&b[1]===69&&b[2]===223&&b[3]===163;
  if(file.type==='video/mp4'?!mp4:!webm)throw Error('The selected file is not a valid video of that type.');
  return types[file.type];
 }
 async function prepare(file){
  const ext=await signature(file);
  const video=document.createElement('video'),src=URL.createObjectURL(file);
  try{
   const meta=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>finish(Error('This video could not be read.')),12000);
    let settled=false;
    function finish(error){if(settled)return;settled=true;clearTimeout(timer);video.onloadeddata=video.onerror=null;if(error)reject(error);else resolve({duration:video.duration,width:video.videoWidth,height:video.videoHeight});}
    video.muted=true;video.playsInline=true;video.preload='auto';
    video.onloadeddata=()=>finish();video.onerror=()=>finish(Error('This video cannot be played by your browser.'));
    video.src=src;video.load();
   });
   if(!Number.isFinite(meta.duration)||meta.duration<1||meta.duration>30||!Number.isInteger(meta.width)||!Number.isInteger(meta.height)||Math.min(meta.width,meta.height)<180||Math.max(meta.width,meta.height)>1920||Math.min(meta.width,meta.height)>1080)throw Error('Choose a video of 1–30 seconds, up to 1080p.');
   return {ext,...meta};
  }finally{video.pause();video.removeAttribute('src');video.load();URL.revokeObjectURL(src);}
 }
 async function upload(scope,file){
  if(!allowed(scope))throw Error('Only an owner or manager can upload video.');
  const ready=await prepare(file);if(!allowed(scope))throw Error('Staff session changed.');
  const token=await withToken();if(!allowed(scope))throw Error('Staff session changed.');
  const path=scope.property+'/property-video/'+crypto.randomUUID()+'.'+ready.ext;
  if(!url(scope,path))throw Error('Invalid video destination.');
  const response=await fetch(config.supabaseUrl+'/storage/v1/object/hotel-promo-video/'+path,{method:'POST',headers:{apikey:config.anonKey,Authorization:'Bearer '+token,'Content-Type':file.type,'cache-control':'3600','x-upsert':'false'},body:file,signal:AbortSignal.timeout(65000)});
  if(!response.ok)throw Error('Video upload was not confirmed. Check the file size and access.');
  if(!allowed(scope))throw Error('Staff session changed before the video could be published.');
  return path;
 }
 window.HotelPropertyVideo=Object.freeze({validPath,url,signature,prepare,upload});
})();
