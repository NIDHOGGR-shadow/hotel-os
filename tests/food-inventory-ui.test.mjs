import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../staff-receipt.js',import.meta.url),'utf8');
const page=fs.readFileSync(new URL('../manage.html',import.meta.url),'utf8');
const property='00000000-0000-4000-8000-000000000001';
const order={reference:'food-00000000-0000-4000-8000-000000000002',item_name:'Stew',quantity:2,
 delivery_kind:'room',delivery_label:'101',paid_at:'2026-12-07T12:00:00Z',preparation_status:'received',
 inventory_status:'legacy_review',handoff_status:'waiting',handoff_version:7,handoff_issue_note:'',redeemedAt:null};

class Element{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.listeners={};this.attributes={};this.hidden=false;this.disabled=false;this.value='';this.className='';this._text='';this.style={};}
 set textContent(value){this._text=String(value??'');this.children=[];}
 get textContent(){return this._text+this.children.map(child=>child.textContent).join('');}
 append(...children){this.children.push(...children);}
 replaceChildren(...children){this._text='';this.children=[...children];}
 addEventListener(name,listener){this.listeners[name]=listener;}
 setAttribute(name,value){this.attributes[name]=String(value);}
 scrollIntoView(){}
 focus(){}
}
function response(body,status=200){return {ok:status>=200&&status<300,status,json:async()=>body};}
function harness({role='manager',orders=[order],confirmResult=true}={}){
 const ids={};for(const id of ['financePanel','receiptResult','redeemReceipt','receiptCamera','scanReceipt','verifyReceipt','receiptId','foodOrdersList','foodOrdersStatus','refreshFoodOrders'])ids[id]=new Element(id);
 const document={getElementById:id=>ids[id]||null,createElement:tag=>new Element(tag),addEventListener(){},body:new Element('body')};
 const calls=[];let reads=0,confirmation='';
 const context={document,window:{addEventListener(){}},fetch:async()=>response({orders:orders[Math.min(reads++,orders.length-1)]?Array.isArray(orders[0])?orders[Math.min(reads-1,orders.length-1)]:[orders[Math.min(reads-1,orders.length-1)]]:[]}),
  config:{propertyId:property},withToken:async()=> 'fixture-token',operations:async(action,params)=>{calls.push({action,params});return 'pending'},confirm:message=>{confirmation=message;return confirmResult},console,URL,AbortController,setInterval,clearInterval};
 context.window.HotelReceiptTools=undefined;
 vm.runInNewContext(source,context,{filename:'staff-receipt.js'});
 return {ids,calls,confirmation:()=>confirmation,open:async()=>{context.window.HotelReceiptTools.open(role);await new Promise(resolve=>setImmediate(resolve));}};
}

test('management page loads the current queue styles and inventory behavior',()=>{
 assert.match(page,/manage\.css\?v=food-inventory-20261207/);
 assert.match(page,/staff-receipt\.js\?v=online-inventory-20261207/);
});

test('online food order shows separate kitchen, handoff, receipt and ingredient states',async()=>{
 const h=harness();await h.open();
 const row=h.ids.foodOrdersList.children[0];
 assert.match(row.textContent,/PaymentPaid/);
 assert.match(row.textContent,/KitchenAwaiting preparation/);
 assert.match(row.textContent,/HandoffHandoff not started/);
 assert.match(row.textContent,/ReceiptNot redeemed/);
 assert.match(row.textContent,/IngredientsHistorical stock use is unknown; manager review is required/);
});

test('manager explicitly reviews eligible legacy inventory and does not mark preparation ready',async()=>{
 const h=harness({orders:[[order],[{...order,inventory_status:'pending',handoff_version:8}]]});await h.open();
 const actions=h.ids.foodOrdersList.children[0].children[1];
 const review=actions.children.find(node=>node.textContent==='Review inventory');assert.ok(review);
 await review.listeners.click();
 assert.match(h.confirmation(),/No past stock movement will be created/);
 assert.deepEqual(JSON.parse(JSON.stringify(h.calls[0])),{action:'review_food_inventory',params:{p_property:property,p_reference:order.reference,p_version:7,p_confirmed:true}});
 assert.equal(h.ids.foodOrdersList.textContent.includes('Tracked ingredients will be deducted'),true);
 assert.match(h.ids.foodOrdersStatus.textContent,/Inventory review recorded/);
});

test('restaurant and accountant can see the legacy state but not the manager review control',async()=>{
 for(const role of ['restaurant','accountant']){
  const h=harness({role});await h.open();
  const row=h.ids.foodOrdersList.children[0];
  assert.match(row.textContent,/Historical stock use is unknown/);
  assert.equal(row.textContent.includes('Review inventory'),false);
 }
});

test('already-ready legacy orders explain unknown historic stock without offering review',async()=>{
 const h=harness({orders:[{...order,preparation_status:'ready'}]});await h.open();
 const row=h.ids.foodOrdersList.children[0];
 assert.match(row.textContent,/no past ingredient movement was inferred/);
 assert.equal(row.textContent.includes('Review inventory'),false);
});
