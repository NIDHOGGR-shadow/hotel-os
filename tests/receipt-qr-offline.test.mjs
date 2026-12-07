import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import {crc32, inflateSync} from 'node:zlib';
import {renderReceiptQr, receiptQrFields} from '../server/receipt-qr.js';
import {checkoutReference} from '../server/checkout-attempt.js';

const vendor = new URL('../server/vendor/qrcode-terminal-0.12.0/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('PROVENANCE.json',vendor),'utf8'));
const signature = Buffer.from([137,80,78,71,13,10,26,10]);
const prefix = 'data:image/png;base64,';

test('bundled QR encoder and original license match recorded upstream Git blobs',()=>{
  assert.equal(manifest.tree,'90f66cf5c6b10bcb4358df96a9580f9eb383307b');
  assert.equal(Object.keys(manifest.source_git_blob_sha1).length,11);
  for(const [path,expected] of Object.entries(manifest.source_git_blob_sha1)) {
    const data=readFileSync(new URL(path,vendor));
    const actual=createHash('sha1').update(`blob ${data.length}\0`).update(data).digest('hex');
    assert.equal(actual,expected,path);
  }
  assert.match(readFileSync(new URL('LICENSE.MIT.txt',vendor),'utf8'),/Kazuhiko Arase/);
});

function readPng(png) {
  assert.ok(png.subarray(0,8).equals(signature));
  let offset=8;const types=[];let pixels;
  while(offset<png.length) {
    assert.ok(offset+12<=png.length);
    const length=png.readUInt32BE(offset);const end=offset+12+length;
    assert.ok(end<=png.length);
    const body=png.subarray(offset+4,end-4);
    assert.equal(crc32(body)>>>0,png.readUInt32BE(end-4));
    const type=body.toString('ascii',0,4);types.push(type);
    if(type==='IHDR')assert.deepEqual([...body.subarray(4)],[0,0,0,240,0,0,0,240,8,0,0,0,0]);
    if(type==='IDAT')pixels=inflateSync(body.subarray(4));
    if(type==='IEND')assert.equal(length,0);
    offset=end;
  }
  assert.deepEqual(types,['IHDR','IDAT','IEND']);
  assert.equal(pixels.length,240*241);
  for(let y=0;y<240;y++)assert.equal(pixels[y*241],0);
  const value=(x,y)=>pixels[y*241+x+1];
  let left=240,right=-1,top=240,bottom=-1;
  for(let y=0;y<240;y++)for(let x=0;x<240;x++){
    const px=value(x,y);assert.ok(px===0||px===255);
    if(px===0){left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);}
  }
  assert.equal(right-left,bottom-top);assert.equal(left,top);
  // Recover integer scale from the first dark finder-pattern row (7 modules).
  let run=0;while(value(left+run,top)===0)run++;
  assert.equal(run%7,0);const scale=run/7;assert.ok(scale>=1);
  assert.ok(Math.min(left,top,239-right,239-bottom)>=4*scale);
  return pixels;
}

test('production room and food QR PNGs contain correct chunks, CRCs, integer modules and quiet zone',async()=>{
  for(const kind of ['hotel','food']) {
    const ref=kind+'-'+randomUUID();
    const expected=await renderReceiptQr(ref);
    assert.ok(expected.startsWith(prefix));
    const png=Buffer.from(expected.slice(prefix.length),'base64');readPng(png);
    assert.deepEqual(await receiptQrFields(ref),{qr:expected,qrStatus:'ready'});
    assert.notEqual(await renderReceiptQr(kind+'-'+randomUUID()),expected);
  }
});

test('receipt QR accepts existing opaque references only and never serializes arbitrary customer data',async()=>{
  const property=randomUUID(),attempt=randomUUID();
  const ref=checkoutReference(property,attempt);
  assert.match(ref,/^hotel-[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(checkoutReference(property,attempt),ref);
  assert.notEqual(checkoutReference(randomUUID(),attempt),ref);
  assert.notEqual(checkoutReference(property,randomUUID()),ref);
  assert.match(await renderReceiptQr(ref),/^data:image\/png;base64,/);
  for(const bad of [null,'https://example.invalid','alice@example.invalid','hotel-'+attempt+'?name=Alice','food-'+attempt+'\n','food-'+attempt.toUpperCase(), 'hotel-'+attempt+'x']) {
    await assert.rejects(renderReceiptQr(bad),/Invalid receipt reference/);
  }
});
