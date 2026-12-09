'use strict';
// Import selected bytes into the same existing authorized upload flow.
// Links are fetched by the administrator's browser, never by a server-side
// URL proxy. No private Google token or third-party URL is published.
(()=>{
 const types=Object.freeze({image:Object.freeze(['image/jpeg','image/png','image/webp']),video:Object.freeze(['video/mp4','video/webm'])});
 const limits=Object.freeze({image:25*1024*1024,video:5*1024*1024});
 const extensions={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/webm':'webm'};
 const selections=new WeakMap(),scopeName='https://www.googleapis.com/auth/drive.file';
 const authorized=scope=>staffCurrent(scope)&&['owner','manager'].includes(scope.role);
 function linkUrl(value){
  let u;try{u=new URL(String(value).trim());}catch{throw Error('Enter a valid direct HTTPS media link.');}
  const host=u.hostname.toLowerCase();
  if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||!host.includes('.')||host.endsWith('.')||/^\d+(?:\.\d+){3}$/.test(host)||host.includes(':')||/(^|\.)(?:localhost|local|internal|home|lan|test|invalid)$/.test(host)||u.href.length>4096)throw Error('Use a public HTTPS media link, without sign-in credentials.');
  return u.href;
 }
 function filename(value,type){
  const clean=String(value||'Imported media').replace(/[\x00-\x1f\x7f/\\]/g,' ').trim().slice(0,90);
  return (clean.replace(/\.[A-Za-z0-9]{1,8}$/,'')||'Imported media')+'.'+extensions[type];
 }
 async function responseFile(response,kind,name,current=()=>true){
  const max=limits[kind];if(!max)throw Error('Unsupported media type.');
  if(!response.ok)throw Error('Could not download this file. Check its sharing permissions.');
  const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
  if(!types[kind].includes(type)){await response.body?.cancel().catch(()=>{});throw Error(kind==='video'?'Select an MP4 or WebM video.':'Select a JPG, PNG or WebP image. Links must point directly to the file.');}
  const size=response.headers.get('content-length');
  if(size!==null&&(!/^\d+$/.test(size)||Number(size)>max)){await response.body?.cancel().catch(()=>{});throw Error('The selected file exceeds the upload limit.');}
  if(!response.body)throw Error('The file could not be downloaded.');
  const reader=response.body.getReader(),parts=[];let total=0;
  try{
   for(;;){
    if(!current())throw Error('The selection was cancelled or staff access changed.');
    const {done,value}=await reader.read();if(done)break;
    total+=value.byteLength;if(total>max)throw Error('The selected file exceeds the upload limit.');parts.push(value);
   }
   if(!total||!current())throw Error('The selected file is empty or the selection was cancelled.');
   return new File(parts,filename(name,type),{type});
  }catch(e){try{await reader.cancel();}catch{}throw e;}
  finally{reader.releaseLock();}
 }
 async function importLink(value,kind,current,signal){
  const url=linkUrl(value);let response;
  try{response=await fetch(url,{method:'GET',mode:'cors',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',signal});}
  catch{throw Error('This link cannot be imported directly. Choose a downloadable file from your device or Google Drive.');}
  const path=new URL(url).pathname;return responseFile(response,kind,path.split('/').pop(),current);
 }
 function driveConfig(){try{const d=config?.mediaDrive;return d&&/^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(d.clientId)&&/^AIza[A-Za-z0-9_-]{20,80}$/.test(d.apiKey)&&/^[0-9]{6,20}$/.test(d.appId)?d:null;}catch{return null;}}
 let libraries=null,driveBusy=false;
 function script(src){
  return new Promise((resolve,reject)=>{
   const node=document.createElement('script');let timer;
   const finish=error=>{clearTimeout(timer);node.onload=node.onerror=null;if(error){node.remove();reject(error);}else resolve();};
   node.src=src;node.async=true;node.referrerPolicy='strict-origin';node.onload=()=>finish();node.onerror=()=>finish(Error('Google Drive could not be loaded.'));
   timer=setTimeout(()=>finish(Error('Google Drive is not responding.')),20000);document.head.append(node);
  });
 }
 function loadGoogle(){
  if(!libraries)libraries=(async()=>{
   if(!window.google?.accounts?.oauth2)await script('https://accounts.google.com/gsi/client');
   if(!window.gapi)await script('https://apis.google.com/js/api.js');
   if(!window.google?.picker)await new Promise((resolve,reject)=>window.gapi.load('picker',{callback:resolve,onerror:()=>reject(Error('Google Drive picker could not load.')),timeout:15000,ontimeout:()=>reject(Error('Google Drive picker timed out.'))}));
   if(!window.google?.accounts?.oauth2||!window.google?.picker)throw Error('Google Drive is unavailable.');
  })().catch(e=>{libraries=null;throw e;});
  return libraries;
 }
 function readyGoogle(){return !!(window.google?.accounts?.oauth2&&window.google?.picker);}
 // Request the narrow drive.file grant only from a real user gesture. The access
 // token stays in this selection closure and is never stored or sent to Hotel OS.
 function chooseDrive(d,kind,max,current,signal){
  if(driveBusy)throw Error('Finish the other Google Drive selection first.');
  if(!readyGoogle())throw Error('Google Drive is not ready.');
  driveBusy=true;
  return new Promise((resolve,reject)=>{
   let picker=null,token='',done=false,picking=false,timer;
   const finish=(error,files)=>{
    if(done)return;done=true;driveBusy=false;clearTimeout(timer);signal?.removeEventListener('abort',cancel);
    try{picker?.setVisible(false);}catch{}token='';picker=null;
    if(error)reject(error);else resolve(files||[]);
   };
   const cancel=()=>finish(Error('Selection cancelled.'));
   if(signal?.aborted){cancel();return;}signal?.addEventListener('abort',cancel,{once:true});
   timer=setTimeout(()=>finish(Error('Google Drive selection expired. Try again.')),180000);
   const g=window.google,p=g.picker;
   try{
    const client=g.accounts.oauth2.initTokenClient({client_id:d.clientId,scope:scopeName,include_granted_scopes:false,
     error_callback:()=>finish(Error('Google sign-in was cancelled or blocked.')),
     callback:response=>{
      if(done)return;
      if(!current()||response.error||!response.access_token||!g.accounts.oauth2.hasGrantedAllScopes(response,scopeName)){finish(Error('Google Drive access was not granted.'));return;}
      token=response.access_token;
      try{
       const view=new p.DocsView(p.ViewId.DOCS).setIncludeFolders(false).setSelectFolderEnabled(false).setMimeTypes(types[kind].join(',')).setMode(p.DocsViewMode.LIST);
       let builder=new p.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(d.apiKey).setAppId(d.appId).setOrigin(location.origin).setMaxItems(max);
       if(max>1)builder=builder.enableFeature(p.Feature.MULTISELECT_ENABLED);
       picker=builder.setCallback(async result=>{
        if(done||!current()){cancel();return;}
        if(result.action===p.Action.CANCEL){finish(null,[]);return;}
        if(result.action!==p.Action.PICKED||picking)return;picking=true;
        try{
         const docs=result.docs;if(!Array.isArray(docs)||!docs.length||docs.length>max)throw Error('Choose the permitted number of media files.');
         const files=[];
         for(const doc of docs){
          if(!current()||done)throw Error('Selection cancelled.');
          if(typeof doc.id!=='string'||!/^[A-Za-z0-9_-]{1,200}$/.test(doc.id)||!types[kind].includes(doc.mimeType))throw Error('Unsupported Google Drive file.');
          const headers={Authorization:'Bearer '+token};
          if(typeof doc.resourceKey==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(doc.resourceKey))headers['X-Goog-Drive-Resource-Keys']=doc.id+'/'+doc.resourceKey;
          const url='https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(doc.id)+'?alt=media&supportsAllDrives=true';
          const response=await fetch(url,{headers,credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal});
          files.push(await responseFile(response,kind,doc.name,()=>!done&&current()));
         }
         finish(null,files);
        }catch(error){finish(error);}
       }).build();
       picker.setVisible(true);
      }catch(error){finish(Error('Google Drive picker could not open. Check the connection and try again.'));}
     }});
    client.requestAccessToken({prompt:''});
   }catch(e){finish(Error('Google Drive authorization could not start.'));}
  });
 }
 function files(input){if(!input)return [];const s=selections.get(input);return s?.imported?[...s.imported]:Array.from(input.files||[]);}
 function pending(input){return !!selections.get(input)?.controller;}
 function clear(input){if(!input)return;const s=selections.get(input);if(s){s.controller?.abort();s.controller=null;s.imported=null;s.generation++;s.status.textContent='';s.link.value='';s.sync?.();}input.value='';}
 function clearAll(){for(const input of document.querySelectorAll('input[data-hotel-media-source]'))clear(input);}
 function attach(input,{kind='image',max=1,available=()=>true}={}){
  if(!input||selections.has(input)||!types[kind])return;
  max=Math.max(1,Math.min(7,max));
  const panel=document.createElement('details');panel.className='media-source-options';
  const summary=document.createElement('summary');summary.textContent='Import from a link or Drive';
  const row=document.createElement('div');row.className='media-source-row';
  const label=document.createElement('label');label.textContent='Direct media link';
  const link=document.createElement('input');link.type='url';link.inputMode='url';link.maxLength=4096;link.placeholder='https://…';link.autocomplete='off';label.append(link);
  // URL input is not part of the profile payload. Do not let a malformed,
  // unused URL block the existing form's save action.
  link.type='text';
  const importBtn=document.createElement('button');importBtn.type='button';importBtn.className='button outline';importBtn.textContent='Import link';
  const drive=document.createElement('button');drive.type='button';drive.className='button outline';drive.textContent='Choose from Google Drive';drive.hidden=true;
  const cancel=document.createElement('button');cancel.type='button';cancel.className='button outline';cancel.textContent='Cancel import';cancel.hidden=true;
  const reset=document.createElement('button');reset.type='button';reset.className='button outline';reset.textContent='Clear selection';
  const status=document.createElement('p');status.className='helper';status.setAttribute('role','status');
  const hint=document.createElement('p');hint.className='helper';hint.textContent='The device file picker can also open connected cloud folders. Links must allow direct download.';
  row.append(label,importBtn,drive,cancel,reset);panel.append(summary,row,status,hint);
  const parent=input.closest('label')||input;parent.after(panel);input.dataset.hotelMediaSource='true';
  const s={imported:null,controller:null,generation:0,status,link,sync};selections.set(input,s);
  const canUse=()=>input.isConnected&&!input.matches(':disabled')&&available();
  function sync(){drive.hidden=!driveConfig();importBtn.disabled=!!s.controller;drive.disabled=!!s.controller;cancel.hidden=!s.controller;reset.disabled=!!s.controller;}
  function apply(next){
   if(!next.length){status.textContent='No file selected.';return;}
   const combined=max>1?[...files(input),...next]:next.slice(0,1);
   if(combined.length>max)throw Error('Select no more than '+max+' files.');
   s.imported=combined;input.value='';link.value='';
   status.textContent=combined.length===1?'Selected: '+combined[0].name:combined.length+' files selected.';
  }
  async function start(fn,timeout=65000){
   if(s.controller||!canUse())return;
   const scope=staffScope();if(!authorized(scope))return;
   const controller=new AbortController(),generation=++s.generation;
   s.controller=controller;const timer=setTimeout(()=>controller.abort(),timeout);
   const current=()=>s.generation===generation&&s.controller===controller&&!controller.signal.aborted&&canUse()&&authorized(scope);
   status.textContent='Importing media…';sync();
   try{const selected=await fn(current,controller.signal);if(current())apply(selected);}
   catch(e){if(s.generation===generation&&authorized(scope))status.textContent=controller.signal.aborted?'Import cancelled or timed out.':e?.message||'Media import failed.';}
   finally{clearTimeout(timer);if(s.controller===controller){s.controller=null;sync();}}
  }
  panel.addEventListener('toggle',sync);
  input.addEventListener('change',()=>{s.controller?.abort();s.controller=null;s.imported=null;s.generation++;status.textContent=input.files?.length?input.files.length+' file(s) selected.':'';sync();});
  cancel.addEventListener('click',()=>s.controller?.abort());
  reset.addEventListener('click',()=>{clear(input);sync();});
  importBtn.addEventListener('click',()=>void start(async(current,signal)=>[await importLink(link.value,kind,current,signal)]));
  drive.addEventListener('click',()=>{
   if(s.controller||!canUse())return;
   const d=driveConfig();if(!d)return;
   if(!readyGoogle()){
    drive.disabled=true;status.textContent='Connecting to Google Drive…';
    void loadGoogle().then(()=>{if(canUse())status.textContent='Google Drive is ready. Choose your files.';}).catch(e=>{if(canUse())status.textContent=e.message;}).finally(sync);
    return;
   }
   void start((current,signal)=>chooseDrive(d,kind,max>1?Math.max(1,max-files(input).length):1,current,signal),185000);
  });
  sync();
 }
 window.HotelMediaSources=Object.freeze({attach,files,pending,clear,clearAll,linkUrl,responseFile,importLink});
})();
