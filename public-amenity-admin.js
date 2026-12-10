import {amenities,amenityFields,maxRoomTerms,roomTermLength,validAmenityDetails} from './amenity-details.js';

const labels={hours:'Hours (hotel local time)',price:'Price or complimentary access',accessibility:'Accessibility information',rules:'Guest rules'};
function element(tag,text){
 const node=document.createElement(tag);
 if(text)node.textContent=text;
 return node;
}

export function loadAmenityEditor(container,roomTypes,current){
 container.replaceChildren();
 const rooms=roomTypes.map(({id,name})=>[id,name]);
 const editors=[];
 for(const [key,name] of Object.entries(amenities)){
  const detail=current[key];
  const panel=element('details');
  panel.addEventListener('invalid',()=>{panel.open=true;},true);
  const inputs=Object.entries(amenityFields).map(([field,limit])=>{
   const label=element('label',labels[field]),input=element('input');
   input.type='text';input.maxLength=limit;input.value=detail?.[field]||'';
   label.append(input);
   return [field,label,input];
  });
  const fields=element('div');fields.className='catalog-form';
  fields.append(...inputs.map(([,label])=>label));
  const policies=element('div');
  const add=element('button','Add room condition');
  add.type='button';add.className='button outline';
  function addPolicy(policy){
   const row=element('div');row.className='catalog-form amenity-policy-row';
   const category=element('label','Room type'),select=element('select');
   select.required=true;
   select.append(new Option('Choose a room type',''));
   for(const [id,label] of rooms)select.append(new Option(label,id));
   if(policy?.roomTypeId&&!rooms.some(([id])=>id===policy.roomTypeId))select.append(new Option('Room type unavailable',policy.roomTypeId));
   select.value=policy?.roomTypeId||'';
   category.append(select);
   const termsLabel=element('label','Access or price for this room'),terms=element('input');
   terms.type='text';terms.required=true;terms.maxLength=roomTermLength;terms.value=policy?.terms||'';
   termsLabel.append(terms);
   const remove=element('button','Remove room condition');
   remove.type='button';remove.className='button outline';
   remove.addEventListener('click',()=>{row.remove();add.disabled=!rooms.length||policies.childElementCount>=maxRoomTerms;add.focus();});
   row.append(category,termsLabel,remove);policies.append(row);
   add.disabled=!rooms.length||policies.childElementCount>=maxRoomTerms;
   if(!policy)select.focus();
  }
  add.disabled=!rooms.length;
  add.addEventListener('click',()=>addPolicy());
  for(const policy of detail?.roomTerms||[])addPolicy(policy);
  panel.append(element('summary',name),fields,policies,add);
  container.append(panel);
  editors.push([key,inputs,policies]);
 }
 function read(){
  const details={};
  for(const [key,inputs,policies] of editors){
   const text=Object.fromEntries(inputs.map(([field,,input])=>[field,input.value.trim()]));
   const roomTerms=Array.from(policies.children,row=>({roomTypeId:row.querySelector('select').value,terms:row.querySelector('input').value.trim()}));
   if(roomTerms.length||Object.values(text).some(Boolean))details[key]={...text,roomTerms};
  }
  return validAmenityDetails(details)?details:null;
 }
 return {read};
}
