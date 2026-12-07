import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('front-desk reservation actions use the full width of staff record cards',()=>{
  const css=readFileSync(new URL('../manage.css',import.meta.url),'utf8').replace(/\s+/g,' ');
  assert.match(css,/#staffWorkspaceRecords\s*>\s*\.admin-record\s*\{\s*display:\s*block\s*\}/);
});
