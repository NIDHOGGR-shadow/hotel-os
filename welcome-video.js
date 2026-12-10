'use strict';
(()=>{
 const wrap=document.getElementById('welcomeBackdrop'),poster=document.getElementById('welcomePoster'),video=document.getElementById('welcomeVideo'),controls=document.getElementById('welcomeMediaControls'),button=document.getElementById('welcomeVideoToggle'),api=window.HotelReferenceMedia;
 if(!wrap||!poster||!video||!controls||!button||!api)return;
 const credit=document.getElementById('welcomeMediaCredit'),referenceLabel=document.getElementById('welcomeReferenceLabel'),playIcon=button.querySelector('[data-video-icon=play]'),pauseIcon=button.querySelector('[data-video-icon=pause]'),hero=wrap.parentElement,motion=window.matchMedia('(prefers-reduced-motion: reduce)'),connection=navigator.connection;
 const {conserveData}=window.HotelCatalogUI;
 let constrained=conserveData();
 let active=null,visible=false,initialReady=false,posterReady=false,userPaused=false,manual=false,failed=false,generation=0,playAttempt=0;
 function buttonState(){const playing=!!active&&!video.paused&&!video.ended&&!video.hidden;const label=playing?'Pause background video':failed?'Retry background video':'Play background video';button.setAttribute('aria-label',label);button.title=label;playIcon?.toggleAttribute('hidden',playing);pauseIcon?.toggleAttribute('hidden',!playing);}
 function pause(){++playAttempt;video.pause();video.hidden=true;buttonState();}
 function unloadVideo(){
  pause();
  if(!video.hasAttribute('src'))return;
  video.removeAttribute('src');
  video.load();
 }
 function allowed(){return !!active&&visible&&!document.hidden&&!userPaused&&(manual||(initialReady&&posterReady&&!motion.matches&&!constrained));}
 async function reconcile(){
  if(!allowed()||failed){pause();return;}
  const turn=++playAttempt,version=generation;
  if(!video.getAttribute('src'))video.src=active.url;
  try{
   video.muted=true;await video.play();
   if(turn!==playAttempt||version!==generation||!allowed()){if(!allowed())video.pause();return;}
   video.hidden=false;buttonState();
  }catch{if(turn===playAttempt&&version===generation){video.hidden=true;buttonState();}}
 }
 function clear(){
  generation++;active=null;posterReady=false;manual=false;userPaused=false;failed=false;unloadVideo();
  poster.hidden=true;poster.removeAttribute('src');controls.hidden=true;wrap.hidden=true;if(credit)credit.hidden=true;if(referenceLabel)referenceLabel.hidden=true;delete hero.dataset.referenceHero;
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
  clear();active=next;hero.dataset.referenceHero='true';wrap.hidden=false;controls.hidden=false;if(credit)credit.hidden=!next.illustrative;if(referenceLabel)referenceLabel.hidden=!next.illustrative;
  posterReady=!next.poster;
  if(next.poster){poster.hidden=false;poster.fetchPriority='high';poster.src=next.poster;}
  buttonState();void reconcile();
 }
 poster.addEventListener('load',()=>{if(active?.poster&&poster.getAttribute('src')===active.poster){posterReady=true;void reconcile();}});
 poster.addEventListener('error',()=>{if(active?.poster&&poster.getAttribute('src')===active.poster){poster.hidden=true;posterReady=true;void reconcile();}});
 button.addEventListener('click',()=>{
  if(!active)return;
  if(!video.paused&&!video.hidden){userPaused=true;manual=false;pause();return;}
  userPaused=false;manual=true;
  if(failed){failed=false;video.removeAttribute('src');video.load();}
  void reconcile();
 });
 video.addEventListener('playing',()=>{if(active&&allowed()){video.hidden=false;buttonState();}});
 video.addEventListener('pause',buttonState);
 video.addEventListener('error',()=>{if(active&&video.getAttribute('src')){failed=true;video.hidden=true;pause();}});
 // Do not compete with the initial page and hero still for bandwidth. The
 // user may explicitly start the clip sooner. No source is set offscreen.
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
 motion.addEventListener?.('change',()=>{
  manual=false;
  if(motion.matches)unloadVideo();else void reconcile();
 });
 connection?.addEventListener?.('change',()=>{
  const next=conserveData();
  if(next===constrained)return;
  constrained=next;
  if(constrained&&!manual)unloadVideo();else void reconcile();
 });
 window.addEventListener('hotel:property-updated',e=>render(e.detail));window.addEventListener('hotel:property-unavailable',()=>clear());
 window.addEventListener('hotel:catalog-updated',e=>render(e.detail));window.addEventListener('hotel:catalog-unavailable',()=>clear());
 window.HotelGuest?.catalog?.then(render).catch(()=>clear());
})();
