'use strict';
(()=>{
 const home=document.getElementById('roomGrid'),list=document.getElementById('roomsGrid')||home,detail=document.getElementById('roomDetail');
 const root=detail||list,ui=window.HotelCatalogUI;
 if(!root||!ui)return;
 const loadCatalog=()=>fetch('/api/public-catalog',{cache:'no-store',signal:AbortSignal.timeout(12000)}).then(async response=>{if(!response.ok)throw Error('Catalog unavailable');return response.json()});
 const guest=window.HotelGuest||(home?{catalog:loadCatalog(),loadCatalog}:null);
 if(!root||!guest)return;
 const status=document.getElementById('roomCatalogStatus');
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const roomId=detail?new URLSearchParams(location.search).get('roomTypeId'):null;
 const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==null&&text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
 const href=(text,url,cls='button')=>{const a=el('a',text,cls);a.href=url;return a};
 const booking=r=>'/book.html?roomTypeId='+encodeURIComponent(r.id);
 const image=(url,caption)=>{const img=el('img');img.alt=caption;img.addEventListener('error',()=>{img.replaceWith(el('p','Photo unavailable','room-detail-no-photo'))},{once:true});ui.loadPhoto(img,url);return img};
 const showStatus=(message,pending=false)=>{if(!status)return;status.replaceChildren();if(message)status.append(el('p',message,pending?'note stay-signal':'note'))};
 function renderList(rooms,data){
  root.replaceChildren();
  if(!rooms.length){root.append(el('p','No rooms are currently listed. Contact the hotel for assistance.','muted'),href('Contact the hotel','/contact.html',home?'btn secondary':'button outline'));return}
  for(const r of rooms){
   const card=el('article',null,'card'),body=el('div',null,'body'),actions=el('div',null,'room-card-actions');
   const cover=ui.photoUrl(data,'room-types',r.id,r.imageUrl)||(Array.isArray(r.gallery)?r.gallery.map(photo=>ui.photoUrl(data,'room-types',r.id,photo?.url)).find(Boolean):null);
   const refs=cover?[]:(window.HotelReferenceMedia?.roomSet(data,r.name)||[]);
   const coverNode=()=>cover?image(cover,r.name):refs.length?window.HotelReferenceMedia.figure(refs[0]):el('p','No room photo published','room-detail-no-photo');
   if(home){
    card.className='room-card';body.className='room-body';actions.className='room-bottom home-room-actions';
    const media=el('div',null,'room-img');if(!cover&&!refs.length)media.className+=' room-img-empty';media.append(coverNode());
    actions.append(href('Room details','/room-details.html?roomTypeId='+encodeURIComponent(r.id),'linkbtn'),href('Book now',booking(r),'btn'));
    body.append(el('h3',r.name),el('p','Up to '+r.capacity+' guests','meta'),el('p',ui.money(r.nightlyRateMinor,data.roomCurrency??data.currency)+' / night','price'),actions);card.append(media,body);root.append(card);continue;
   }
   card.append(coverNode());
   actions.append(href('Book now',booking(r)),href('Room details','/room-details.html?roomTypeId='+encodeURIComponent(r.id),'button outline'));
   body.append(el('h3',r.name),el('p','Up to '+r.capacity+' guests'),el('p',ui.money(r.nightlyRateMinor,data.roomCurrency??data.currency)+' / night','rooms-price'),actions);
   card.append(body);root.append(card);
  }
 }
 function renderDetail(room,data){
  root.replaceChildren();
  if(!room){root.append(el('h1','Room not found'),el('p','This room is no longer listed.'),href('Browse rooms','/rooms.html'));return}
  const layout=el('div',null,'room-detail-layout'),media=el('div',null,'room-detail-media'),copy=el('div',null,'room-detail-copy');
  const photos=[],seen=new Set();
  for(const item of [{url:room.imageUrl,caption:room.name},...(Array.isArray(room.gallery)?room.gallery:[])]){
   const url=ui.photoUrl(data,'room-types',room.id,item?.url);if(url&&!seen.has(url)){seen.add(url);photos.push({url,caption:typeof item.caption==='string'&&item.caption.trim()?item.caption:room.name})}
  }
  if(photos.length){media.append(ui.photoPreview(photos[0].url,photos[0].caption,{priority:true}));const gallery=el('div',null,'room-detail-gallery');for(const photo of photos.slice(1)){const figure=el('figure');figure.append(ui.photoPreview(photo.url,photo.caption),el('figcaption',photo.caption));gallery.append(figure)}if(gallery.children.length)media.append(gallery)}else{
   const refs=window.HotelReferenceMedia?.roomSet(data,room.name)||[];
   if(refs.length){media.append(el('p','These photos show other properties. Ask the hotel for current room photos.','note'));media.append(window.HotelReferenceMedia.figure(refs[0],true,true));const gallery=el('div',null,'room-detail-gallery');for(const photo of refs.slice(1))gallery.append(window.HotelReferenceMedia.figure(photo,true));if(gallery.children.length)media.append(gallery);}else media.append(el('p','No room photos have been published.','room-detail-no-photo'));
  }
  const facts=el('div',null,'facts');facts.append(el('span','Capacity: up to '+room.capacity+' guests'));
  copy.append(el('p','Rooms & suites','eyebrow'),el('h1',room.name),el('p',ui.money(room.nightlyRateMinor,data.roomCurrency??data.currency)+' / night','rooms-price'),facts,el('p','Choose dates to check availability and your total. Rates are rechecked before payment.','muted'),href('Book now',booking(room)),href('All rooms','/rooms.html','button outline'));
  layout.append(media,copy);root.append(layout);document.title=room.name+' | '+(window.HotelPropertyUI?.profile(data)?.name||'Hotel');
 }
 let version=0;
 async function load(promise){
  const current=++version;
  if(detail&&!uuid.test(roomId||'')){root.setAttribute('aria-busy','false');renderDetail(null);return}
  root.setAttribute('aria-busy','true');
  root.replaceChildren();
  if(detail)root.append(el('h1','Loading room details…'));
  showStatus(detail?'Loading room details…':'Loading rooms…',true);
  try{
   const data=await promise;
   if(current!==version)return;
   if(!ui.validCatalog(data)||data.roomTypes.length>100||data.roomTypes.some(r=>!ui.room(r))||new Set(data.roomTypes.map(r=>r.id.toLowerCase())).size!==data.roomTypes.length)throw Error('Invalid catalog');
   if(home)window.dispatchEvent?.(new CustomEvent('hotel:catalog-updated',{detail:data}));
   const rooms=data.roomTypes;
   if(detail)renderDetail(rooms.find(r=>r.id.toLowerCase()===roomId.toLowerCase()),data);else renderList(rooms,data);
   showStatus('');
  }catch{
   if(current!==version)return;
   if(home)window.dispatchEvent?.(new CustomEvent('hotel:catalog-unavailable'));
   root.replaceChildren();
   if(detail)root.append(el('h1','Room details unavailable'));
   const retry=el('button','Try again',home?'btn secondary':'button outline');retry.type='button';retry.addEventListener('click',()=>{void load(guest.loadCatalog())});
   root.append(retry,href('Contact the hotel','/contact.html',home?'btn secondary':'button outline'));showStatus(detail?'Try again or ask the hotel for help.':'Room information could not be loaded.');
  }finally{if(current===version)root.setAttribute('aria-busy','false')}
 }
 // Observe the initial fetch even when the URL is invalid; never leak an unhandled rejection.
 if(detail&&!uuid.test(roomId||''))guest.catalog.catch(()=>{});
 void load(guest.catalog);
 // Refresh other catalog consumers after any successful or failed property retry.
 // The existing version guard rejects older in-flight results without a new request.
 window.addEventListener?.('hotel:property-updated',event=>{void load(Promise.resolve(event.detail));});
 window.addEventListener?.('hotel:property-unavailable',()=>{void load(Promise.resolve(null));});
})();
