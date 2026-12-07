'use strict';
(()=>{
 const root=document.getElementById('roomDetail');
 const status=document.getElementById('roomDetailStatus');
 const query=new URLSearchParams(location.search);
 const roomId=query.get('roomTypeId')||'';
 const safePhoto=value=>{
  if(typeof value!=='string')return '';
  try{const url=new URL(value,location.origin);return url.protocol==='https:'||url.origin===location.origin?url.href:''}catch{return ''}
 };
 const setText=(id,value)=>{const node=document.getElementById(id);if(node)node.textContent=String(value??'')};
 const error=message=>{status.textContent=message;status.classList.add('error')};
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(roomId)){
  error('Choose a room from the rooms and suites page to view its details.');
  return;
 }
 const catalog=window.HotelGuest?.catalog;
 if(!catalog||typeof catalog.then!=='function'){error('Room details are temporarily unavailable. Return to all rooms and try again.');return}
 catalog.then(data=>{
  const room=(Array.isArray(data?.roomTypes)?data.roomTypes:[]).find(item=>item.id===roomId);
  if(!room){error('This room is not listed in the current hotel catalog.');return}
  const name=typeof room.name==='string'&&room.name.trim()?room.name.trim():'Room';
  const photos=[];
  const main=safePhoto(room.imageUrl);
  if(main)photos.push({url:main,caption:name+' room photo'});
  for(const photo of Array.isArray(room.gallery)?room.gallery:[]){
   const url=safePhoto(photo?.url);
   if(url&&!photos.some(item=>item.url===url))photos.push({url,caption:typeof photo.caption==='string'&&photo.caption.trim()?photo.caption.trim():name+' room photo'});
  }
  setText('roomBreadcrumb',name);
  setText('roomName',name);
  setText('roomCapacity',Number.isInteger(room.capacity)&&room.capacity>0?'Up to '+room.capacity+' guests':'Not listed');
  setText('roomRate',Number.isSafeInteger(room.nightlyRateMinor)&&room.nightlyRateMinor>0?window.HotelGuest.price(room.nightlyRateMinor)+' / night':'Not listed');
  const link=document.getElementById('roomBookLink');
  link.href='/book.html?roomTypeId='+encodeURIComponent(room.id);
  root.hidden=false;
  status.hidden=true;
  if(photos.length){
   const hero=document.getElementById('roomHeroImage');
   const caption=document.getElementById('roomPhotoCaption');
   const thumbs=document.getElementById('roomThumbnails');
   const show=(photo,index)=>{
    hero.src=photo.url;
    hero.alt=photo.caption;
    caption.textContent=photo.caption;
    for(const [i,button] of [...thumbs.children].entries())button.setAttribute('aria-pressed',String(i===index));
   };
   photos.forEach((photo,index)=>{
    const button=document.createElement('button');
    const image=document.createElement('img');
    button.type='button';button.className='room-detail-thumb';
    button.setAttribute('aria-label','Show photo '+(index+1)+': '+photo.caption);
    button.setAttribute('aria-pressed','false');
    image.src=photo.url;image.alt='';image.loading='lazy';
    button.append(image);button.addEventListener('click',()=>show(photo,index));thumbs.append(button);
   });
   show(photos[0],0);
  }else{
   document.querySelector('.room-detail-gallery').hidden=true;
   const empty=document.createElement('p');
   empty.className='room-detail-photo-empty';
   empty.textContent='Room photography is not available yet.';
   root.insertBefore(empty,root.firstChild);
  }
 }).catch(()=>error('Room details could not be loaded. Please return to all rooms and try again.'));
})();

