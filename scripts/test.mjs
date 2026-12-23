import test from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {readFile} from 'node:fs/promises';import worker from '../dist/server/index.js';
const db=new DatabaseSync(':memory:');db.exec(await readFile('drizzle/0000_availability.sql','utf8'));
db.exec(await readFile('drizzle/0001_loyalty.sql','utf8'));
db.exec(await readFile('drizzle/0002_orders.sql','utf8'));
db.exec(await readFile('drizzle/0003_staff_login.sql','utf8'));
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
 let r=await post("/api/orders",req);assert.equal(r.status,201);const o=await r.json();assert.equal(o.total,1600);assert.equal(o.status,"pending");assert.equal(o.items[0].name,"Chicken kebab");assert.equal(o.language,"ru");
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
