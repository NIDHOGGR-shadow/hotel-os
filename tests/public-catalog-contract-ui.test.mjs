import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const source=readFileSync(new URL('../public-catalog-ui.js',import.meta.url),'utf8');
const window={};vm.runInNewContext(source,{window,URL,Intl});const ui=window.HotelCatalogUI;
const propertyId='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',other='00000000-0000-4000-8000-000000000003';
const data={propertyId,currency:'NGN',roomTypes:[]};const valid=`https://example.supabase.co/storage/v1/object/public/hotel-media/${propertyId}/room-types/${id}/${other}.jpg`;
test('Property and entity scope, exact media path, URL scheme and no query/hash are required',()=>{
 assert.equal(ui.photoUrl(data,'room-types',id,valid),valid);
 for(const invalid of [valid.replace(propertyId,other),valid.replace('/room-types/'+id+'/','/room-types/'+other+'/'),valid+'?token=x',valid+'#section',valid.replace('https:','http:'),valid.replace('example.supabase.co','example.org'),valid.replace('example.supabase.co','a@fake.supabase.co'),valid.replace(other+'.jpg','not-a-photo.jpg')])assert.equal(ui.photoUrl(data,'room-types',id,invalid),null);
 assert.equal(ui.photoUrl(data,'menu-items',id,valid),null);
});
test('Catalog formats authoritative currency with the correct minor-unit exponent, never FX',()=>{
 for(const [code,scale] of [['NGN',100],['USD',100],['JPY',1],['KWD',1000]]){
  const format=new Intl.NumberFormat(undefined,{style:'currency',currency:code,currencyDisplay:'code'});
  assert.equal(ui.money(12345,code),format.format(12345/scale));
 }
 for(const code of ['ngn','XXX','',null,'ABC'])assert.throws(()=>ui.money(100,code));
 assert.throws(()=>ui.money(-1,'USD'));assert.throws(()=>ui.money(1.5,'USD'));
});
test('No missing property/currency or duplicate room identities can silently become a public quote',()=>{
 assert.equal(ui.validCatalog(data),true);assert.equal(ui.validCatalog({...data,propertyId:undefined}),false);assert.equal(ui.validCatalog({...data,currency:'ABC'}),false);assert.equal(ui.validCatalog({...data,roomTypes:null}),false);
 assert.equal(ui.room({id,name:'Standard',nightlyRateMinor:2500000,capacity:2}),true);assert.equal(ui.room({id,name:'Standard',nightlyRateMinor:0,capacity:2}),false);
});
