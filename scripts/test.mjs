import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFile} from 'node:fs/promises';import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');db.exec(await readFile('drizzle/0000_availability.sql','utf8'));
db.exec(await readFile('drizzle/0001_loyalty.sql','utf8'));
db.exec(await readFile('drizzle/0002_orders.sql','utf8'));
db.exec(await readFile('drizzle/0003_staff_login.sql','utf8'));
db.exec(await readFile('drizzle/0004_workflow.sql','utf8'));
const env={STAFF_PASSWORD:'local-test-only-password',SESSION_SECRET:'local-test-only-secret-not-for-production',DB:{prepare(sql){const stmt=db.prepare(sql);return {all:async()=>({results:stmt.all()}),bind(...a){return{run:async()=>({meta:stmt.run(...a)}),first:async()=>stmt.get(...a),all:async()=>({results:stmt.all(...a)})}}}}}};
const site='https://example.test';
const call=(path,init={})=>worker.fetch(new Request(site+path,init),env);
const login=await call('/staff/login',{method:'POST',headers:{origin:site},body:new URLSearchParams({password:env.STAFF_PASSWORD})});
assert.equal(login.status,303);const session=login.headers.get('set-cookie').split(';')[0];
const admin={cookie:session,origin:site,'content-type':'application/json'};
test('staff login is independent, fail-closed and rejects spoofed identity',async()=>{
 const unauth=await call('/staff');assert.equal(unauth.status,401);assert.match(await unauth.text(),/Staff sign in/);
 assert.equal((await call('/api/staff/orders',{headers:{'oai-authenticated-user-id':'owner','oai-authenticated-user-email':'bollasanjay05@gmail.com'}})).status,403);
 assert.equal((await call('/api/staff/orders',{headers:{cookie:session.slice(0,-1)+(session.endsWith('a')?'b':'a')}})).status,403);
 assert.equal((await call('/staff/login',{method:'POST',headers:{origin:'https://evil.test'},body:new URLSearchParams({password:env.STAFF_PASSWORD})})).status,403);
 assert.equal((await call('/staff/login',{method:'POST',headers:{origin:site},body:new URLSearchParams({password:'incorrect'})})).status,401);
 assert.match(login.headers.get('set-cookie'),/Secure; HttpOnly; SameSite=Strict/);
 assert.equal((await worker.fetch(new Request(site+'/api/staff/orders',{headers:admin}),{DB:env.DB})).status,403);
 const logout=await call('/staff/logout',{method:'POST',headers:admin});assert.equal(logout.status,303);assert.match(logout.headers.get('set-cookie'),/Max-Age=0/);
 for(let i=0;i<8;i++){const r=await call('/staff/login',{method:'POST',headers:{origin:site,'CF-Connecting-IP':'192.0.2.1'},body:new URLSearchParams({password:'incorrect'})});assert.equal(r.status,401)}
 assert.equal((await call('/staff/login',{method:'POST',headers:{origin:site,'CF-Connecting-IP':'192.0.2.1'},body:new URLSearchParams({password:env.STAFF_PASSWORD})})).status,429);
});
test('shared stock and manager authorization',async()=>{
 assert.deepEqual(await (await call('/api/availability')).json(),{disabled:[],manager:false});
 let r=await call('/api/availability',{method:'POST',headers:{origin:site},body:JSON.stringify({id:0,available:false})});assert.equal(r.status,403);
 r=await call('/api/availability',{method:'POST',headers:{...admin,origin:'https://other.test'},body:JSON.stringify({id:0,available:false})});assert.equal(r.status,403);
 r=await call('/api/availability',{method:'POST',headers:admin,body:JSON.stringify({id:0,available:false})});assert.equal(r.status,200);
 assert.deepEqual(await (await call('/api/availability')).json(),{disabled:[0],manager:false});
 assert.deepEqual(await (await call('/api/availability',{headers:admin})).json(),{disabled:[0],manager:true});
 r=await call('/api/availability',{method:'POST',headers:admin,body:JSON.stringify({id:0,available:true})});assert.equal(r.status,200);
 assert.deepEqual(await (await call('/api/availability')).json(),{disabled:[],manager:false});
});
test('menu routes and WhatsApp configuration',async()=>{let html=await(await call('/')).text(),js=await(await call('/app.js')).text();assert.match(html,/Dzirciema iela 7A/);assert.doesNotMatch(html,/Dzirnavu iela 115/);assert.match(js,/37126650059/);assert.match(js,/https:\/\/wa\.me/);assert.match(js,/added to cart/);assert.match(await(await call("/catalog.js")).text(),/label:"L"/);assert.match(js,/location.href=wa\(order\)/)});

