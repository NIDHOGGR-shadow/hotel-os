import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const page=name=>readFileSync(new URL(`../${name}.html`,import.meta.url),'utf8');
for(const name of ['dining','events','services','contact'])test(`${name} visual shortcut links resolve to real forms or routes`,()=>{
 const html=page(name), actions=html.match(/<div class="guest-hero-actions">([\s\S]*?)<\/div>/)?.[1];
 assert.ok(actions);const hrefs=[...actions.matchAll(/href="([^"]+)"/g)].map(m=>m[1]);assert.ok(hrefs.length);
 for(const href of hrefs){if(href.startsWith('#'))assert.ok(html.includes(`id="${href.slice(1)}"`));else assert.ok(page(href.slice(1,-5)).includes('<body'));}
});
