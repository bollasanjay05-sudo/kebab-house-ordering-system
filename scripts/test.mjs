import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFile} from 'node:fs/promises';import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');db.exec(await readFile('drizzle/0000_availability.sql','utf8'));
db.exec(await readFile('drizzle/0001_loyalty.sql','utf8'));
db.exec(await readFile('drizzle/0002_orders.sql','utf8'));
db.exec(await readFile('drizzle/0003_staff_login.sql','utf8'));
db.exec(await readFile('drizzle/0004_workflow.sql','utf8'));
db.exec(await readFile('drizzle/0005_management.sql','utf8'));db.exec(await readFile('drizzle/0005_management.sql','utf8'));db.exec(await readFile('drizzle/0006_closing_tasks.sql','utf8'));db.exec(await readFile('drizzle/0007_order_gate.sql','utf8'));db.exec(await readFile('drizzle/0006_closing_tasks.sql','utf8'));db.exec(await readFile('drizzle/0007_order_gate.sql','utf8'));
db.exec(await readFile('drizzle/0008_recipe_inventory.sql','utf8'));db.exec(await readFile('drizzle/0008_recipe_inventory.sql','utf8'));
const env={OWNER_PASSWORD:'local-test-owner-password-only',STAFF_PASSWORD:'local-test-only-password',SESSION_SECRET:'local-test-only-secret-not-for-production',DB:{prepare(sql){const stmt=db.prepare(sql);return {all:async()=>({results:stmt.all()}),first:async()=>stmt.get(),bind(...a){return{run:async()=>({meta:stmt.run(...a)}),first:async()=>stmt.get(...a),all:async()=>({results:stmt.all(...a)})}}}}}};
const site='https://example.test';
const rawCall=(path,init={})=>worker.fetch(new Request(site+path,init),env);
const call=(path,init={})=>{if(path==="/api/staff/payment"&&init.body&&typeof init.body==="string"){const p=JSON.parse(init.body);if(p.expected_total===undefined){const o=db.prepare("SELECT total,items FROM table_orders WHERE ref=?").get(p.ref);if(o)init={...init,body:JSON.stringify({...p,expected_total:o.total,expected_items:o.items})}}}return rawCall(path,init)};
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
test('menu routes and WhatsApp configuration',async()=>{let html=await(await call('/')).text(),js=await(await call('/app.js')).text();assert.match(html,/Dzirciema iela 7A/);assert.doesNotMatch(html,/Dzirnavu iela 115/);assert.match(js,/37126650059/);assert.match(js,/https:\/\/wa\.me/);assert.match(js,/added to cart/);assert.match(await(await call("/catalog.js")).text(),/"label":"L"/);assert.match(js,/location.href=wa\(order\)/)});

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
 let r=await post("/api/orders",req);assert.equal(r.status,201);const o=await r.json();assert.equal(o.total,1580);assert.equal(o.status,"pending");assert.equal(o.items[0].name,"Chicken kebab");assert.equal(o.language,"ru");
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

