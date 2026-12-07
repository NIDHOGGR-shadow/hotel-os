import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const publicPages=['index.html','rooms.html','room.html','book.html','dining.html','experiences.html','events.html','services.html','gallery.html','contact.html','about.html','offers.html'];

test('public HTML begins with its doctype and contains no shell startup diagnostics',()=>{
 for(const file of publicPages){
  const html=fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
  assert.match(html,/^<!doctype html>/i,`${file} must start at the doctype`);
  assert.doesNotMatch(html,/\/home\/noirxvii\/\.bash(?:rc|_profile)/,`${file} must not contain shell startup output`);
  assert.doesNotMatch(html,/↗/,`${file} must use supported navigation arrows`);
 }
});
