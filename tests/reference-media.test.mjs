import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const window={};vm.runInNewContext(readFileSync(new URL('../public-catalog-ui.js',import.meta.url),'utf8'),{window,URL,Intl});
const media=window.HotelReferenceMedia,host='hotel-os-livid.vercel.app',data={propertyId:'00000000-0000-4000-8000-000000000001',currency:'NGN',roomTypes:[],publicProfile:null,referenceMediaEnabled:true};
test('Reference assets are isolated to the expressly selected generic site',()=>{
 assert.equal(media.enabled(data,host),true);assert.equal(media.enabled({...data,referenceMediaEnabled:false},host),false);assert.equal(media.enabled(data,'other-hotel.example'),false);
 assert.equal(media.enabled(null,host),false);assert.equal(media.enabled({...data,propertyId:'invalid'},host),false);
 window.HotelPropertyUI={profile:()=>({name:'A real branded hotel'})};assert.equal(media.enabled({...data,publicProfile:{}},host),false);
 window.HotelPropertyUI={profile:()=>({name:'Hotel'})};assert.equal(media.enabled({...data,publicProfile:{}},host),true);
});
test('Coordinated room sets and specific food matching do not change inventory',()=>{
 assert.equal(media.roomSet(data,'Standard Room',host).length,2);
 assert.equal(media.roomSet(data,'Bungalow',host).length,4);
 assert.equal(media.roomSet(data,'Executive Suite',host).length,2);
 assert.equal(media.roomSet(data,'Deluxe Room',host).length,3);
 assert.equal(media.roomSet(data,'Presidential Room',host).length,2);
 assert.equal(media.roomSet(data,'Unknown room',host).length,0);
 assert.equal(media.roomSet(data,'Standard Room','other-hotel.example').length,0);
 assert.equal(media.dish(data,'Jollof rice and chicken',host).id,'nigerian-jollof-chicken');
 assert.equal(media.dish(data,'Unspecified dish',host),null);assert.equal(data.roomTypes.length,0);
});
test('Every included media file has the recorded immutable hash and attribution',()=>{
 const d=JSON.parse(readFileSync(new URL('../reference-media/manifest.json',import.meta.url),'utf8'));
 assert.equal(d.items.length,32);
 for(const row of d.items){assert.ok(row.author);assert.match(row.license_url,/^https:\/\/creativecommons\.org\//);assert.match(row.source,/^https:\/\/commons\.wikimedia\.org\//);assert.equal(createHash('sha256').update(readFileSync(new URL('../reference-media/'+row.localFile,import.meta.url))).digest('hex'),row.sha256)}
 assert.equal(createHash('sha256').update(readFileSync(new URL('../reference-media/lobby-welcome.jpg',import.meta.url))).digest('hex'),d.posterSha256);
});

test('Every active dish observed in the HOTEL catalog has a matching licensed asset',()=>{
 const names=['Nigerian pepper soup','Suya platter','Beef steak','Local soup and swallow','Roast chicken with jollof','American breakfast','Tomato pasta','Cheesecake','French toast','Chocolate brownie','Nigerian breakfast','Grilled fish','Sweets & confections'];
 const manifest=JSON.parse(readFileSync(new URL('../reference-media/manifest.json',import.meta.url),'utf8'));
 const ids=new Set(manifest.items.map(row=>row.id));
 for(const name of names){const photo=media.dish(data,name,host);assert.ok(photo,name);assert.ok(ids.has(photo.id),name);assert.equal(media.dish(data,name,'other-hotel.example'),null);}
 for(const name of ['Standard Room','Deluxe Room','Presidential Room'])for(const photo of media.roomSet(data,name,host))assert.ok(ids.has(photo.id));
});

test('Generic menu-only visibility is explicit, feature-gated and never overrides a published profile',()=>{
 const w={};vm.runInNewContext(readFileSync(new URL('../public-property-ui.js',import.meta.url),'utf8'),{window:w,URL,Intl});
 const api=w.HotelPropertyUI,fixture={...data,referenceMenuEnabled:true,menu:[{name:'Meal'}]};
 assert.equal(api.menuVisible(fixture,host),true);
 for(const x of [{...fixture,referenceMediaEnabled:false},{...fixture,referenceMenuEnabled:false},{...fixture,menu:[]},{...fixture,publicProfile:{}},{...fixture,propertyId:'invalid'}])assert.equal(api.menuVisible(x,host),false);
 assert.equal(api.menuVisible(fixture,'other-hotel.example'),false);
 const profile={version:1,name:'Hotel',description:'',address:'',email:'',phone:'',logoUrl:null,heroUrl:null,listedServices:[]};
 assert.equal(api.menuVisible({...fixture,publicProfile:profile},host),false);
 assert.equal(api.menuVisible({...fixture,publicProfile:{...profile,listedServices:['dining']}},'realhotel.example'),true);
});
