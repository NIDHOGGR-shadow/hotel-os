'use strict';
(()=>{
 const root=document.getElementById('roomsGrid');
 if(!root)return;
 const make=(tag,text,cls)=>{const node=document.createElement(tag);if(text!==undefined)node.textContent=text;if(cls)node.className=cls;return node;};
 const load=fetch('/api/public-catalog',{cache:'no-store',signal:AbortSignal.timeout(12000)}).then(async response=>{if(!response.ok)throw Error('Catalog unavailable');return response.json();});
 load.then(data=>{
  root.replaceChildren();
  const money=new Intl.NumberFormat('en-NG',{style:'currency',currency:data.currency||'NGN',maximumFractionDigits:2});
  for(const room of data.roomTypes||[]){
   const card=make('article',undefined,'room-card'),photo=make('div',undefined,'room-img'),image=make('img'),body=make('div',undefined,'room-body'),eyebrow=make('div','ACCOMMODATION','eyebrow'),title=make('h3',room.name),facts=make('p','Up to '+room.capacity+' guests','meta'),actions=make('div',undefined,'room-bottom'),price=make('span',money.format(room.nightlyRateMinor/100)+' / night','price'),details=make('a','Room details','linkbtn'),availability=make('a','Check availability →','linkbtn');
   image.src=room.imageUrl||'https://images.unsplash.com/photo-1590490360182-c33d57733427?w=900&q=85&auto=format&fit=crop';image.alt=room.imageUrl?room.name:'Illustrative room interior';image.loading='lazy';image.decoding='async';image.addEventListener('error',()=>photo.remove(),{once:true});photo.append(image);
   details.href='/room.html?roomTypeId='+encodeURIComponent(room.id);details.setAttribute('aria-label','View '+room.name+' details');
   availability.href='/book.html?roomTypeId='+encodeURIComponent(room.id);availability.setAttribute('aria-label','Check availability for '+room.name);
   actions.append(price,details,availability);body.append(eyebrow,title,facts,actions);card.append(photo,body);root.append(card);
  }
  if(!root.children.length)root.append(make('p','No rooms are currently listed.','muted'));
 }).catch(()=>root.replaceChildren(make('p','Rooms could not be loaded. Please try again.','muted')));
})();
