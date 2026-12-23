const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export default {async fetch(request,env){
 const url=new URL(request.url),path=url.pathname;
 const auth=await authRoutes(request,env,path);if(auth)return auth;
 if(path==="/"&&request.method==="GET")return new Response(HTML,{headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store"}});
 if(path==="/app.js"&&request.method==="GET")return new Response(CLIENT,{headers:{"content-type":"text/javascript; charset=utf-8","cache-control":"no-store"}});
 if(path==="/i18n.js"&&request.method==="GET")return new Response(I18N,{headers:{"content-type":"text/javascript; charset=utf-8","cache-control":"no-store"}});
 if(path==="/hero.jpg"&&request.method==="GET")return new Response(Uint8Array.from(atob(HERO),c=>c.charCodeAt(0)),{headers:{"content-type":"image/jpeg","cache-control":"public,max-age=86400"}});
 if(path==="/api/loyalty"||path==="/api/loyalty/stamp"){
  try{
   const valid=code=>typeof code==="string"&&/^KH-[A-F0-9]{16}$/.test(code);
   if(path==="/api/loyalty"&&request.method==="GET"){let code=url.searchParams.get("code");if(!valid(code))return json({error:"Invalid card"},400);const row=await env.DB.prepare("SELECT c.code,COUNT(s.receipt_ref) AS stamps FROM loyalty_cards c LEFT JOIN loyalty_stamps s ON s.card_code=c.code WHERE c.code=? GROUP BY c.code").bind(code).first();return row?json(row):json({error:"Card not found"},404)}
   if(request.method!=="POST")return json({error:"Method not allowed"},405);
   if(request.headers.get("origin")!==url.origin)return json({error:"Invalid origin"},403);
   // Card identifiers are random; no name, phone, location or email is stored.
   if(path==="/api/loyalty"){const code="KH-"+crypto.randomUUID().replace(/-/g,"").slice(0,16).toUpperCase();await env.DB.prepare("INSERT INTO loyalty_cards(code) VALUES(?)").bind(code).run();return json({code,stamps:0},201)}
   if(!(await manager(request,env)))return json({error:"Manager login required"},403);
   const p=await request.json(),code=p.code,ref=typeof p.ref==="string"?p.ref.trim().toUpperCase():"";
   if(!valid(code)||!ref||ref.length>80)return json({error:"Invalid input"},400);
   const card=await env.DB.prepare("SELECT code FROM loyalty_cards WHERE code=?").bind(code).first();if(!card)return json({error:"Card not found"},404);
   const saved=await env.DB.prepare("INSERT OR IGNORE INTO loyalty_stamps(receipt_ref,card_code) VALUES(?,?)").bind(ref,code).run();
   if(!saved.meta?.changes)return json({error:"Receipt already used"},409);
   return json({ok:true});
  }catch(e){console.error("Loyalty store failure",e?.message);return json({error:"Loyalty unavailable"},503)}
 }
 if(path==="/catalog.js"&&request.method==="GET")return new Response(CATALOG,{headers:{"content-type":"text/javascript; charset=utf-8","cache-control":"no-store"}});
 if(path==="/staff"||path==="/staff.js"){
  if(request.method!=="GET")return new Response("Method not allowed",{status:405});
  if(!(await manager(request,env)))return path==="/staff"?page():new Response("Staff access denied.",{status:403,headers:{"cache-control":"no-store"}});
  return new Response(path==="/staff"?STAFF:STAFFJS,{headers:{"content-type":path==="/staff"?"text/html; charset=utf-8":"text/javascript; charset=utf-8","cache-control":"no-store"}});
 }
 const validKey=k=>typeof k==="string"&&/^[a-f0-9]{64}$/.test(k);
 const validTable=n=>Number.isInteger(n)&&n>=1&&n<=30;
 const publicOrder=o=>({ref:o.ref,table:o.table_no,items:JSON.parse(o.items),notes:o.notes,total:o.total,language:o.language,loyalty:o.loyalty,status:o.status,payment_method:o.payment_method,created_at:o.created_at,accepted_at:o.accepted_at});
 if(path==="/api/tables"||path==="/api/tables/claim"||path==="/api/orders"||path==="/api/orders/status"||path.startsWith("/api/staff/")){
  try{
   if(path.startsWith("/api/staff/")&&!(await manager(request,env)))return json({error:"Staff access required"},403);
   if(request.method==="POST"&&request.headers.get("origin")!==url.origin)return json({error:"Invalid origin"},403);
   const now=Date.now();
   if(path==="/api/tables"&&request.method==="GET"){
    const rows=await env.DB.prepare("SELECT table_no,expires_at FROM table_claims WHERE expires_at>? ORDER BY table_no").bind(now).all();return json({tables:rows.results||[]});
   }
   if(path==="/api/tables/claim"&&request.method==="POST"){
    const p=await request.json();if(!validTable(p.table)||!validKey(p.holder))return json({error:"Invalid table"},400);
    // Atomic compare-and-swap: only an expired or unclaimed table may get a new holder.
    await env.DB.prepare("INSERT INTO table_claims(table_no,holder,expires_at) VALUES(?,?,?) ON CONFLICT(table_no) DO UPDATE SET holder=excluded.holder,expires_at=excluded.expires_at WHERE table_claims.expires_at<=?").bind(p.table,p.holder,now+1200000,now).run();
    const row=await env.DB.prepare("SELECT holder,expires_at FROM table_claims WHERE table_no=?").bind(p.table).first();
    if(row.holder!==p.holder||row.expires_at<=now)return json({error:"Table occupied",expires:row.expires_at},409);
    return json({table:p.table,expires:row.expires_at});
   }
   if(path==="/api/orders/status"&&request.method==="GET"){
    const k=url.searchParams.get("key");if(!validKey(k))return json({error:"Invalid reference"},400);const row=await env.DB.prepare("SELECT * FROM table_orders WHERE order_key=?").bind(k).first();return row?json(publicOrder(row)):json({error:"Order not found"},404);
   }
   if(path==="/api/orders"&&request.method==="POST"){
    const p=await request.json();if(!validKey(p.key)||!validKey(p.holder)||!validTable(p.table)||!Array.isArray(p.items)||p.items.length<1||p.items.length>30)return json({error:"Invalid order"},400);
    const previous=await env.DB.prepare("SELECT * FROM table_orders WHERE order_key=?").bind(p.key).first();
    if(previous)return previous.holder===p.holder?json(publicOrder(previous)):json({error:"Invalid order key"},403);
    const hold=await env.DB.prepare("SELECT holder,expires_at FROM table_claims WHERE table_no=?").bind(p.table).first();if(!hold||hold.holder!==p.holder||hold.expires_at<=now)return json({error:"Table reservation expired"},409);
    const avail=(await env.DB.prepare("SELECT item_id FROM item_availability WHERE available=0").all()).results||[];const sold=new Set(avail.map(x=>x.item_id));let total=0,items=[],seen=new Set();
    for(const i of p.items){const m=MENU.find(x=>x.id===i.id),size=m?.sizes.find(s=>s.label===i.size),key=i.id+":"+i.size;if(!m||!size||!Number.isInteger(i.qty)||i.qty<1||i.qty>25||seen.has(key))return json({error:"Invalid item"},400);if(sold.has(i.id))return json({error:"Item unavailable"},409);seen.add(key);total+=size.price*i.qty;items.push({id:m.id,name:m.name,lv:m.lv,size:size.label,qty:i.qty,price:size.price})}
    if(total>50000)return json({error:"Order too large"},400);const notes=typeof p.notes==="string"?p.notes.trim().slice(0,400):"";const language=["lv","ru","en"].includes(p.language)?p.language:"lv";const loyalty=typeof p.loyalty==="string"&&/^KH-[A-F0-9]{16}$/.test(p.loyalty)?p.loyalty:null;
    const validLoyalty=loyalty&&(await env.DB.prepare("SELECT code FROM loyalty_cards WHERE code=?").bind(loyalty).first())?loyalty:null;
    const ref="KH-"+crypto.randomUUID().replace(/-/g,"").slice(0,10).toUpperCase();
    // Independently recheck hold and sold-out rows in the INSERT statement; duplicate request keys are idempotent.
    const ins=await env.DB.prepare("INSERT OR IGNORE INTO table_orders(ref,order_key,table_no,holder,items,notes,total,language,loyalty,status,created_at) SELECT ?,?,?,?,?,?,?,?,?, 'pending',? WHERE EXISTS (SELECT 1 FROM table_claims WHERE table_no=? AND holder=? AND expires_at>?) AND NOT EXISTS (SELECT 1 FROM item_availability WHERE available=0 AND item_id IN (SELECT value FROM json_each(?)))").bind(ref,p.key,p.table,p.holder,JSON.stringify(items),notes,total,language,validLoyalty,now,p.table,p.holder,Date.now(),JSON.stringify(items.map(i=>i.id))).run();
    const saved=await env.DB.prepare("SELECT * FROM table_orders WHERE order_key=?").bind(p.key).first();if(!saved)return json({error:"Table or items changed"},409);if(saved.holder!==p.holder)return json({error:"Invalid order key"},403);return json(publicOrder(saved),ins.meta?.changes?201:200);
   }
   if(path==="/api/staff/orders"&&request.method==="GET"){
    const rows=await env.DB.prepare("SELECT * FROM table_orders WHERE status='pending' OR created_at>? ORDER BY created_at DESC LIMIT 100").bind(now-86400000).all();return json({orders:(rows.results||[]).map(publicOrder)});
   }
   if(path==="/api/staff/payment"&&request.method==="POST"){
    const p=await request.json();if(typeof p.ref!=="string"||!/^KH-[A-F0-9]{10}$/.test(p.ref)||!["cash","card"].includes(p.method))return json({error:"Invalid payment confirmation"},400);
    await env.DB.prepare("UPDATE table_orders SET status='accepted',payment_method=?,accepted_at=? WHERE ref=? AND status='pending'").bind(p.method,now,p.ref).run();
    const row=await env.DB.prepare("SELECT * FROM table_orders WHERE ref=?").bind(p.ref).first();if(!row)return json({error:"Order not found"},404);if(row.payment_method!==p.method)return json({error:"Payment already confirmed using another method"},409);return json(publicOrder(row));
   }
   return json({error:"Method not allowed"},405);
  }catch(e){console.error("Order workflow failure",e?.message);return json({error:"Order service unavailable. Try again."},503)}
 }
 if(path==="/api/availability"){
  try{
   if(request.method==="GET"){const rows=await env.DB.prepare("SELECT item_id, available FROM item_availability").all();return json({disabled:(rows.results||[]).filter(r=>r.available===0).map(r=>r.item_id),manager:(await manager(request,env))})}
   if(request.method==="POST"){if(!(await manager(request,env)))return json({error:"Manager login required"},403);if(request.headers.get("origin")!==url.origin)return json({error:"Invalid origin"},403);
   const payload=await request.json();if(!Number.isInteger(payload.id)||payload.id<0||payload.id>1000||typeof payload.available!=="boolean")return json({error:"Invalid item"},400);
   await env.DB.prepare("INSERT INTO item_availability(item_id,available) VALUES (?,?) ON CONFLICT(item_id) DO UPDATE SET available=excluded.available,updated_at=CURRENT_TIMESTAMP").bind(payload.id,payload.available?1:0).run();
   return json({ok:true,id:payload.id,available:payload.available})}
   return json({error:"Method not allowed"},405);
  }catch(e){console.error("Availability storage failure",e?.message);return json({error:"Availability unavailable. Try again."},503)}
 }
 return new Response("Not found",{status:404});
}};
