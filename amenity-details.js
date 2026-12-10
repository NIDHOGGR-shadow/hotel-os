export const amenities=Object.freeze({
 gym:'Gym & fitness',
 spa:'Spa & wellness',
 cosmetics:'Cosmetics & beauty',
 recreation:'Recreation',
 retail:'Hotel shop'
});
export const amenityFields=Object.freeze({hours:120,price:160,accessibility:240,rules:320});
export const roomTermLength=140;
export const maxRoomTerms=8;
const roomId=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const line=(value,length)=>typeof value==='string'&&value.length<=length&&value===value.trim()&&!/[\u0000-\u001f\u007f]/u.test(value);

export function validAmenityDetails(value){
 if(!record(value))return false;
 return Object.entries(value).every(([key,detail])=>{
  if(!Object.hasOwn(amenities,key)||!record(detail)||Object.keys(detail).length!==5)return false;
  if(!Object.entries(amenityFields).every(([field,limit])=>line(detail[field],limit)))return false;
  const terms=detail.roomTerms;
  if(!Array.isArray(terms)||terms.length>maxRoomTerms)return false;
  const seen=new Set();
  for(const term of terms){
   if(!record(term)||Object.keys(term).length!==2||typeof term.roomTypeId!=='string'||!roomId.test(term.roomTypeId)||
      !line(term.terms,roomTermLength)||!term.terms||seen.has(term.roomTypeId))return false;
   seen.add(term.roomTypeId);
  }
  return terms.length>0||Object.keys(amenityFields).some(field=>detail[field]);
 });
}
