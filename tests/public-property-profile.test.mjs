import test from 'node:test';
import assert from 'node:assert/strict';
import {validateAction,handleOperations} from '../server/api-core.ts';
import {projectPublicProfile} from '../server/public-property-profile.js';
import {handlePublicCatalog} from '../server/public-catalog.js';
const property='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',base='https://example.supabase.co',path=property+'/property-media/'+other+'.png';
const content={name:'Hotel',description:'Public information',address:'Lagos',email:'hotel@example.invalid',phone:'',logoPath:path,heroPath:'',services:['dining','housekeeping','transport']};
const row={property_id:property,published:true,version:2,content};
const params={p_property:property,p_expected_version:0,p_content:content,p_published:false};
function output(){let status,body;return {status(x){status=x;return this},setHeader(){},json(x){body=x;return this},result(){return{status,body}}};}
test('profile save validates exact public fields, version and same-property media',()=>{
 assert.equal(validateAction('save_public_profile',params).fn,'hotel_save_public_profile');
 for(const bad of [{...params,p_expected_version:-1},{...params,p_content:{...content,privateNotes:'no'}},{...params,p_content:{...content,services:['transport','transport']}},{...params,p_content:{...content,services:['unknown']}},{...params,p_content:{...content,logoPath:path.replace(property,other)}},{...params,p_content:{...content,heroPath:'https://external.invalid/hero.png'}}])assert.throws(()=>validateAction('save_public_profile',bad));
});
test('only exact published profile is projected and service flags narrow visible services',()=>{
 const features=[{property_id:property,feature:'restaurant',enabled:true},{property_id:other,feature:'housekeeping',enabled:true}];
 const profile=projectPublicProfile([row],base,property,features);
 assert.deepEqual(profile.listedServices,['dining','transport']);
 assert.equal(profile.logoUrl,base+'/storage/v1/object/public/hotel-media/'+path);assert.equal(profile.heroUrl,null);
 assert.equal(Object.hasOwn(profile,'content'),false);assert.equal(Object.hasOwn(profile,'property_id'),false);
 for(const invalid of [[{...row,published:false}],[{...row,property_id:other}],[row,row],[{...row,content:{...content,logoPath:path.replace(property,other)}}],[{...row,content:{...content,privateNotes:'no'}}]])assert.equal(projectPublicProfile(invalid,base,property,features),null);
 assert.deepEqual(projectPublicProfile([row],base,property,null).listedServices,['transport']);
});
test('public catalog fetches only published profile and returns no draft or raw metadata',async()=>{
 const out=output();let readProfile=false;
 await handlePublicCatalog({method:'GET'},out,{SUPABASE_URL:base,SUPABASE_SECRET_KEY:'sb_secret_fixture123456789012345678',HOTEL_PROPERTY_ID:property},async(url)=>{
  if(url.includes('/properties?'))return Response.json([{id:property,currency:'NGN',timezone:'Africa/Lagos'}]);
  if(url.includes('/hotel_public_profiles?')){readProfile=true;assert.match(url,/published=eq.true/);assert.match(url,new RegExp('property_id=eq.'+property));return Response.json([row]);}
  if(url.includes('/property_features?'))return Response.json([{property_id:property,feature:'restaurant',enabled:true}]);
  return Response.json([]);
 });
 assert.equal(readProfile,true);assert.equal(out.result().status,200);assert.equal(out.result().body.publicProfile.name,'Hotel');assert.deepEqual(out.result().body.publicProfile.listedServices,['dining','transport']);
});
test('authenticated profile save uses caller JWT and public key, not service credentials',async()=>{
 const out=output(),calls=[];
 await handleOperations({method:'POST',headers:{authorization:'Bearer fixture-user-jwt'},query:{action:'save_public_profile'},body:params},out,{SUPABASE_URL:base,SUPABASE_ANON_KEY:'fixture-public-key'},async(url,opts)=>{calls.push({url,opts});return Response.json(url.endsWith('/auth/v1/user')?{id:other}:{version:1,published:false});});
 assert.equal(out.result().status,200);assert.equal(calls.length,2);assert.match(calls[1].url,/\/rpc\/hotel_save_public_profile$/);assert.equal(calls[1].opts.headers.Authorization,'Bearer fixture-user-jwt');assert.equal(calls[1].opts.headers.apikey,'fixture-public-key');
});

