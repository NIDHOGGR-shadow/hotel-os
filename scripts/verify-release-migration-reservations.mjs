import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root=new URL('../',import.meta.url);
const m=JSON.parse(readFileSync(new URL('supabase/release-ready/manifest.json',root),'utf8'));
const entries=m.entries;
assert.equal(entries.length,7);
assert.equal(new Set(entries.map(e=>e.filename)).size,entries.length);
assert.equal(new Set(entries.map(e=>e.filename.split('_')[0])).size,entries.length);
assert.deepEqual(entries.map(e=>e.filename),entries.map(e=>e.filename).sort());
assert.equal(entries.filter(e=>e.scope==='legacy-only').length,1);
const sha=bytes=>createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
for(const entry of entries){
 assert.match(entry.filename,/^\d{14}_[a-z0-9_]+\.sql$/);
 assert.match(entry.blob,/^[a-f0-9]{40}$/);
 const b=readFileSync(new URL('supabase/release-ready/'+entry.filename,root));
 assert.equal(sha(b),entry.blob,entry.filename);
 assert.ok(b.length>0);
 assert.ok(!readdirSync(new URL('supabase/migrations/',root)).includes(entry.filename),'Reservation must not be activated silently');
 console.log('VERIFIED-MIGRATION '+entry.filename+' '+entry.blob);
}
assert.equal(readdirSync(new URL('supabase/release-ready/',root)).filter(f=>f.endsWith('.sql')).length,entries.length);
