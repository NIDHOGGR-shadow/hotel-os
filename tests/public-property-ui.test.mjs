import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const js=readFileSync(new URL('../public-property-ui.js',import.meta.url),'utf8');
const window={};vm.runInNewContext(js,{window,URL,Intl,Date});const ui=window.HotelPropertyUI;
const property='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',url=`https://qa.supabase.co/storage/v1/object/public/hotel-media/${property}/property-media/${other}.webp`;
const published={version:1,name:'Actual published hotel',description:'Published information',address:'Public address',email:'hotel@example.invalid',phone:'+1 555 555 0100',logoUrl:url,heroUrl:null,listedServices:['transport','dining']};
const data={propertyId:property,publicProfile:published,today:'2030-01-01',timeZone:'America/Adak',currency:'NGN',roomTypes:[]};
test('Public profile uses only exact scoped assets and known published service keys',()=>{
 const p=ui.profile(data);assert.equal(p.name,published.name);assert.equal(p.logoUrl,url);assert.deepEqual([...p.listedServices],['transport','dining']);
 for(const change of [{logoUrl:url.replace(property,other)},{heroUrl:url+'?token=secret'},{listedServices:['dining','dining']},{listedServices:['private']},{email:'bad-email'},{name:'\nInvalid'},{version:0}])assert.equal(ui.profile({...data,publicProfile:{...published,...change}}),null);
 assert.equal(ui.profile({...data,publicProfile:null}),null);assert.equal(ui.profile({...data,propertyId:other}),null);
});
test('Property calendar consumes authoritative today and rolls over at hotel-local midnight, not UTC',()=>{
 const west=ui.clock(data,new Date('2030-01-02T02:00:00Z'));assert.equal(ui.day(west,new Date('2030-01-02T02:00:00Z')),'2030-01-01');assert.equal(ui.day(west,new Date('2030-01-02T11:00:00Z')),'2030-01-02');
 const east=ui.clock({...data,today:'2030-01-02',timeZone:'Pacific/Kiritimati'},new Date('2030-01-01T12:00:00Z'));assert.equal(ui.day(east,new Date('2030-01-01T12:00:00Z')),'2030-01-02');
 assert.equal(ui.clock({...data,today:'2030-02-30'}),null);assert.equal(ui.clock({...data,timeZone:'Unknown/Zone'}),null);
});
test('Public routes load the property contract, and amenity enquiries and tracking stay available while published services are conditional',()=>{
 for(const route of ['index','rooms','room-details','book','dining','events','services','experiences','about','contact','gallery','support','stay','receipts'])assert.match(readFileSync(new URL('../'+route+'.html',import.meta.url),'utf8'),/src="\/public-property-ui\.js" defer/);
 const services=readFileSync(new URL('../services.html',import.meta.url),'utf8');assert.match(services,/id="request-service" aria-labelledby=/);assert.match(services,/data-property-listing="housekeeping laundry"/);assert.match(services,/id="service-status" aria-labelledby=/);
 for(const [route,key] of [['dining','dining'],['events','event'],['experiences','facility_appointment transport concierge']])assert.ok(readFileSync(new URL('../'+route+'.html',import.meta.url),'utf8').includes('data-property-required="'+key+'" hidden'));
});
test('Manager editor submits only the existing versioned profile action, never service role credentials',()=>{
 const code=readFileSync(new URL('../public-profile-admin.js',import.meta.url),'utf8'),html=readFileSync(new URL('../manage.html',import.meta.url),'utf8');
 assert.match(code,/const params=\{p_property:scope\.property,p_expected_version:state\.version,p_content:content,p_published:published\}/);
 assert.match(code,/operations\('save_public_profile',params\)/);
 assert.match(code,/operations\('save_public_profile_amenities',\{\.\.\.params,p_amenities:amenities\}\)/);
 assert.match(code,/operations\('hotel_public_profiles'\)/);assert.match(code,/staffCurrent\(scope\)&&\['owner','manager'\]/);assert.doesNotMatch(code,/service_role|SUPABASE_SECRET_KEY/);assert.match(html,/id="publicProfileFields"[^>]*disabled/);assert.match(code,/snapshot=null;status\.textContent=/);
});
