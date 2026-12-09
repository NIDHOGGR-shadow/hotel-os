import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {test} from 'node:test';
const code=readFileSync(new URL('../hotel-media.js',import.meta.url),'utf8');
const webp=new Uint8Array([82,73,70,70,0,0,0,0,87,69,66,80,1,2]);
const jpeg=new Uint8Array([255,216,255,224,0,0,0,0,0,0,0,0]);
function harness(overrides={}){
 let bitmapClosed=0,draws=[];
 const bitmap={width:4200,height:2800,close(){bitmapClosed++}};
 const canvas={width:0,height:0,getContext:()=>({clearRect(){},drawImage(...a){draws.push(a.slice(3))}}),toBlob(fn){fn(new Blob([webp],{type:'image/webp'}))}};
 const context={window:{},File,Blob,Uint8Array,document:{createElement:()=>canvas},createImageBitmap:async()=>bitmap,...overrides};
 runInNewContext(code,context);
 return {api:context.window.HotelMedia,closed:()=>bitmapClosed,draws};
}
test('valid small image remains unmodified',async()=>{
 const {api}=harness();const file=new File([jpeg],'room.jpg',{type:'image/jpeg'});const r=await api.prepareImage(file);
 assert.equal(r.ext,'jpg');assert.equal(r.file,file);
});
test('large valid image resizes proportionally to 2400px and checks WebP bytes',async()=>{
 const {api,closed,draws}=harness();const file=new File([jpeg,new Uint8Array(6*1024*1024)],'room.jpg',{type:'image/jpeg'});
 const r=await api.prepareImage(file);
 assert.equal(r.ext,'webp');assert.equal(r.file.type,'image/webp');assert.ok(r.file.size<5*1024*1024);assert.equal(closed(),1);
 assert.deepEqual(draws[0],[2400,1600]);
});
test('invalid signature and oversized input never decode',async()=>{
 let decoded=0;const {api}=harness({createImageBitmap:async()=>{decoded++;throw Error('must not decode')}});
 await assert.rejects(api.prepareImage(new File(['wrong'],'room.jpg',{type:'image/jpeg'})),/not a valid image/);
 await assert.rejects(api.prepareImage(new File([jpeg,new Uint8Array(26*1024*1024)],'room.jpg',{type:'image/jpeg'})),/25 MB/);
 assert.equal(decoded,0);
});
test('failed decode is a user-facing error, not fake upload success',async()=>{
 const {api}=harness({createImageBitmap:async()=>{throw Error('decode failed')}});
 await assert.rejects(api.prepareImage(new File([jpeg,new Uint8Array(6*1024*1024)],'room.jpg',{type:'image/jpeg'})),/Could not read or resize/);
});
test('session change during preparation blocks storage and assignment',async()=>{
 const property='00000000-0000-4000-8000-000000000001',item='00000000-0000-4000-8000-000000000002';
 let calls=0;
 const {api}=harness({session:{},currentRole:'owner',config:{propertyId:property,supabaseUrl:'https://example.supabase.co'},staffScope:()=>({property,role:'owner'}),staffCurrent:()=>false,withToken:async()=>{calls++;return 'test'},fetch:async()=>{calls++;throw Error('unexpected request')},operations:async()=>{calls++}});
 await assert.rejects(api.upload(new File([jpeg],'photo.jpg',{type:'image/jpeg'}),'room-types',item),/Staff session changed/);
 assert.equal(calls,0);
});