test("loyalty card, manager award and no duplicate receipt",async()=>{
 const guest={origin:site,"content-type":"application/json"};
 let r=await call("/api/loyalty",{method:"POST",headers:guest,body:"{}"});assert.equal(r.status,201);const one=await r.json();assert.match(one.code,/^KH-[A-F0-9]{16}$/);assert.equal(one.stamps,0);
 r=await call("/api/loyalty/stamp",{method:"POST",headers:guest,body:JSON.stringify({code:one.code,ref:"TEST1"})});assert.equal(r.status,403);
 r=await call("/api/loyalty/stamp",{method:"POST",headers:admin,body:JSON.stringify({code:one.code,ref:"TEST1"})});assert.equal(r.status,200);
 r=await call("/api/loyalty/stamp",{method:"POST",headers:admin,body:JSON.stringify({code:one.code,ref:"test1"})});assert.equal(r.status,409);
 assert.equal((await(await call("/api/loyalty?code="+one.code)).json()).stamps,1);
});
test("all static translation keys have nonempty Latvian and Russian translations",async()=>{
 const html=await(await call("/")).text();const source=await(await call("/i18n.js")).text();const {default:dict}=await import("data:text/javascript;base64,"+Buffer.from(source+"\nexport default translations").toString("base64"));
 for(const m of html.matchAll(/data-(?:t|placeholder)="([^"]*)"/g)){const key=m[1].replaceAll("&quot;",'"');assert.ok(dict[key]?.every(x=>x.length>0),key)};
 const photo=await call("/hero.jpg");assert.equal(photo.headers.get("content-type"),"image/jpeg");assert.ok((await photo.arrayBuffer()).byteLength>1000);
});

