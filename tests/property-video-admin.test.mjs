import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../property-video-admin.js',import.meta.url),'utf8');
const window={};vm.runInNewContext(code,{window,File,Uint8Array});const api=window.HotelPropertyVideo;
const p='00000000-0000-4000-8000-000000000001',i='00000000-0000-4000-8000-000000000002';
test('Video storage accepts only exact property video paths',()=>{
 assert.equal(api.validPath(p,p+'/property-video/'+i+'.mp4'),true);assert.equal(api.validPath(p,''),true);
 for(const bad of [i+'/property-video/'+p+'.mp4',p+'/property-media/'+i+'.mp4',p+'/property-video/'+i+'.svg','https://example.com/clip.mp4',null])assert.equal(api.validPath(p,bad),false);
});
test('Video size and binary signatures checked before decoding or upload',async()=>{
 const mp4=new Uint8Array([0,0,0,24,102,116,121,112,105,115,111,109]);
 assert.equal(await api.signature(new File([mp4],'clip.mp4',{type:'video/mp4'})),'mp4');
 assert.equal(await api.signature(new File([new Uint8Array([26,69,223,163,0,0,0,0,0,0,0,0])],'clip.webm',{type:'video/webm'})),'webm');
 await assert.rejects(api.signature(new File([mp4],'clip.webm',{type:'video/webm'})));
 await assert.rejects(api.signature(new File([mp4,new Uint8Array(5242880)],'clip.mp4',{type:'video/mp4'})));
 await assert.rejects(api.signature(new File(['wrong'],'clip.mp4',{type:'video/mp4'})));
});
