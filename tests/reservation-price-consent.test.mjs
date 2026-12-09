import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,resolve} from 'node:path';
import vm from 'node:vm';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const source=readFileSync(resolve(root,'reservation-approvals.js'),'utf8');
class Element{
 constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.attributes={};this.hidden=false;this.disabled=false;this.value='';this._text='';}
 set textContent(value){this._text=String(value);this.children=[];}
 get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this.children=children;this._text='';}
 addEventListener(type,fn){this.listeners[type]=fn;}
 setAttribute(key,value){this.attributes[key]=value;}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('staff approval queue shows whether the guest accepted the exact replacement quote',async()=>{
 const property='11111111-1111-4111-8111-111111111111',rootNode=new Element('main');
 const consented={id:'22222222-2222-4222-8222-222222222222',property_id:property,reservation_id:'33333333-3333-4333-8333-333333333333',
  kind:'reschedule',status:'review_required',requested_by:null,reason:'Travel dates need a change.',original_total_minor:150000,
  replacement_total_minor:180000,guest_consented_replacement_total_minor:180000,guest_price_consented_at:'2026-12-05T12:00:00Z',
  replacement_check_in:'2027-03-15',replacement_check_out:'2027-03-17',policy_version:1,expires_at:'2026-12-05T13:00:00Z',decision_note:'Reviewed and referred to finance'};
 const missing={...consented,id:'44444444-4444-4444-8444-444444444444',guest_consented_replacement_total_minor:null,guest_price_consented_at:null};
 const window={};
 vm.runInNewContext(source,{window,document:{createElement:tag=>new Element(tag)},Date,Intl,Number,Map,Set,crypto:{randomUUID:()=> '55555555-5555-4555-8555-555555555555'}});
 const ctx={property,role:'manager',isCurrent:()=>true,request:async(resource,_body,query)=>({data:resource==='reservation_change_policies'?[]:query?.state==='pending'?[]:[consented,missing]})};
 await window.HotelReservationApprovals.load(rootNode,ctx);await tick();
 assert.match(rootNode.textContent,/Guest accepted this exact quoted total/);
 assert.match(rootNode.textContent,/Guest price consent is missing or does not match this quote/);
 assert.match(rootNode.textContent,/Hotel approval and availability checks still apply/);
});
