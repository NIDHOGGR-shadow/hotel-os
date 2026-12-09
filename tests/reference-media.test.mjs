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
 assert.equal(media.roomSet(data,'Unknown room',host).length,0);
 assert.equal(media.roomSet(data,'Standard Room','other-hotel.example').length,0);
 assert.equal(media.dish(data,'Jollof rice and chicken',host).id,'nigerian-jollof-chicken');
 assert.equal(media.dish(data,'Unspecified dish',host),null);assert.equal(data.roomTypes.length,0);
});
test('Every included media file has the recorded immutable hash and attribution',()=>{
 const d=JSON.parse(readFileSync(new URL('../reference-media/manifest.json',import.meta.url),'utf8'));
 assert.equal(d.items.length,19);
 for(const row of d.items){assert.ok(row.author);assert.match(row.license_url,/^https:\/\/creativecommons\.org\//);assert.match(row.source,/^https:\/\/commons\.wikimedia\.org\//);assert.equal(createHash('sha256').update(readFileSync(new URL('../reference-media/'+row.localFile,import.meta.url))).digest('hex'),row.sha256)}
 assert.equal(createHash('sha256').update(readFileSync(new URL('../reference-media/lobby-welcome.jpg',import.meta.url))).digest('hex'),d.posterSha256);
});
