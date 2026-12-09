'use strict';
(()=>{
 const wrap=document.getElementById('welcomeBackdrop'),poster=document.getElementById('welcomePoster'),video=document.getElementById('welcomeVideo'),controls=document.getElementById('welcomeMediaControls'),button=document.getElementById('welcomeVideoToggle'),api=window.HotelReferenceMedia;
 if(!wrap||!poster||!video||!controls||!button||!api)return;
 const hero=wrap.parentElement,motion=window.matchMedia('(prefers-reduced-motion: reduce)'),connection=navigator.connection;
 let active=false,visible=true,userPaused=false,manual=false,failed=false,generation=0,playAttempt=0;
 function buttonState(){const playing=active&&!video.paused&&!video.ended&&!video.hidden;button.textContent=playing?'Pause video':'Play video';button.setAttribute('aria-label',playing?'Pause background video':'Play background video');}
 function pause(){++playAttempt;video.pause();buttonState();}
 function allowed(){return active&&visible&&!document.hidden&&!userPaused&&(manual||(!motion.matches&&!connection?.saveData));}
 async function reconcile(){
  if(!allowed()||failed){pause();return;}
  const turn=++playAttempt,version=generation;
  if(!video.getAttribute('src'))video.src='/reference-media/lobby-welcome.mp4';
  try{
   video.muted=true;await video.play();
   if(turn!==playAttempt||version!==generation||!allowed()){if(!allowed())video.pause();return;}
   video.hidden=false;buttonState();
  }catch{if(turn===playAttempt&&version===generation){video.hidden=true;buttonState();}}
 }
 function clear(){generation++;active=false;manual=false;userPaused=false;failed=false;pause();video.hidden=true;video.removeAttribute('src');video.load();poster.removeAttribute('src');controls.hidden=true;wrap.hidden=true;delete hero.dataset.referenceHero;}
 function render(data){
  const next=api.enabled(data);
  if(!next){if(active)clear();return;}
  if(active)return;
  active=true;hero.dataset.referenceHero='true';poster.src='/reference-media/lobby-welcome.jpg';wrap.hidden=false;controls.hidden=false;buttonState();void reconcile();
 }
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
 if(typeof IntersectionObserver==='function')new IntersectionObserver(entries=>{visible=entries.some(e=>e.isIntersecting);void reconcile();},{threshold:.05}).observe(hero);
 document.addEventListener('visibilitychange',()=>{void reconcile();});
 const preference=()=>{manual=false;void reconcile();};
 motion.addEventListener?.('change',preference);connection?.addEventListener?.('change',preference);
 window.addEventListener('hotel:property-updated',e=>render(e.detail));window.addEventListener('hotel:property-unavailable',()=>clear());
 window.addEventListener('hotel:catalog-updated',e=>render(e.detail));window.addEventListener('hotel:catalog-unavailable',()=>clear());
 window.HotelGuest?.catalog?.then(render).catch(()=>clear());
})();