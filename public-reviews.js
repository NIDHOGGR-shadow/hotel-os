'use strict';
(()=>{
 const root=document.getElementById('public-review-list'),status=document.getElementById('public-review-status');if(!root||!status)return;
 function render(data){
  root.replaceChildren();
  const reviews=data?.reviews;
  if(!Array.isArray(reviews)||reviews.length>20||reviews.some(r=>!r||!Number.isInteger(r.rating)||r.rating<1||r.rating>5||typeof r.comment!=='string'||r.comment.length<10||r.comment.length>1500||!/^\d{4}-\d{2}-\d{2}$/.test(r.publishedOn||''))){status.textContent='Guest reviews are temporarily unavailable.';return;}
  status.textContent=reviews.length?'Reviews submitted by verified guests and approved for publication.':'No verified guest reviews have been published yet.';
  for(const r of reviews){const article=document.createElement('article'),title=document.createElement('strong'),copy=document.createElement('p'),date=document.createElement('time');title.textContent='Verified guest · '+r.rating+' / 5';copy.textContent=r.comment;date.dateTime=r.publishedOn;date.textContent=r.publishedOn;article.append(title,copy,date);root.append(article);}
 }
 window.addEventListener('hotel:property-updated',event=>render(event.detail));
 window.addEventListener('hotel:property-unavailable',()=>render(null));
 window.HotelGuest?.catalog?.then(render).catch(()=>render(null));
})();
