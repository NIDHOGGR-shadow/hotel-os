/* QR decoding only. Camera frames remain on the staff device. */
'use strict';(()=>{
 let loading=null;
 function loadSoftware(){
  if(typeof window.jsQR==='function')return Promise.resolve(window.jsQR);
  if(loading)return loading;
  loading=new Promise((resolve,reject)=>{
   const script=document.createElement('script');
   script.src='/receipt-qr-decoder.js';script.async=true;
   let settled=false;
   const finish=ok=>{
    if(settled)return;settled=true;clearTimeout(timer);
    script.onload=null;script.onerror=null;script.remove();
    if(ok&&typeof window.jsQR==='function')resolve(window.jsQR);
    else reject(Error('QR decoder unavailable. Enter the receipt ID instead.'));
   };
   const timer=setTimeout(()=>finish(false),8000);
   script.onload=()=>finish(true);script.onerror=()=>finish(false);
   document.head.appendChild(script);
  }).catch(error=>{loading=null;throw error;});
  return loading;
 }
 async function softwareDetector(){
  const decode=await loadSoftware();
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw Error('QR decoding is unavailable. Enter the receipt ID instead.');
  return video=>{
   if(video.readyState<2||!video.videoWidth||!video.videoHeight)return [];
   const scale=Math.min(1,960/Math.max(video.videoWidth,video.videoHeight));
   const w=Math.max(1,Math.round(video.videoWidth*scale)),h=Math.max(1,Math.round(video.videoHeight*scale));
   if(canvas.width!==w)canvas.width=w;
   if(canvas.height!==h)canvas.height=h;
   ctx.drawImage(video,0,0,w,h);
   const pixels=ctx.getImageData(0,0,w,h);
   const code=decode(pixels.data,w,h,{inversionAttempts:'attemptBoth'});
   return typeof code?.data==='string'?[{rawValue:code.data}]:[];
  };
 }
 async function create(){
  let native=null,software=null;
  try{
   if(typeof window.BarcodeDetector==='function'){
    const supports=typeof window.BarcodeDetector.getSupportedFormats!=='function'||(await window.BarcodeDetector.getSupportedFormats()).includes('qr_code');
    if(supports)native=new window.BarcodeDetector({formats:['qr_code']});
   }
  }catch{/* Some browsers expose the API without a usable QR implementation. */}
  if(!native)software=await softwareDetector();
  return {async detect(video){
   if(video.readyState<2||!video.videoWidth||!video.videoHeight)return [];
   if(native){try{return await native.detect(video);}catch{native=null;}}
   if(!software)software=await softwareDetector();
   return software(video);
  }};
 }
 window.HotelReceiptDecoder={create};
})();
