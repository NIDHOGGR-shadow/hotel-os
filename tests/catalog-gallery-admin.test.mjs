import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {validateAction} from '../server/api-core.ts';
const property='00000000-0000-4000-8000-000000000001',entity='00000000-0000-4000-8000-000000000002',photo='00000000-0000-4000-8000-000000000003';
const base={p_property:property,p_kind:'room-types',p_entity:entity};
test('gallery uses existing scoped RPC and valid exact destination',()=>{
 const p=validateAction('manage_catalog_photo',{...base,p_action:'add',p_path:property+'/room-types/'+entity+'/'+photo+'.webp',p_caption:''});
 assert.equal(p.fn,'hotel_manage_catalog_photo');
 assert.equal(p.params.p_action,'add');
});
test('gallery rejects foreign path and wrong mutation shape',()=>{
 assert.throws(()=>validateAction('manage_catalog_photo',{...base,p_action:'add',p_path:entity+'/room-types/'+entity+'/'+photo+'.webp'}));
 assert.throws(()=>validateAction('manage_catalog_photo',{...base,p_action:'remove'}));
 assert.throws(()=>validateAction('manage_catalog_photo',{...base,p_action:'cover',p_photo:photo,p_path:property+'/room-types/'+entity+'/'+photo+'.webp'}));
 assert.throws(()=>validateAction('manage_catalog_photo',{...base,p_action:'caption',p_photo:photo,p_caption:'x'.repeat(121)}));
 assert.equal(validateAction('manage_catalog_photo',{...base,p_action:'caption',p_photo:photo,p_caption:''}).params.p_caption,'');
});
test('gallery row validation refuses other properties and invalid limits',()=>{
 const ctx={window:{HotelMedia:{url:()=>'/approved.webp'}}};runInNewContext(readFileSync(new URL('../catalog-gallery-admin.js',import.meta.url),'utf8'),ctx);
 const row={property_id:property,kind:'room-types',entity_id:entity,id:photo,caption:'',position:1,path:property+'/room-types/'+entity+'/'+photo+'.webp'};
 assert.equal(ctx.window.HotelGalleryAdmin.valid([row],{property},'room-types',entity),true);
 assert.equal(ctx.window.HotelGalleryAdmin.valid([{...row,property_id:entity}],{property},'room-types',entity),false);
 assert.equal(ctx.window.HotelGalleryAdmin.valid([row,row],{property},'room-types',entity),false);
});
