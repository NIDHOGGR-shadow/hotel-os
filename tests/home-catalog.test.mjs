import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const home=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
const renderer=fs.readFileSync(new URL('../home-room-catalog.js',import.meta.url),'utf8');
const theme=fs.readFileSync(new URL('../site-shell.css',import.meta.url),'utf8');

test('homepage room cards consume the live public catalog and keep room identity through detail and booking',()=>{
 assert.match(home,/id="roomsGrid"/);
 assert.match(home,/home-room-catalog\.js/);
 assert.match(renderer,/fetch\('\/api\/public-catalog'/);
 assert.match(renderer,/room\.html\?roomTypeId=/);
 assert.match(renderer,/book\.html\?roomTypeId=/);
 assert.match(renderer,/room\.nightlyRateMinor\/100/);
 assert.doesNotMatch(renderer,/roomCount|room\.capacity\s*\|\|\s*\d+/);
});

test('homepage catalog renderer and inline script parse',()=>{
 assert.doesNotThrow(()=>new vm.Script(renderer,{filename:'home-room-catalog.js'}));
 assert.match(home,/<script src="\/home-room-catalog\.js" defer>/);
 assert.doesNotMatch(home,/<script src="\/hotel\.js"/);
 const inline=home.match(/<script>([\s\S]*?)<\/script>/);assert.ok(inline);assert.doesNotThrow(()=>new vm.Script(inline[1],{filename:'index inline script'}));
});

test('shared light theme uses readable accent contrast',()=>{
 assert.match(theme,/--wine:#72512F/);
 assert.match(theme,/--copper:#72512F/);
});
