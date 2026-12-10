import {amenities,validAmenityDetails} from './amenity-details.js';

const key=new URLSearchParams(location.search).get('amenity');
if(Object.hasOwn(amenities,key)){
 const directory=document.getElementById('amenity-directory');
 const detail=document.getElementById('amenity-detail');
 const title=amenities[key];
 const photo=detail.querySelector('img');
 const labels={hours:'Hours',price:'Price and access',accessibility:'Accessibility',rules:'Guest rules'};
 const descriptions={
  gym:'Fitness room with weights and exercise equipment',
  spa:'Spa treatment room with a massage table',
  cosmetics:'Cosmetics and brushes arranged on a beauty counter',
  recreation:'Recreation lounge with a billiards table',
  retail:'Hotel shop shelves with travel essentials and textiles'
 };
 directory.hidden=true;
 detail.hidden=false;
 detail.querySelector('h1').textContent=title;
 detail.querySelector('[data-amenity-breadcrumb]').textContent=title;
 detail.querySelector('[data-amenity-enquiry]').href='/services.html?topic='+key+'#request-service';
 photo.alt=descriptions[key];
 photo.src='/reference-media/amenities/'+key+'.webp';
 document.title=title+' | Hotel';

 function term(list,label,value){
  const row=document.createElement('div');
  const name=document.createElement('dt'),text=document.createElement('dd');
  name.textContent=label;text.textContent=value;
  row.append(name,text);list.append(row);
 }
 function render(data){
  const published=data?.publicProfile?.amenityDetails;
  const property=window.HotelPropertyUI?.profile(data);
  document.title=title+' | '+(property?.name||'Hotel');
  const amenity=validAmenityDetails(published)?published[key]:null;
  const list=detail.querySelector('[data-amenity-details]');
  const roomSection=detail.querySelector('[data-amenity-room-section]');
  const rooms=roomSection.querySelector('dl');
  list.replaceChildren();rooms.replaceChildren();
  if(amenity){
   for(const [field,label] of Object.entries(labels))if(amenity[field])term(list,label,amenity[field]);
   for(const policy of amenity.roomTerms){
    const room=data.roomTypes.find(r=>r.id===policy.roomTypeId);
    if(room)term(rooms,room.name,policy.terms);
   }
  }
  roomSection.hidden=!rooms.children.length;
  list.hidden=!list.children.length;
  detail.querySelector('[data-amenity-unpublished]').hidden=!list.hidden||!roomSection.hidden;
 }
 const catalog=window.HotelGuest?.catalog;
 if(catalog)catalog.then(render).catch(()=>render(null));
 else render(null);
}
