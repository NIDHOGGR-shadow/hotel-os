import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const enquiry=fs.readFileSync(new URL('../guest-enquiries.js',import.meta.url),'utf8');
const menu=fs.readFileSync(new URL('../public-menu.js',import.meta.url),'utf8');
const dining=fs.readFileSync(new URL('../dining.html',import.meta.url),'utf8');

test('guest enquiry and dining menu scripts remain valid JavaScript',()=>{
 assert.doesNotThrow(()=>new vm.Script(enquiry,{filename:'guest-enquiries.js'}));
 assert.doesNotThrow(()=>new vm.Script(menu,{filename:'public-menu.js'}));
});

test('menu image failure removes the image button while leaving ordering available',()=>{
 assert.match(menu,/picture\.addEventListener\('error',\(\)=>\{cover\.remove\(\);\}/);
 assert.match(menu,/buy\.addEventListener\('click',\(\)=>window\.HotelFood\.open\(item\)\)/);
});

test('dining calls to action use supported arrow glyphs',()=>{
 assert.match(dining,/Request a table →/);
 assert.match(dining,/View dining options →/);
 assert.match(dining,/Explore events →/);
 assert.doesNotMatch(dining,/↗/);
});
