import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../media-source-picker.js',import.meta.url),'utf8');
function setup(overrides={}){const window={};vm.runInNewContext(code,{window,URL,File,Uint8Array,AbortController,...overrides});return window.HotelMediaSources;}
test('Links permit public HTTPS media, reject local, private-looking and credentialed URLs',()=>{
 const s=setup();
 assert.equal(s.linkUrl(' https://images.example.com/room.webp?version=2 '),'https://images.example.com/room.webp?version=2');
 for(const url of ['http://images.example.com/x.jpg','file:///etc/passwd','https://user:pass@images.example.com/a.jpg','https://localhost/x.jpg','https://127.0.0.1/x.jpg','https://2130706433/x.jpg','https://[::1]/x.jpg','https://storage.internal/x.jpg','https://host.example.com:8443/x.jpg','https://images.example.com/x.jpg#fragment'])assert.throws(()=>s.linkUrl(url));
});
test('Real bounded response bytes become a File without including external URL or credentials',async()=>{
 const bytes=new Uint8Array([255,216,255,224,1,2,3,4,5,6,7,8]);
 let call;const s=setup({fetch:async(url,options)=>{call={url,options};return new Response(bytes,{headers:{'content-type':'image/jpeg'}});}});
 const file=await s.importLink('https://images.example.com/room.jpg','image',()=>true,undefined);
 assert.equal(file.type,'image/jpeg');assert.equal(file.name,'room.jpg');assert.deepEqual(new Uint8Array(await file.arrayBuffer()),bytes);
 assert.equal(call.options.credentials,'omit');assert.equal(call.options.redirect,'error');assert.equal(call.options.referrerPolicy,'no-referrer');assert.equal(call.options.headers,undefined);
});
test('Reject HTML, wrong media, oversized and empty responses, including streamed oversize',async()=>{
 const s=setup();
 for(const response of [new Response('<html>login</html>',{headers:{'content-type':'text/html'}}),new Response('abc',{headers:{'content-type':'image/jpeg'}}),new Response('abc',{headers:{'content-type':'video/mp4','content-length':'5242881'}}),new Response('',{headers:{'content-type':'video/mp4'}}),new Response(new Uint8Array(5242881),{headers:{'content-type':'video/mp4'}})])await assert.rejects(s.responseFile(response,'video','clip'));
 await assert.rejects(s.responseFile(new Response('abc',{headers:{'content-type':'video/mp4'}}),'video','clip',()=>false));
});