test("photographed menu prices, variants, images and server total",async()=>{
 const code=await(await call("/catalog.js")).text();const {default:m}=await import("data:text/javascript;base64,"+Buffer.from(code+"\nexport default allowedMenu.map(m=>({...m,sizes:sizes(m)}))").toString("base64"));
 const byid=id=>m.find(x=>x.id===id);assert.deepEqual(byid(0).sizes.map(s=>s.price),[500,690,790,990]);assert.deepEqual(byid(15).sizes,[{label:"L",price:700}]);assert.deepEqual(byid(11).sizes.map(s=>s.price),[740,940]);
 for(const [id,price] of [[5,890],[6,820],[7,790],[8,850],[9,770],[10,770],[17,700],[18,870],[19,800],[20,800],[21,800],[22,900],[23,450],[24,520],[27,1190],[28,950],[29,850],[30,850],[31,820],[32,920],[33,170],[34,250],[37,130]])assert.equal(byid(id).price,price);
 for(const id of [4,16,25,26,35,36,38,39,40,41])assert.equal(byid(id),undefined);
 assert.ok(m.length>=220);assert.ok(m.every(x=>x.lv&&x.ru&&x.image&&x.sizes.every(v=>Number.isInteger(v.price))));
 const imagePaths=new Set(m.map(x=>x.image));for(const path of imagePaths){const r=await call(path);assert.equal(r.status,200,path);assert.equal(r.headers.get("content-type"),"image/webp",path);assert.ok((await r.arrayBuffer()).byteLength>100,path)}
 assert.equal((await call("/menu-images/missing.webp")).status,404);
 const headers={origin:site,"content-type":"application/json"};const holder="5".repeat(64),key="6".repeat(64);
 assert.equal((await call("/api/tables/claim",{method:"POST",headers,body:JSON.stringify({table:30,holder})})).status,200);
 const restricted=m.find(x=>x.counterOnly);assert.ok(restricted);assert.equal((await call("/api/orders",{method:"POST",headers,body:JSON.stringify({table:30,holder,key,items:[{id:restricted.id,size:restricted.sizes[0].label,qty:1}]})})).status,400);
 const res=await call("/api/orders",{method:"POST",headers,body:JSON.stringify({table:30,holder,key,items:[{id:9,size:"Regular",qty:1}]})});assert.equal(res.status,201);const o=await res.json();assert.equal(o.total,770);assert.equal(o.items[0].ru,byid(9).ru);
});
test("customer privacy and security headers; owner assets private",async()=>{
 const page=await call("/");assert.equal(page.headers.get("x-content-type-options"),"nosniff");assert.equal(page.headers.get("x-frame-options"),"DENY");assert.match(page.headers.get("content-security-policy"),/script-src 'self'/);assert.match(page.headers.get("permissions-policy"),/geolocation=\(\)/);
 const html=await page.text();for(const id of ["privacyDialog","cookiesDialog","termsDialog","clearDevice"])assert.ok(html.includes('id="'+id+'"'));
 assert.equal((await call("/owner.js")).status,403);assert.equal((await call("/owner.js",{headers:admin})).status,403);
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
test("owner credential isolates report and archive operations; archived financial data remains",async()=>{
 const ownLogin=await call('/owner/login',{method:'POST',headers:{origin:site},body:new URLSearchParams({password:env.OWNER_PASSWORD})});
 assert.equal(ownLogin.status,303);assert.equal(ownLogin.headers.get('location'),'/owner');
 const own={cookie:ownLogin.headers.get('set-cookie').split(';')[0],origin:site,'content-type':'application/json'};
 const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Riga',year:'numeric',month:'2-digit'}).format(new Date());
 assert.equal((await call('/owner',{headers:admin})).status,401);assert.equal((await call('/owner',{headers:own})).status,200);
 assert.equal((await call('/api/owner/reports?month='+month,{headers:admin})).status,403);
 assert.equal((await call('/api/staff/orders',{headers:own})).status,403);
 const missing=await worker.fetch(new Request(site+'/owner',{headers:own}),{...env,OWNER_PASSWORD:undefined});assert.equal(missing.status,401);
 const wrong=await call('/owner/login',{method:'POST',headers:{origin:site},body:new URLSearchParams({password:env.STAFF_PASSWORD})});assert.equal(wrong.status,401);
 const report=await call('/api/owner/reports?month='+month,{headers:own});assert.equal(report.status,200);const before=await report.json();assert.equal(before.month,month);assert.equal(before.months.length,12);assert.equal(before.total,before.cash+before.card);
 const order=db.prepare("SELECT ref FROM table_orders WHERE kitchen_state='done' AND status='accepted' AND accepted_at IS NOT NULL LIMIT 1").get();
 const arch=(head,reason)=>call('/api/owner/archive',{method:'POST',headers:head,body:JSON.stringify({ref:order.ref,reason})});
 assert.equal((await arch(admin,'archive test')).status,403);assert.equal((await arch({...own,origin:'https://evil.test'},'archive test')).status,403);assert.equal((await arch(own,'archive test')).status,200);assert.equal((await arch(own,'archive test')).status,409);
 assert.ok(db.prepare("SELECT * FROM table_orders WHERE ref=?").get(order.ref));
 const after=await(await call('/api/owner/reports?month='+month,{headers:own})).json();assert.equal(after.total,before.total);assert.equal(after.count,before.count);assert.ok(after.orders.some(o=>o.ref===order.ref&&o.archived_at));
 assert.equal((await (await call('/api/staff/completed',{headers:admin})).json()).orders.some(o=>o.ref===order.ref),false);
 const csv=await call('/api/owner/reports.csv?month='+month,{headers:own});assert.equal(csv.status,200);assert.match(csv.headers.get('content-type'),/text\/csv/);assert.match(await csv.text(),/Paid amount EUR/);
});
test("inventory and pending order modification reject malformed and stale edits, preserve paid data",async()=>{
 const guest={origin:site,'content-type':'application/json'};
 const post=(path,p,headers=admin)=>call(path,{method:"POST",headers,body:JSON.stringify(p)});
 assert.equal((await call('/api/staff/inventory')).status,403);
 assert.equal((await post('/api/staff/inventory',{name:'Chicken',quantity:-1,unit:'kg'})).status,400);
 assert.equal((await post('/api/staff/inventory',{name:'Chicken',quantity:1,unit:'kg'})).status,200);
 const beforeStock=db.prepare("SELECT * FROM stock_inventory WHERE name='Chicken'").get();
 assert.equal((await post('/api/staff/inventory',{name:'chicken',quantity:5,unit:'kg',expected_quantity:beforeStock.quantity,expected_unit:beforeStock.unit,expected_updated_at:beforeStock.updated_at})).status,200);
 assert.equal((await(await call('/api/staff/inventory',{headers:admin})).json()).items[0].quantity,5);
 const raw=db.prepare("SELECT * FROM table_orders WHERE status='pending' LIMIT 1").get(),items=JSON.parse(raw.items);
 const edit={ref:raw.ref,expected_total:raw.total,expected_items:raw.items,notes:'please adjust',reason:'missing item',items:items.map(x=>({id:x.id,size:x.size,qty:x.qty+1}))};
 assert.equal((await post('/api/staff/modify',edit,guest)).status,403);
 const changed=await post('/api/staff/modify',edit);assert.equal(changed.status,200);const saved=await changed.json();assert.ok(saved.total>raw.total);assert.equal(saved.notes,'please adjust');
 assert.equal(db.prepare('SELECT COUNT(*) AS n FROM order_edits WHERE ref=?').get(raw.ref).n,1);
 assert.equal((await post('/api/staff/modify',edit)).status,409);
 assert.equal((await post('/api/staff/payment',{ref:raw.ref,method:'card'})).status,200);
 assert.equal((await post('/api/staff/modify',{...edit,expected_total:saved.total,expected_items:JSON.stringify(saved.items)})).status,409);
 const today=await(await call('/api/staff/totals',{headers:admin})).json();assert.equal(today.total,today.cash+today.card);
});

test("payment rejects stale order or missing snapshot; paid kitchen note cannot change sales",async()=>{
 const pending=db.prepare("SELECT * FROM table_orders WHERE status='pending' LIMIT 1").get();assert.ok(pending);
 const payment=(p)=>rawCall("/api/staff/payment",{method:"POST",headers:admin,body:JSON.stringify({ref:pending.ref,method:"cash",...p})});
 assert.equal((await payment({})).status,409);assert.equal((await payment({expected_total:pending.total+1,expected_items:pending.items})).status,409);
 assert.equal((await payment({expected_total:pending.total,expected_items:pending.items})).status,200);
 const post=(path,p,headers=admin)=>rawCall(path,{method:"POST",headers,body:JSON.stringify(p)});
 const note={ref:pending.ref,notes:"No onions, as requested",reason:"customer request",expected_notes:pending.notes};
 assert.equal((await post("/api/staff/paid-note",note,{origin:site,"content-type":"application/json"})).status,403);
 assert.equal((await post("/api/staff/paid-note",note)).status,200);
 assert.equal((await post("/api/staff/paid-note",note)).status,409);
 const saved=db.prepare("SELECT * FROM table_orders WHERE ref=?").get(pending.ref);
 assert.equal(saved.notes,note.notes);assert.equal(saved.total,pending.total);assert.equal(saved.items,pending.items);
});

test("public request throttling rejects abuse without blocking a normal 20-user group",async()=>{
 const h={origin:site,"content-type":"application/json","CF-Connecting-IP":"192.0.2.100"};
 // Malformed reservation payloads do not occupy a table; they still use the request budget.
 const req=()=>rawCall("/api/tables/claim",{method:"POST",headers:h,body:"{}"});
 for(let i=0;i<120;i++)assert.equal((await req()).status,400);
 assert.equal((await req()).status,429);
});
test("manager closes/reopens ordering atomically without deleting existing orders",async()=>{
 const guest={origin:site,"content-type":"application/json"};
 const post=(path,p,headers=guest)=>rawCall(path,{method:"POST",headers,body:JSON.stringify(p)});
 const get=async()=>await(await call("/api/order-state")).json();
 assert.deepEqual(await get(),{open:true});
 assert.equal((await post("/api/staff/order-state",{open:false,revision:0})).status,403);
 assert.equal((await post("/api/staff/order-state",{open:false,revision:0},{...admin,origin:"https://other.invalid"})).status,403);
 db.prepare("DELETE FROM table_claims WHERE table_no IN (29,30)").run();
 const holder="9a".repeat(32),key="9b".repeat(32),newKey="9c".repeat(32),order={table:30,holder,key,items:[{id:0,size:"S",qty:1}]};
 assert.equal((await post("/api/tables/claim",{table:30,holder})).status,200);
 const existing=await(await post("/api/orders",order)).json();assert.ok(existing.ref);
 const gate=await(await call("/api/staff/order-state",{headers:admin})).json();
 assert.equal((await post("/api/staff/order-state",{open:false,revision:gate.revision},admin)).status,200);
 assert.deepEqual(await get(),{open:false});
 assert.equal((await post("/api/tables/claim",{table:29,holder})).status,409);
 assert.equal((await post("/api/orders",{...order,key:newKey})).status,409);
 assert.equal((await(await post("/api/orders",order)).json()).ref,existing.ref);
 assert.equal((await(await call("/api/orders/status?key="+key)).json()).status,"pending");
 assert.equal((await post("/api/staff/payment",{ref:existing.ref,method:"card",expected_total:existing.total,expected_items:JSON.stringify(existing.items)},admin)).status,200);
 assert.equal((await post("/api/staff/order-state",{open:true,revision:gate.revision},admin)).status,409);
 const newer=await(await call("/api/staff/order-state",{headers:admin})).json();
 assert.equal((await post("/api/staff/order-state",{open:true,revision:newer.revision},admin)).status,200);
 assert.deepEqual(await get(),{open:true});
 assert.equal((await post("/api/orders",{...order,key:newKey})).status,201);
});

test("closing checklist: role authentication, Riga closing windows, untouched oil anchor, recurrence and stale transitions",async()=>{
 const originalNow=Date.now;
 try{
  let now=Date.parse('2026-12-28T20:29:00Z');Date.now=()=>now;// Monday, Riga 22:29.
  const loginAt=async()=>{const r=await call('/staff/login',{method:'POST',headers:{origin:site},body:new URLSearchParams({password:env.STAFF_PASSWORD})});assert.equal(r.status,303);return {cookie:r.headers.get('set-cookie').split(';')[0],origin:site,'content-type':'application/json'}};
  let staff=await loginAt();const read=async()=>{const r=await call('/api/staff/closing',{headers:staff});assert.equal(r.status,200);return r.json()};
  const write=(path,data,heads=staff)=>call('/api/staff/closing/'+path,{method:'POST',headers:heads,body:JSON.stringify(data)});
  assert.equal((await call('/api/staff/closing')).status,403);
  let s=await read();assert.equal(s.today,'2026-12-28');assert.equal(s.window_day,null);assert.equal(s.config.close_time,null);
  const garbage=s.tasks.find(t=>t.task_id==='garbage'),oil=s.tasks.find(t=>t.task_id==='oil'),cleaning=s.tasks.find(t=>t.task_id==='cleaning');
  assert.equal(garbage.next_due,'2026-12-28');assert.equal(cleaning.next_due,'2027-01-03');assert.equal(oil.next_due,null);
  assert.equal((await write('config',{close_time:'23:00',lead_minutes:30,expected_revision:0},{...staff,origin:'https://evil.test'})).status,403);
  assert.equal((await write('config',{close_time:'25:00',lead_minutes:30,expected_revision:0})).status,400);
  assert.equal((await write('config',{close_time:'23:00',lead_minutes:30,expected_revision:0})).status,200);
  assert.equal((await write('config',{close_time:'22:00',lead_minutes:30,expected_revision:0})).status,409);
  assert.equal((await read()).window_day,null);
  now=Date.parse('2026-12-28T20:30:00Z');
  s=await read();assert.equal(s.window_day,'2026-12-28');assert.ok(s.tasks.find(t=>t.task_id==='garbage').due);
  assert.equal((await write('oil-date',{first_due:'2026-02-31',expected_revision:0})).status,400);
  assert.equal((await write('oil-date',{first_due:'2026-12-28',expected_revision:0})).status,200);
  assert.equal((await write('oil-date',{first_due:'2026-12-30',expected_revision:1})).status,409);
  let note=await write('action',{task_id:'garbage',action:'not_done',expected_revision:0});assert.equal(note.status,200);
  s=await note.json();assert.equal(s.tasks.find(t=>t.task_id==='garbage').next_due,'2026-12-28');
  assert.equal((await write('action',{task_id:'garbage',action:'done',expected_revision:0})).status,409);
  assert.equal((await write('action',{task_id:'cleaning',action:'done',expected_revision:0})).status,409);
  const done=await write('action',{task_id:'oil',action:'done',expected_revision:1});assert.equal(done.status,200);assert.equal((await done.json()).tasks.find(t=>t.task_id==='oil').next_due,'2027-01-01');
  assert.ok(db.prepare("SELECT COUNT(*) AS n FROM closing_task_events WHERE task_id='oil'").get().n===2);
  now=Date.parse('2026-12-29T20:31:00Z');staff=await loginAt();s=await read();
  assert.ok(s.tasks.find(t=>t.task_id==='garbage').overdue);assert.equal(s.window_day,'2026-12-29');
  const g=await write('action',{task_id:'garbage',action:'done',expected_revision:1});assert.equal(g.status,200);assert.equal((await g.json()).tasks.find(t=>t.task_id==='garbage').next_due,'2027-01-04');
  now=Date.parse('2027-01-03T20:31:00Z');staff=await loginAt();s=await read();assert.equal(s.tasks.find(t=>t.task_id==='cleaning').due,true);assert.equal(s.tasks.find(t=>t.task_id==='oil').overdue,true);
  const c=await write('action',{task_id:'cleaning',action:'done',expected_revision:0});assert.equal(c.status,200);assert.equal((await c.json()).tasks.find(t=>t.task_id==='cleaning').next_due,'2027-01-10');
  now=Date.parse('2027-01-03T21:40:00Z');s=await read();assert.equal((await write('config',{close_time:'00:00',lead_minutes:30,expected_revision:1})).status,200);s=await read();assert.equal(s.window_day,'2027-01-04');
  const html=await(await call('/staff',{headers:staff})).text(),js=await(await call('/staff.js',{headers:staff})).text();
  assert.match(html,/id="closingDialog"/);assert.match(js,/dialog.showModal\(\)/);assert.match(js,/kh-closing-ack-/);assert.match(js,/setInterval\(refreshClosing,30000\)/);
 }finally{Date.now=originalNow}
});
test("all photographed menu categories have Latvian and Russian translations",async()=>{
 const code=await(await call("/catalog.js")).text(),dictCode=await(await call("/i18n.js")).text();
 const {default:items}=await import("data:text/javascript;base64,"+Buffer.from(code+"\nexport default allowedMenu").toString("base64"));
 const {default:dict}=await import("data:text/javascript;base64,"+Buffer.from(dictCode+"\nexport default translations").toString("base64"));
 for(const c of new Set(items.map(x=>x.category)))assert.ok(dict[c]?.every(x=>x.trim().length),c);
});

test("cashier and manager share the same station with pickup alerts and management controls",async()=>{
 const html=await(await call("/staff?view=cashier",{headers:admin})).text(),js=await(await call("/staff.js",{headers:admin})).text();
 assert.match(html,/id="cashierLink">Cashier \/ Manager/);assert.doesNotMatch(html,/id="managerLink"/);
 assert.match(html,/\.cashier-mode \.manager-only\{display:block\}/);
 assert.match(js,/kitchen=view==="kitchen",managing=!kitchen/);assert.match(js,/kitchen\?"kitchen-mode":"cashier-mode"/);
 assert.doesNotMatch(js,/if\(managing\)return;/);assert.match(js,/if\(kitchen\).*warning/s);assert.match(js,/if\(managing&&o.status==="pending"\)add\("Edit order"/);
 assert.match(js,/Open orders/);assert.match(js,/Close orders/);assert.match(js,/closingConfig/);assert.match(js,/\/api\/staff\/inventory/);
 const legacy=await(await call("/staff?view=manager",{headers:admin})).text();assert.equal(legacy,html);
 const kitchen=await(await call("/staff?view=kitchen",{headers:admin})).text();assert.equal(kitchen,html);
});
test("recipe inventory: paid-only atomic deduction, version snapshots, competing payments and safe exception reconciliation",async()=>{
 const post=(path,p,heads=admin)=>call(path,{method:"POST",headers:heads,body:JSON.stringify(p)});
 const get=async path=>{const r=await call(path,{headers:admin});assert.equal(r.status,200);return r.json()};
 const stock=async()=>db.prepare("SELECT quantity FROM stock_inventory WHERE name='Recipe test chicken'").get().quantity;
 assert.equal((await call('/api/staff/recipes')).status,403);
 assert.equal((await post('/api/staff/inventory',{name:"Recipe test chicken",unit:"kg",quantity:2})).status,200);
 const rec={item_id:0,size:"M",expected_revision:0,components:[{name:"Recipe test chicken",unit:"kg",milli:250}]};
 assert.equal((await post('/api/staff/recipes',rec,{...admin,origin:"https://evil.test"})).status,403);
 assert.equal((await post('/api/staff/recipes',{...rec,components:[{...rec.components[0],unit:"g"}]})).status,409);
 assert.equal((await post('/api/staff/recipes',rec)).status,200);
 assert.equal((await post('/api/staff/recipes',rec)).status,409);
 assert.equal((await post('/api/staff/inventory',{name:"Recipe test chicken",unit:"g",quantity:2})).status,409);
 const item={id:0,name:"Chicken kebab",size:"M",qty:2,price:690};
 const create=(i,items=[item])=>{let ref="KH-"+i.toString(16).padStart(10,"0").toUpperCase();db.prepare("INSERT INTO table_orders(ref,order_key,table_no,holder,items,notes,total,language,status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)").run(ref,i.toString(16).padStart(64,"0"),1,"f".repeat(64),JSON.stringify(items),"",1380,"en","pending",Date.now());return ref};
 const a=create(99001),b=create(99002),c=create(99003);
 assert.equal(await stock(),2);
 const preview=await get('/api/staff/recipe-preview?ref='+a);assert.equal(preview.movements[0].required_milli,500);assert.equal(preview.movements[0].reason,null);
 const paid=(ref)=>post('/api/staff/payment',{ref,method:"cash"});
 const dup=await Promise.all([paid(a),paid(a)]);assert.ok(dup.every(r=>r.status===200));assert.equal(await stock(),1.5);
 assert.equal((await post('/api/staff/inventory',{name:'Recipe test chicken',quantity:2,unit:'kg',expected_quantity:2,expected_unit:'kg',expected_updated_at:0})).status,409);
 const snap=JSON.parse(db.prepare("SELECT snapshot FROM recipe_order_runs WHERE order_ref=?").get(a).snapshot);assert.equal(snap[0].revision,1);
 assert.equal((await post('/api/staff/recipes',{...rec,expected_revision:1,components:[{...rec.components[0],milli:1000}]})).status,200);
 const competing=await Promise.all([paid(b),paid(c)]);assert.ok(competing.every(r=>r.status===200));assert.equal(await stock(),1.5); // both need 2kg; preserve both payments, no overdraft
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM recipe_stock_movements WHERE order_ref IN (?,?) AND applied=0 AND reason='insufficient'").get(b,c).n,2);
 assert.equal((await post('/api/staff/recipes',{...rec,expected_revision:2,components:[{...rec.components[0],milli:500}]})).status,200);
 const d=create(99004),e=create(99005);
 const againstSameStock=await Promise.all([paid(d),paid(e)]);assert.ok(againstSameStock.every(r=>r.status===200));
 assert.equal(await stock(),.5);assert.equal(db.prepare("SELECT SUM(applied) AS n FROM recipe_stock_movements WHERE order_ref IN (?,?)").get(d,e).n,1);
 const failed=db.prepare("SELECT order_ref FROM recipe_stock_movements WHERE order_ref IN (?,?) AND applied=0").get(d,e).order_ref;
 const exceptions=await get('/api/staff/recipe-exceptions');assert.ok(exceptions.exceptions.some(x=>x.ref===failed));
 assert.equal((await post('/api/staff/recipe-reconcile',{ref:failed,reason:"Physically counted and corrected at counter"})).status,200);
 assert.equal((await post('/api/staff/recipe-reconcile',{ref:failed,reason:"duplicate"})).status,409);assert.equal(await stock(),.5);
 assert.equal(JSON.parse(db.prepare("SELECT snapshot FROM recipe_order_runs WHERE order_ref=?").get(a).snapshot)[0].revision,1);
 const current=await get('/api/staff/recipes');assert.equal(current.recipes.find(x=>x.item_id===0&&x.size==="M").revision,3);
 assert.equal((await post('/api/staff/recipes',{...rec,expected_revision:3,components:[]})).status,200);
 const f=create(99006);assert.equal((await paid(f)).status,200);assert.equal(await stock(),.5);
 assert.equal((await get('/api/staff/recipe-preview?ref='+f)).missing.length,1);
 const html=await(await call('/staff',{headers:admin})).text();assert.match(html,/Recipe-based inventory/);
 const js=await(await call('/staff.js',{headers:admin})).text();assert.match(js,/checkInventoryBeforePayment/);
});
test("sauces are canonical and editable without price changes; salads and location features hidden",async()=>{
 const guest={origin:site,"content-type":"application/json","CF-Connecting-IP":"192.0.2.160"};
 const post=(path,p,heads=guest)=>rawCall(path,{method:'POST',headers:heads,body:JSON.stringify(p)});
 const catalogCode=await(await call('/catalog.js')).text();const {default:items}=await import('data:text/javascript;base64,'+Buffer.from(catalogCode+'\nexport default allowedMenu').toString('base64'));
 assert.ok(!items.some(x=>x.category==='Salads'));assert.equal(items.find(x=>x.id===2).name,'Mix kebab');assert.ok(items.find(x=>x.id===11).ingredients.en.includes('fries'));assert.ok(items.find(x=>x.id===15).ingredients.en==='Meat, fries, sauce');
 const holder="9d".repeat(32),key="9e".repeat(32),p={table:28,holder,key,items:[{id:0,size:'S',qty:1,sauce:'garlic'},{id:0,size:'S',qty:1,sauce:'bbq'}]};
 db.prepare("DELETE FROM table_claims WHERE table_no=28").run();assert.equal((await post('/api/tables/claim',p)).status,200);
 assert.equal((await post('/api/orders',{...p,items:[{...p.items[0],sauce:'bad'}]})).status,400);
 const r=await post('/api/orders',p);assert.equal(r.status,201);const o=await r.json();assert.equal(o.total,1000);assert.equal(o.items[0].sauceName,'Garlic');
 const edited=await post('/api/staff/modify',{ref:o.ref,expected_total:o.total,expected_items:JSON.stringify(o.items),notes:'',reason:'Change sauce',items:[{id:0,size:'S',qty:1,sauce:'curry'},{id:0,size:'S',qty:1,sauce:'bbq'}]},admin);assert.equal(edited.status,200);const j=await edited.json();assert.equal(j.total,o.total);assert.equal(j.items[0].sauceName,'Curry');assert.equal(j.items[1].sauceName,'BBQ');
 assert.equal((await(await call('/api/orders/status?key='+key)).json()).items[0].sauce,'curry');
 const html=await(await call('/')).text();assert.ok(html.includes('tel:+37126650059'));assert.ok(!html.includes('id="nearToggle"'));assert.ok(!html.includes('10-stamp sample target'));assert.ok(!html.includes("url('/hero.jpg')"));
});