test('catalog uses authoritative property metadata and rejects missing or ambiguous metadata',async()=>{
 const metadata={id:property,currency:'USD',timezone:'Pacific/Kiritimati'};
 const env={SUPABASE_URL:base,SUPABASE_SECRET_KEY:'sb_secret_fixture123456789012345678',HOTEL_PROPERTY_ID:property};
 for(const [rows,status] of [[[metadata],200],[[],503],[[metadata,metadata],503],[[{...metadata,id:other}],503],[[{...metadata,currency:'ABC'}],503],[[{...metadata,timezone:'Bad/Zone'}],503]]){
  const out=output();await handlePublicCatalog({method:'GET'},out,env,async url=>Response.json(url.includes('/properties?')?rows:[]));
  assert.equal(out.result().status,status);if(status===200){assert.equal(out.result().body.currency,'USD');assert.equal(out.result().body.timeZone,'Pacific/Kiritimati');}
 }
});

test('Published video reference is optional, property-scoped and never an arbitrary URL',()=>{
 const file=property+'/property-video/'+other+'.mp4',v={...content,heroVideoPath:file};
 const request={...params,p_content:v};
 assert.equal(validateAction('save_public_profile',request).params.p_content.heroVideoPath,file);
 const result=projectPublicProfile([{...row,content:v}],base,property,[]);
 assert.equal(result.heroVideoUrl,base+'/storage/v1/object/public/hotel-promo-video/'+file);
 assert.equal(Object.hasOwn(projectPublicProfile([row],base,property,[]),'heroVideoUrl'),false);
 assert.equal(projectPublicProfile([{...row,content:{...content,heroVideoPath:''}}],base,property,[]).heroVideoUrl,null);
 for(const x of [file.replace(property,other),file.replace('.mp4','.html'),'https://example.org/movie.mp4','../movie.mp4',null]){
  assert.throws(()=>validateAction('save_public_profile',{...params,p_content:{...content,heroVideoPath:x}}));
  assert.equal(projectPublicProfile([{...row,content:{...content,heroVideoPath:x}}],base,property,[]),null);
 }
});

test('amenity facts accept distinct room conditions and project only public room types',()=>{
 const terms=[{roomTypeId:property,terms:'Complimentary for two guests'},{roomTypeId:other,terms:'Ask about visitor pricing'}];
 const spa={hours:'10 am to 6 pm',price:'Price varies by room',accessibility:'Step-free entrance',rules:'Appointment required',roomTerms:terms};
 const configured={...row,amenity_details:{spa}};
 const request={...params,p_amenities:{spa}};
 assert.equal(validateAction('save_public_profile_amenities',request).fn,'hotel_save_public_profile_amenities');
 for(const bad of [{pool:spa},{spa:{...spa,roomTerms:[terms[0],terms[0]]}},{spa:{...spa,roomTerms:[{roomTypeId:property,terms:''}]}},{spa:{...spa,privateNotes:'private'}},{spa:{...spa,price:'a'.repeat(161)}}]){
  assert.throws(()=>validateAction('save_public_profile_amenities',{...request,p_amenities:bad}));
  assert.equal(projectPublicProfile([{...row,amenity_details:bad}],base,property,[]).amenityDetails,undefined);
 }
 assert.equal(projectPublicProfile([{...configured,published:false}],base,property,[],new Set([property])),null);
 const projected=projectPublicProfile([configured],base,property,[],new Set([property]));
 assert.deepEqual(projected.amenityDetails,{spa:{...spa,roomTerms:[terms[0]]}});
});

test('catalog keeps an existing published profile during amenity schema rollout',async()=>{
 const out=output();
 const env={SUPABASE_URL:base,SUPABASE_SECRET_KEY:'sb_secret_fixture123456789012345678',HOTEL_PROPERTY_ID:property};
 let profileReads=0;
 await handlePublicCatalog({method:'GET'},out,env,async url=>{
  if(url.includes('/properties?'))return Response.json([{id:property,currency:'NGN',timezone:'Africa/Lagos'}]);
  if(url.includes('/hotel_public_profiles?')){
   profileReads++;
   if(url.includes('amenity_details'))return Response.json({code:'42703'},{status:400});
   return Response.json([row]);
  }
  return Response.json([]);
 });
 assert.equal(profileReads,2);
 assert.equal(out.result().body.publicProfile.name,'Hotel');
 assert.equal(out.result().body.publicProfile.amenityDetails,undefined);
});
