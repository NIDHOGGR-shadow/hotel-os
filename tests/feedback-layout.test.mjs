import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('contact feedback choices occupy a balanced two-column desktop grid',()=>{
  const html=readFileSync(new URL('../contact.html',import.meta.url),'utf8');
  assert.match(html,/<section[^>]+id="feedback"[\s\S]*?<div class="grid two">/);
});