test("two devices cannot claim same table; payment gate and English canonical order",async()=>{
 const guest={origin:site,"content-type":"application/json"};
 const post=(path,p,headers=guest)=>call(path,{method:"POST",headers,body:JSON.stringify(p)});
 const h1="a".repeat(64),h2="b".repeat(64),key="c".repeat(64);
 const one=await (await post("/api/tables/claim",{table:1,holder:h1})).json();assert.ok(one.expires>Date.now()+1190000);
 assert.equal((await post("/api/tables/claim",{table:1,holder:h2})).status,409);
 assert.equal((await(await post("/api/tables/claim",{table:1,holder:h1})).json()).expires,one.expires);
 assert.equal((await post("/api/orders",{table:1,holder:h2,key,items:[{id:0,size:"L",qty:1}]})).status,409);
 const req={table:1,holder:h1,key,language:"ru",items:[{id:0,size:"L",qty:2}],total:1};
 let r=await post("/api/orders",req);assert.equal(r.status,201);const o=await r.json();assert.equal(o.total,1340);assert.equal(o.status,"pending");assert.equal(o.items[0].name,"Chicken kebab");assert.equal(o.language,"ru");
 r=await post("/api/orders",req);assert.equal((await r.json()).ref,o.ref);
 assert.equal((await call("/staff")).status,401);assert.equal((await call("/staff",{headers:admin})).status,200);
 assert.equal((await call("/api/staff/orders")).status,403);
 assert.equal((await post("/api/staff/payment",{ref:o.ref,method:"card"})).status,403);
 r=await post("/api/staff/payment",{ref:o.ref,method:"card"},admin);assert.equal(r.status,200);assert.equal((await r.json()).status,"accepted");
 assert.equal((await(await call("/api/orders/status?key="+key)).json()).status,"accepted");
 assert.equal((await post("/api/staff/payment",{ref:o.ref,method:"cash"},admin)).status,409);
 assert.equal((await call("/api/orders/status?key="+"d".repeat(64))).status,404);
 db.prepare("UPDATE table_claims SET expires_at=? WHERE table_no=1").run(Date.now()-1);
 assert.equal((await post("/api/tables/claim",{table:1,holder:h2})).status,200);
});
test("20 concurrent customers, duplicate submissions, stale table release and kitchen states",async()=>{
 const guest={origin:site,"content-type":"application/json"};
 const post=(path,p,headers=guest)=>call(path,{method:"POST",headers,body:JSON.stringify(p)});
 const customers=Array.from({length:20},(_,i)=>({table:i+2,holder:(i+2).toString(16).padStart(64,"0"),key:(i+100).toString(16).padStart(64,"0"),items:[{id:0,size:"M",qty:1}],language:"ru"}));
 const holds=await Promise.all(customers.map(p=>post("/api/tables/claim",p)));assert.ok(holds.every(r=>r.status===200));
 const reservations=await Promise.all(holds.map(r=>r.json()));
 const responses=await Promise.all(customers.map(p=>post("/api/orders",p)));assert.ok(responses.every(r=>r.status===201));const rows=await Promise.all(responses.map(r=>r.json()));
 assert.equal(new Set(rows.map(r=>r.ref)).size,20);
 const duplicates=await Promise.all(customers.map(p=>post("/api/orders",p)));for(let i=0;i<20;i++)assert.equal((await duplicates[i].json()).ref,rows[i].ref);
 const first=rows[0];assert.equal((await post("/api/staff/workflow",{ref:first.ref,state:"ready"},admin)).status,409);
 assert.equal((await post("/api/staff/release",{table:2,expires:reservations[0].expires},guest)).status,403);
 assert.equal((await post("/api/staff/release",{table:2,expires:reservations[0].expires-1},admin)).status,409);
 assert.equal((await post("/api/staff/release",{table:2,expires:reservations[0].expires},admin)).status,200);
 const newHolder="f".repeat(64);assert.equal((await post("/api/tables/claim",{table:2,holder:newHolder})).status,200);
 assert.equal((await post("/api/staff/release",{table:2,expires:reservations[0].expires},admin)).status,409);
 const holdsMine=await(await call("/api/tables",{headers:{"X-Table-Holder":newHolder}})).json();assert.equal(holdsMine.tables.find(t=>t.table_no===2).mine,1);
 assert.equal((await post("/api/staff/payment",{ref:first.ref,method:"cash"},admin)).status,200);
 for(const state of ["preparing","ready","done"]){const response=await post("/api/staff/workflow",{ref:first.ref,state},admin);assert.equal(response.status,200);assert.equal((await response.json()).status,state);assert.equal((await(await call("/api/orders/status?key="+customers[0].key)).json()).status,state)}
 assert.equal((await post("/api/staff/workflow",{ref:first.ref,state:"preparing"},admin)).status,409);
});
test("WhatsApp only after authorized payment, exactly one request, no public phone number",async()=>{
 const guest={origin:site,"content-type":"application/json"},post=(path,p,headers=guest)=>call(path,{method:"POST",headers,body:JSON.stringify(p)});
 const p={table:25,holder:"8".repeat(64),key:"9".repeat(64),items:[{id:0,size:"S",qty:1}],phone:"+37120000000",wa_consent:true,language:"ru"};
 assert.equal((await post("/api/tables/claim",p)).status,200);
 assert.equal((await post("/api/orders",p)).status,409,"no phone collection while not configured");
 env.WA_PHONE_NUMBER_ID="123";env.WA_ACCESS_TOKEN="mock-token-not-a-real-credential";env.WA_GRAPH_VERSION="v27.0";env.WA_CONFIRM_TEMPLATE="order_confirmed";
 let sends=0;const original=globalThis.fetch;
 globalThis.fetch=async(url,init)=>{assert.match(url,/graph.facebook.com\/v27.0\/123\/messages/);const payload=JSON.parse(init.body);assert.equal(payload.to,"37120000000");assert.equal(payload.type,"template");assert.equal(payload.template.language.code,"ru");sends++;return new Response(JSON.stringify({messages:[{id:"fake-message-id"}]}),{status:200})};
 try{
  const o=await(await post("/api/orders",p)).json();assert.equal(o.whatsapp_status,"waiting_payment");assert.equal(o.customer_phone,undefined);assert.equal(sends,0);
  const responses=await Promise.all(Array.from({length:3},()=>post("/api/staff/payment",{ref:o.ref,method:"cash"},admin)));assert.ok(responses.every(r=>r.status===200));assert.equal(sends,1);
  assert.equal((await(await call("/api/orders/status?key="+p.key)).json()).whatsapp_status,"submitted");assert.equal(db.prepare("SELECT customer_phone FROM table_orders WHERE ref=?").get(o.ref).customer_phone,null);
  assert.equal((await post("/api/staff/whatsapp-retry",{ref:o.ref},admin)).status,409);assert.equal(sends,1);
 }finally{globalThis.fetch=original;for(const k of ["WA_PHONE_NUMBER_ID","WA_ACCESS_TOKEN","WA_GRAPH_VERSION","WA_CONFIRM_TEMPLATE"])delete env[k]}
});
test("direct kitchen login keeps station selection",async()=>{
 const page=await call("/staff?view=kitchen");assert.match(await page.text(),/action="\/staff\/login\?view=kitchen"/);
 assert.equal(page.headers.get("referrer-policy"),"same-origin");
 const response=await call("/staff/login?view=kitchen",{method:"POST",headers:{origin:site,"CF-Connecting-IP":"192.0.2.3"},body:new URLSearchParams({password:env.STAFF_PASSWORD})});
 assert.equal(response.status,303);assert.equal(response.headers.get("location"),"/staff?view=kitchen")
});

