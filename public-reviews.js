'use strict';
(()=>{
 const root=document.getElementById('public-review-list'),status=document.getElementById('public-review-status');if(!root||!status)return;
 const retry=document.querySelector?.('#public-review-retry'),guest=window.HotelGuest;
 let generation=0,busy=false;
 function loading(){
  busy=true;root.replaceChildren();root.setAttribute?.('aria-busy','true');
  status.textContent='Loading guest reviews…';
  if(retry){retry.hidden=true;retry.disabled=true;}
 }
 function render(data){
  busy=false;root.replaceChildren();root.setAttribute?.('aria-busy','false');
  const reviews=data?.reviews;
  const valid=Array.isArray(reviews)&&reviews.length<=20&&reviews.every(r=>r&&Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5&&typeof r.comment==='string'&&r.comment.length>=10&&r.comment.length<=1500&&typeof r.publishedOn==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(r.publishedOn));
  if(retry){retry.hidden=valid||typeof guest?.loadCatalog!=='function';retry.disabled=false;}
  if(!valid){status.textContent='Guest reviews are temporarily unavailable.';return;}
  status.textContent=reviews.length?'Reviews from verified guests.':'No verified guest reviews have been published yet.';
  for(const r of reviews){const article=document.createElement('article'),title=document.createElement('strong'),copy=document.createElement('p'),date=document.createElement('time');title.textContent='Verified guest · '+r.rating+' / 5';copy.textContent=r.comment;date.dateTime=r.publishedOn;date.textContent=r.publishedOn;article.append(title,copy,date);root.append(article);}
 }
 function accept(data){generation++;render(data);}
 function observe(promise,version){Promise.resolve(promise).then(data=>{if(version===generation)accept(data);},()=>{if(version===generation)accept(null);});}
 window.addEventListener('hotel:property-updated',event=>accept(event.detail));
 window.addEventListener('hotel:property-unavailable',()=>accept(null));
 retry?.addEventListener('click',()=>{
  if(busy||typeof guest?.loadCatalog!=='function')return;
  const version=++generation;loading();status.focus?.();
  observe(Promise.resolve().then(()=>guest.loadCatalog()),version);
 });
 if(guest?.catalog){loading();observe(guest.catalog,generation);}else render(null);
})();
