// Only published, exact-scope property data. No draft, audit or private fields.
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const assetName=new RegExp('^'+UUID+'\\.(jpg|jpeg|png|webp)$');
const services=new Set(['dining','event','housekeeping','laundry','room_service','transport','concierge','facility_appointment']);
function image(base,property,path){
 if(path==='')return null;
 const prefix=property+'/property-media/';
 if(typeof path!=='string'||!path.startsWith(prefix)||!assetName.test(path.slice(prefix.length)))throw Error('Invalid property media');
 return base+'/storage/v1/object/public/hotel-media/'+path.split('/').map(encodeURIComponent).join('/');
}
function video(base,property,path){
 if(path==='')return null;
 const prefix=property+'/property-video/';
 if(typeof path!=='string'||!path.startsWith(prefix)||!new RegExp('^'+UUID+'\\.(mp4|webm)(rows,base,property,featureRows){
 if(!Array.isArray(rows)||rows.length!==1)return null;
 const row=rows[0],c=row?.content;
 if(row?.property_id!==property||row.published!==true||!Number.isSafeInteger(row.version)||row.version<1||!c||typeof c!=='object'||Array.isArray(c))return null;
 const max={name:140,description:1600,address:300,email:254,phone:25,logoPath:160,heroPath:160};
 if(Object.hasOwn(c,'heroVideoPath'))max.heroVideoPath=160;
 if(Object.keys(c).length!==(Object.hasOwn(c,'heroVideoPath')?9:8)||Object.entries(max).some(([k,n])=>typeof c[k]!=='string'||c[k].length>n||c[k]!==c[k].trim()||/[\u0000-\u001f\u007f]/u.test(c[k]))||c.name.length<2||!Array.isArray(c.services)||new Set(c.services).size!==c.services.length||c.services.some(s=>!services.has(s)))return null;
 if(c.email!==''&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)||c.phone!==''&&!/^[+0-9 ()-]{7,25}$/.test(c.phone))return null;
 // Listing is not availability or confirmation. Existing operational flags can
 // only narrow visibility, never enable a service or change payment settings.
 const enabled=new Set(Array.isArray(featureRows)?featureRows.filter(f=>f?.property_id===property&&f.enabled===true).map(f=>f.feature):[]);
 try{return {version:row.version,name:c.name,description:c.description,address:c.address,email:c.email,phone:c.phone,logoUrl:image(base,property,c.logoPath),heroUrl:image(base,property,c.heroPath),...(Object.hasOwn(c,'heroVideoPath')?{heroVideoUrl:video(base,property,c.heroVideoPath)}:{}),listedServices:c.services.filter(s=>['dining','room_service'].includes(s)?enabled.has('restaurant'):['housekeeping','laundry'].includes(s)?enabled.has('housekeeping'):true)};}catch{return null;}
}
).test(path.slice(prefix.length)))throw Error('Invalid property video');
 return base+'/storage/v1/object/public/hotel-promo-video/'+path.split('/').map(encodeURIComponent).join('/');
}
export function projectPublicProfile(rows,base,property,featureRows){
 if(!Array.isArray(rows)||rows.length!==1)return null;
 const row=rows[0],c=row?.content;
 if(row?.property_id!==property||row.published!==true||!Number.isSafeInteger(row.version)||row.version<1||!c||typeof c!=='object'||Array.isArray(c))return null;
 const max={name:140,description:1600,address:300,email:254,phone:25,logoPath:160,heroPath:160};
 if(Object.keys(c).length!==8||Object.entries(max).some(([k,n])=>typeof c[k]!=='string'||c[k].length>n||c[k]!==c[k].trim()||/[\u0000-\u001f\u007f]/u.test(c[k]))||c.name.length<2||!Array.isArray(c.services)||new Set(c.services).size!==c.services.length||c.services.some(s=>!services.has(s)))return null;
 if(c.email!==''&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)||c.phone!==''&&!/^[+0-9 ()-]{7,25}$/.test(c.phone))return null;
 // Listing is not availability or confirmation. Existing operational flags can
 // only narrow visibility, never enable a service or change payment settings.
 const enabled=new Set(Array.isArray(featureRows)?featureRows.filter(f=>f?.property_id===property&&f.enabled===true).map(f=>f.feature):[]);
 try{return {version:row.version,name:c.name,description:c.description,address:c.address,email:c.email,phone:c.phone,logoUrl:image(base,property,c.logoPath),heroUrl:image(base,property,c.heroPath),listedServices:c.services.filter(s=>['dining','room_service'].includes(s)?enabled.has('restaurant'):['housekeeping','laundry'].includes(s)?enabled.has('housekeeping'):true)};}catch{return null;}
}