test("photo and sourced delivery prices match menu and server total",async()=>{
 const code=await(await call("/catalog.js")).text();const {default:m}=await import("data:text/javascript;base64,"+Buffer.from(code+"\nexport default allowedMenu.map(m=>({...m,sizes:sizes(m)}))").toString("base64"));
 const byid=id=>m.find(x=>x.id===id);assert.deepEqual(byid(0).sizes.map(s=>s.price),[470,570,670]);assert.deepEqual(byid(15).sizes,[{label:"S",price:470},{label:"L",price:670}]);
 for(const [id,price] of [[4,950],[5,770],[6,820],[7,650],[8,700],[11,770],[12,770],[13,770],[14,770],[18,670],[19,600],[20,600],[21,600],[22,770],[24,520],[33,170],[34,210],[37,110]])assert.equal(byid(id).price,price);
 assert.deepEqual(m.filter(x=>x.priceConfirmed===false).map(x=>x.id),[]);for(const [id,price] of [[9,950],[10,1150],[16,3200],[17,790],[25,500],[35,250],[36,190]])assert.equal(byid(id).price,price);
 const headers={origin:site,"content-type":"application/json"};const holder="5".repeat(64),key="6".repeat(64);
 assert.equal((await call("/api/tables/claim",{method:"POST",headers,body:JSON.stringify({table:30,holder})})).status,200);
 const res=await call("/api/orders",{method:"POST",headers,body:JSON.stringify({table:30,holder,key,items:[{id:9,size:"Regular",qty:1}]})});assert.equal(res.status,201);assert.equal((await res.json()).total,950);
});

test("completed history is staff-only, excludes active tickets and retrieves older orders",async()=>{
 assert.equal((await call("/api/staff/completed")).status,403);
 assert.equal((await call("/api/staff/completed?before=bad",{headers:admin})).status,400);
 const saved=db.prepare("SELECT ref FROM table_orders WHERE kitchen_state='done'").get();assert.ok(saved);
 db.prepare("UPDATE table_orders SET completed_at=? WHERE ref=?").run(Date.now()-3*86400000,saved.ref);
 const live=await (await call("/api/staff/orders",{headers:admin})).json();assert.ok(live.orders.every(x=>x.status!=="done"));
 const history=await (await call("/api/staff/completed",{headers:admin})).json();assert.ok(history.orders.some(x=>x.ref===saved.ref));assert.ok(history.orders.every(x=>x.status==="done"));assert.equal(history.next,null);
 const html=await(await call("/staff?view=kitchen",{headers:admin})).text();assert.match(html,/id="historyTab"/);assert.match(html,/id="historyPanel"/);
});
test("completed history paginates without duplicates even with identical completion times",async()=>{
 const rows=Array.from({length:53},(_,i)=>({ref:"KH-"+(0x10000+i).toString(16).padStart(10,"0").toUpperCase(),key:(0x20000+i).toString(16).padStart(64,"0")}));
 const at=Date.now()-10000;
 const insert=db.prepare("INSERT INTO table_orders(ref,order_key,table_no,holder,items,notes,total,language,status,created_at,kitchen_state,completed_at) VALUES(?,?,1,?,'[]','',0,'en','accepted',?,'done',?)");
 for(const x of rows)insert.run(x.ref,x.key,"a".repeat(64),at,at);
 const one=await (await call("/api/staff/completed",{headers:admin})).json();assert.equal(one.orders.length,50);assert.ok(one.next);
 const two=await (await call("/api/staff/completed?"+new URLSearchParams(one.next),{headers:admin})).json();assert.equal(two.orders.length,4);assert.equal(two.next,null);
 assert.equal(new Set([...one.orders,...two.orders].map(o=>o.ref)).size,54);
});
