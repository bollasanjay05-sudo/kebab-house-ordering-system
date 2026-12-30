import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFile,readdir} from 'node:fs/promises';
import worker from '../dist/server/index.js';

test("simulated busy shift: all 30 tables, sauce split, stock deduction, payment, kitchen, collection and owner sales",async()=>{
 const db=new DatabaseSync(':memory:');
 try{
  for(const name of (await readdir('drizzle')).filter(x=>x.endsWith('.sql')).sort())db.exec(await readFile('drizzle/'+name,'utf8'));
  const env={OWNER_PASSWORD:'test-only-owner-password-1234',STAFF_PASSWORD:'test-only-staff-password',SESSION_SECRET:'test-only-session-secret-never-production',DB:{prepare(sql){const stmt=db.prepare(sql);return{all:async()=>({results:stmt.all()}),first:async()=>stmt.get(),bind(...a){return{run:async()=>({meta:stmt.run(...a)}),first:async()=>stmt.get(...a),all:async()=>({results:stmt.all(...a)})}}}}}};
  const origin='https://stress-test.example.invalid';const call=(path,init={})=>worker.fetch(new Request(origin+path,init),env);
  const auth=async(role,pw)=>{const r=await call('/'+role+'/login',{method:'POST',headers:{origin,'CF-Connecting-IP':'192.0.2.199'},body:new URLSearchParams({password:pw})});assert.equal(r.status,303);return {origin,cookie:r.headers.get('set-cookie').split(';')[0],'content-type':'application/json'}};
  const admin=await auth('staff',env.STAFF_PASSWORD),owner=await auth('owner',env.OWNER_PASSWORD),guest={origin,'content-type':'application/json','CF-Connecting-IP':'192.0.2.100'};
  const rawPost=(path,p,headers=guest)=>call(path,{method:"POST",headers,body:JSON.stringify(p)});
  const post=async(path,p,headers=guest,status=200)=>{const r=await rawPost(path,p,headers);const j=await r.json();assert.equal(r.status,status,JSON.stringify(j));return j};
  await post('/api/staff/inventory',{name:'TEST ingredient',unit:'kg',quantity:60},admin);
  await post('/api/staff/recipes',{item_id:0,size:'S',expected_revision:0,components:[{name:'TEST ingredient',unit:'kg',milli:160}]},admin);
  const customers=Array.from({length:30},(_,i)=>({table:i+1,holder:(i+1).toString(16).padStart(64,'0'),key:(i+100).toString(16).padStart(64,'0'),items:[{id:0,size:'S',qty:1,sauce:'garlic'},{id:0,size:'S',qty:1,sauce:'bbq'}],language:['lv','ru','en'][i%3]}));
  await Promise.all(customers.map(p=>post('/api/tables/claim',p)));
  assert.equal((await rawPost('/api/orders',{...customers[0],items:[{id:0,size:'S',qty:1,sauce:'invented-sauce'}]})).status,400);
  const orders=await Promise.all(customers.map(p=>post('/api/orders',p,guest,201)));
  assert.equal(new Set(orders.map(o=>o.ref)).size,30);
  for(const o of orders){assert.equal(o.total,1000);assert.deepEqual(o.items.map(i=>i.sauce),['garlic','bbq']);assert.deepEqual(o.items.map(i=>i.sauceName),['Garlic','BBQ']);assert.equal(o.status,'pending')}
  assert.equal(db.prepare("SELECT quantity FROM stock_inventory").get().quantity,60);
  const paid=await Promise.all(orders.map((o,i)=>post('/api/staff/payment',{ref:o.ref,method:i%2?'cash':'card',expected_total:o.total,expected_items:JSON.stringify(o.items)},admin)));
  assert.ok(paid.every(o=>o.status==='accepted'&&o.inventory.movements.length===1&&o.inventory.movements[0].required_milli===320&&o.inventory.movements[0].applied===1));
  assert.equal(db.prepare("SELECT quantity FROM stock_inventory").get().quantity,50.4);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM recipe_order_runs").get().n,30);
  await post('/api/staff/payment',{ref:orders[0].ref,method:'card',expected_total:orders[0].total,expected_items:JSON.stringify(orders[0].items)},admin);
  assert.equal(db.prepare("SELECT quantity FROM stock_inventory").get().quantity,50.4);
  for(const state of ['preparing','ready','done'])await Promise.all(orders.map(o=>post('/api/staff/workflow',{ref:o.ref,state},admin)));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM table_orders WHERE kitchen_state='done'").get().n,30);
  const completed=await(await call('/api/staff/completed',{headers:admin})).json();assert.equal(completed.orders.length,30);
  const day=await(await call('/api/staff/totals',{headers:admin})).json();assert.deepEqual({count:day.count,cash:day.cash,card:day.card,total:day.total},{count:30,cash:15000,card:15000,total:30000});
  const m=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Riga',year:'numeric',month:'2-digit'}).format(new Date());const report=await(await call('/api/owner/reports?month='+m,{headers:owner})).json();assert.equal(report.count,30);assert.equal(report.total,30000);assert.equal(report.items.find(x=>x.id===0).qty,60);
  const csv=await call('/api/owner/reports.csv?month='+m,{headers:owner});assert.equal(csv.status,200);assert.equal((await csv.text()).split('\r\n').length,31);
 }finally{db.close()}
});
