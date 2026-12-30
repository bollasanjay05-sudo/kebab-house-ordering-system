import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../web/staff.html',import.meta.url),'utf8');
const staff=readFileSync(new URL('../web/staff.js',import.meta.url),'utf8');

test('closing checklist is collapsed by default below all inventory sections',()=>{
 const start=html.indexOf('<details class="section" id="closingPanel"');
 assert(start>html.indexOf('id="recipePanel"')&&start>html.indexOf('id="inventoryPanel"'));
 assert.match(html,/<details class="section" id="closingPanel" aria-label="Closing checklist"><summary/);
 assert.equal((html.match(/id="closingPanel"/g)||[]).length,1);
 assert.match(html,/<dialog id="closingDialog"/);
});

test('closing window expands checklist once and retains manual collapse, modal and settings',()=>{
 const state={};
 const el=id=>state[id]??={open:false, value:'', textContent:'', classList:{toggle(){}},replaceChildren(){},showModal(){this.open=true},close(){this.open=false}};
 let ack=false;
 const ctx=vm.createContext({$:el,closingTaskCard:t=>t,closeAcknowledged:()=>ack,managing:true});
 const declarations=staff.match(/let closeSnapshot=null[^\n]+/)[0];
 const render=staff.slice(staff.indexOf('function renderClosing()'),staff.indexOf('async function refreshClosing()'));
 vm.runInContext(declarations+'\n'+render,ctx);
 const snapshot=(key,due=true)=>({window_key:key,config:{close_time:'22:00',lead_minutes:30,revision:1},tasks:[{task_id:'oil',next_due:'2026-12-30',due}]});
 const draw=s=>{ctx.snapshot=s;vm.runInContext('closeSnapshot=snapshot;renderClosing()',ctx)};
 draw(snapshot(null));
 assert.equal(el('closingPanel').open,false);
 assert.equal(el('closingDialog').open,false);
 assert.match(el('closingSummary').textContent,/22:00/);
 draw(snapshot('2026-12-30'));
 assert.equal(el('closingPanel').open,true);
 assert.equal(el('closingDialog').open,true);
 assert.equal(el('closingTime').value,'22:00');
 el('closingPanel').open=false;
 ack=true;
 el('closingDialog').open=false;
 draw(snapshot('2026-12-30'));
 assert.equal(el('closingPanel').open,false);
 assert.equal(el('closingDialog').open,false);
 draw(snapshot(null));
 ack=false;
 draw(snapshot('2026-12-31',false));
 assert.equal(el('closingPanel').open,false);
 draw(snapshot('2026-12-31'));
 assert.equal(el('closingPanel').open,true);
 assert.equal(el('closingDialog').open,true);
});
