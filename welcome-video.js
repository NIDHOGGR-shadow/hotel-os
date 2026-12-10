'use strict';
(()=>{
 const wrap=document.getElementById('welcomeBackdrop'),poster=document.getElementById('welcomePoster'),video=document.getElementById('welcomeVideo'),api=window.HotelReferenceMedia;
 if(!wrap||!poster||!video||!api)return;
 const credit=document.getElementById('welcomeMediaCredit'),hero=wrap.parentElement;
 const {conserveData}=window.HotelCatalogUI;
 const motion=window.matchMedia('(prefers-reduced-motion: reduce)'),connection=navigator.connection;
 let active=null,visible=false,initialReady=false,posterReady=false,started=false,version=0,stopTimer;
 function canPlay(){
  return !!active&&visible&&!document.hidden&&!motion.matches&&!conserveData();
 }
 function stop(showPoster){
  clearTimeout(stopTimer);
  video.pause();
  if(showPoster)video.hidden=true;
 }
 function unloadVideo(){
  stop(true);
  if(!video.hasAttribute('src'))return;
  video.removeAttribute('src');video.load();
 }
 async function reconcile(){
  if(!canPlay()){stop(true);return;}
  if(started||!initialReady||!posterReady)return;
  started=true;
  const attempt=version;
  video.src=active.url;
  try{
   video.muted=true;
   await video.play();
   if(attempt!==version)return;
   if(!canPlay()||video.paused){stop(true);return;}
   video.hidden=false;
   // Keep background motion brief because the hero has no playback controls.
   stopTimer=setTimeout(()=>stop(false),4000);
  }catch{if(attempt===version)stop(true);}
 }
 function clear(){
  version++;active=null;posterReady=false;started=false;unloadVideo();
  poster.hidden=true;poster.removeAttribute('src');wrap.hidden=true;
  if(credit)credit.hidden=true;
  delete hero.dataset.referenceHero;
 }
 function source(data){
  const profile=window.HotelPropertyUI?.profile(data);
  if(profile?.heroVideoUrl){
   let image=profile.heroUrl||null;
   if(!image)for(const r of (data.roomTypes||[])){image=window.HotelCatalogUI?.photoUrl(data,'room-types',r.id,r.imageUrl);if(image)break;}
   return {url:profile.heroVideoUrl,poster:image,illustrative:false};
  }
  // An explicit removal suppresses the optional stock welcome clip.
  if(profile&&Object.hasOwn(profile,'heroVideoUrl'))return null;
  if(api.enabled(data))return {url:'/reference-media/lobby-welcome.mp4',poster:'/reference-media/lobby-welcome.jpg',illustrative:true};
  return null;
 }
 function render(data){
  const next=source(data);
  if(!next){if(active)clear();return;}
  if(active?.url===next.url&&active?.poster===next.poster)return;
  clear();active=next;hero.dataset.referenceHero='true';wrap.hidden=false;
  if(credit)credit.hidden=!next.illustrative;
  posterReady=!next.poster;
  if(next.poster){poster.hidden=false;poster.fetchPriority='high';poster.src=next.poster;}
  void reconcile();
 }
 poster.addEventListener('load',()=>{if(active?.poster&&poster.getAttribute('src')===active.poster){posterReady=true;void reconcile();}});
 poster.addEventListener('error',()=>{if(active?.poster&&poster.getAttribute('src')===active.poster){poster.hidden=true;posterReady=true;void reconcile();}});
 video.addEventListener('error',()=>{if(active&&video.getAttribute('src'))stop(true);});
 video.addEventListener('ended',()=>stop(false));
 // Reserve initial bandwidth for the page and still image. Leave the source
 // unset if the hero is offscreen or the visitor prefers less motion or data.
 function afterPageLoad(){
  const ready=()=>{initialReady=true;void reconcile();};
  if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(ready,{timeout:1200});
  else setTimeout(ready,250);
 }
 if(document.readyState==='complete')afterPageLoad();
 else window.addEventListener('load',afterPageLoad,{once:true});
 if(typeof IntersectionObserver==='function')new IntersectionObserver(entries=>{
  visible=entries.some(e=>e.isIntersecting&&e.intersectionRatio>=.05);void reconcile();
 },{threshold:.05}).observe(hero);
 else{
  let frame=0;
  function measure(){frame=0;const r=hero.getBoundingClientRect();visible=r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth;void reconcile();}
  function schedule(){if(!frame)frame=requestAnimationFrame(measure);}
  window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule,{passive:true});schedule();
 }
 document.addEventListener('visibilitychange',()=>{void reconcile();});
 const preference=()=>{
  if(motion.matches||conserveData())unloadVideo();
  else void reconcile();
 };
 motion.addEventListener?.('change',preference);connection?.addEventListener?.('change',preference);
 window.addEventListener('hotel:property-updated',e=>render(e.detail));window.addEventListener('hotel:property-unavailable',()=>clear());
 window.addEventListener('hotel:catalog-updated',e=>render(e.detail));window.addEventListener('hotel:catalog-unavailable',()=>clear());
 window.HotelGuest?.catalog?.then(render).catch(()=>clear());
})();
