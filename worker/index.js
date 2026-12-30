const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
export default {async fetch(request,env,ctx){
 const url=new URL(request.url),path=url.pathname;
 const auth=await authRoutes(request,env,path);if(auth)return auth;
 if(path==="/owner"||path==="/owner.js"){
  if(request.method!=="GET")return new Response("Method not allowed",{status:405});
  if(!(await owner(request,env)))return path==="/owner"?page("",401,"","owner"):new Response("Owner access denied.",{status:403,headers:{"cache-control":"no-store"}});
  return new Response(path==="/owner"?OWNER:OWNERJS,{headers:{"content-type":path==="/owner"?"text/html; charset=utf-8":"text/javascript; charset=utf-8","cache-control":"no-store"}});
 }
 if(path.startsWith("/menu-images/")&&request.method==="GET"&&/^\/menu-images\/[a-zA-Z0-9_-]+\.webp$/.test(path)){
  const name=path.slice("/menu-images/".length),data=MENU_IMAGES[name]||MENU_IMAGES[path];
  if(data?.type==="image/webp"&&typeof data.data==="string")return new Response(Uint8Array.from(atob(data.data),c=>c.charCodeAt(0)),{headers:{"content-type":"image/webp","cache-control":"public,max-age=86400"}});
 }
 if(request.method==="POST"&&["/api/tables/claim","/api/orders","/api/loyalty"].includes(path)){
  if(request.headers.get("origin")!==url.origin)return json({error:"Invalid origin"},403);
  if(!await publicRequestAllowed(request,env,path))return json({error:"Too many requests. Try again shortly."},429);
 }
 const gate=await orderGateRoutes(request,env,url);if(gate)return gate;
 const closing=await closingRoutes(request,env,url);if(closing)return closing;
 const recipes=await recipeRoutes(request,env,url);if(recipes)return recipes;
 const manage=await managementRoutes(request,env,url);if(manage)return manage;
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
   const p=await readJSON(request),code=p.code,ref=typeof p.ref==="string"?p.ref.trim().toUpperCase():"";
   if(!valid(code)||!ref||ref.length>80)return json({error:"Invalid input"},400);
   const card=await env.DB.prepare("SELECT code FROM loyalty_cards WHERE code=?").bind(code).first();if(!card)return json({error:"Card not found"},404);
   const saved=await env.DB.prepare("INSERT OR IGNORE INTO loyalty_stamps(receipt_ref,card_code) VALUES(?,?)").bind(ref,code).run();
   if(!saved.meta?.changes)return json({error:"Receipt already used"},409);
   return json({ok:true});
  }catch(e){if(e instanceof SyntaxError||e?.message==="Invalid body")return json({error:"Invalid request body"},400);console.error("Loyalty store failure");return json({error:"Loyalty unavailable"},503)}
 }
 if(path==="/api/whatsapp"&&request.method==="GET")return json({enabled:waConfigured(env)});
 if(path==="/catalog.js"&&request.method==="GET")return new Response(CATALOG,{headers:{"content-type":"text/javascript; charset=utf-8","cache-control":"no-store"}});
 if(path==="/staff"||path==="/staff.js"){
  if(request.method!=="GET")return new Response("Method not allowed",{status:405});
  if(!(await manager(request,env)))return path==="/staff"?page("",401,url.searchParams.get("view")):new Response("Staff access denied.",{status:403,headers:{"cache-control":"no-store"}});
  return new Response(path==="/staff"?STAFF:STAFFJS,{headers:{"content-type":path==="/staff"?"text/html; charset=utf-8":"text/javascript; charset=utf-8","cache-control":"no-store"}});
 }
 const validKey=k=>typeof k==="string"&&/^[a-f0-9]{64}$/.test(k);
 const validTable=n=>Number.isInteger(n)&&n>=1&&n<=30;
 const publicOrder=o=>({ref:o.ref,table:o.table_no,items:JSON.parse(o.items),notes:o.notes,total:o.total,language:o.language,loyalty:o.loyalty,status:o.status==="pending"?"pending":o.kitchen_state==="waiting"?"accepted":o.kitchen_state,payment_method:o.payment_method,created_at:o.created_at,accepted_at:o.accepted_at,ready_at:o.ready_at,completed_at:o.completed_at,whatsapp_status:o.whatsapp_status});
 const staffOrder=o=>publicOrder(o);
 const validRef=ref=>typeof ref==="string"&&/^KH-[A-F0-9]{10}$/.test(ref);
 const scheduleWA=ref=>{const task=sendPaidWhatsApp(env,ref).catch(()=>console.error("WhatsApp dispatch failure"));if(ctx?.waitUntil)ctx.waitUntil(task);return task};
 if(path==="/api/tables"||path==="/api/tables/claim"||path==="/api/orders"||path==="/api/orders/status"||path.startsWith("/api/staff/")){
  try{
   if(path.startsWith("/api/staff/")&&!(await manager(request,env)))return json({error:"Staff access required"},403);
   if(request.method==="POST"&&request.headers.get("origin")!==url.origin)return json({error:"Invalid origin"},403);
   const now=Date.now();
   if(path==="/api/tables"&&request.method==="GET"){
    const h=request.headers.get("X-Table-Holder");const rows=await env.DB.prepare("SELECT table_no,expires_at,CASE WHEN holder=? THEN 1 ELSE 0 END AS mine FROM table_claims WHERE expires_at>? ORDER BY table_no").bind(validKey(h)?h:"",now).all();return json({tables:rows.results||[]});
   }
   if(path==="/api/tables/claim"&&request.method==="POST"){
    const p=await readJSON(request);if(!validTable(p.table)||!validKey(p.holder))return json({error:"Invalid table"},400);if(!await ordersOpen(env))return json({error:"Ordering is closed"},409);
    // Atomic compare-and-swap: only an expired or unclaimed table may get a new holder.
    await env.DB.prepare("INSERT INTO table_claims(table_no,holder,expires_at) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM order_gate WHERE id=1 AND is_open=1) ON CONFLICT(table_no) DO UPDATE SET holder=excluded.holder,expires_at=excluded.expires_at WHERE table_claims.expires_at<=?").bind(p.table,p.holder,now+1200000,now).run();
    const row=await env.DB.prepare("SELECT holder,expires_at FROM table_claims WHERE table_no=?").bind(p.table).first();
    if(!await ordersOpen(env))return json({error:"Ordering is closed"},409);if(!row||row.holder!==p.holder||row.expires_at<=now)return json({error:"Table occupied",expires:row?.expires_at},409);
    return json({table:p.table,expires:row.expires_at});
   }
   if(path==="/api/orders/status"&&request.method==="GET"){
    const k=url.searchParams.get("key");if(!validKey(k))return json({error:"Invalid reference"},400);const row=await env.DB.prepare("SELECT * FROM table_orders WHERE order_key=?").bind(k).first();return row?json(publicOrder(row)):json({error:"Order not found"},404);
   }
   if(path==="/api/orders"&&request.method==="POST"){
    const p=await readJSON(request);if(!validKey(p.key)||!validKey(p.holder)||!validTable(p.table)||!Array.isArray(p.items)||p.items.length<1||p.items.length>30)return json({error:"Invalid order"},400);
    const previous=await env.DB.prepare("SELECT * FROM table_orders WHERE order_key=?").bind(p.key).first();
    if(previous)return previous.holder===p.holder?json(publicOrder(previous)):json({error:"Invalid order key"},403);
    if(!await ordersOpen(env))return json({error:"Ordering is closed"},409);
    const hold=await env.DB.prepare("SELECT holder,expires_at FROM table_claims WHERE table_no=?").bind(p.table).first();if(!hold||hold.holder!==p.holder||hold.expires_at<=now)return json({error:"Table reservation expired"},409);
    const avail=(await env.DB.prepare("SELECT item_id FROM item_availability WHERE available=0").all()).results||[];const sold=new Set(avail.map(x=>x.item_id));let total=0,items=[],seen=new Set();
    for(const i of p.items){if(!i||typeof i!=="object")return json({error:"Invalid item"},400);const m=MENU.find(x=>x.id===i.id),size=m?.sizes.find(s=>s.label===i.size),sauce=i.sauce==null||i.sauce===""?null:SAUCE_OPTIONS.find(x=>x.id===i.sauce),key=i.id+":"+i.size+":"+(sauce?.id||"");if(!m||m.counterOnly||!size||!Number.isInteger(i.qty)||i.qty<1||i.qty>25||seen.has(key)||((i.sauce!=null&&i.sauce!=="")&&(!m.sauceChoice||!sauce)))return json({error:"Invalid item or sauce"},400);if(sold.has(i.id)||m.priceConfirmed===false)return json({error:"Item unavailable or price not confirmed"},409);seen.add(key);total+=size.price*i.qty;items.push({id:m.id,name:m.name,lv:m.lv,ru:m.ru,size:size.label,qty:i.qty,price:size.price,...(sauce?{sauce:sauce.id,sauceName:sauce.name,sauceLv:sauce.lv,sauceRu:sauce.ru}:{})})}
    if(total>50000)return json({error:"Order too large"},400);
    let phone=null;if(p.wa_consent===true){if(!waConfigured(env))return json({error:"WhatsApp confirmation unavailable"},409);if(typeof p.phone!=="string"||!/^\+[1-9]\d{7,14}$/.test(p.phone))return json({error:"Invalid WhatsApp number"},400);phone=p.phone;}
const notes=typeof p.notes==="string"?p.notes.trim().slice(0,400):"";const language=["lv","ru","en"].includes(p.language)?p.language:"lv";const loyalty=typeof p.loyalty==="string"&&/^KH-[A-F0-9]{16}$/.test(p.loyalty)?p.loyalty:null;
    const validLoyalty=loyalty&&(await env.DB.prepare("SELECT code FROM loyalty_cards WHERE code=?").bind(loyalty).first())?loyalty:null;
    const ref="KH-"+crypto.randomUUID().replace(/-/g,"").slice(0,10).toUpperCase();
    // Independently recheck hold and sold-out rows in the INSERT statement; duplicate request keys are idempotent.
    const ins=await env.DB.prepare("INSERT OR IGNORE INTO table_orders(ref,order_key,table_no,holder,items,notes,total,language,loyalty,status,created_at,customer_phone,whatsapp_status) SELECT ?,?,?,?,?,?,?,?,?, 'pending',?,?,? WHERE EXISTS (SELECT 1 FROM table_claims WHERE table_no=? AND holder=? AND expires_at>?) AND NOT EXISTS (SELECT 1 FROM item_availability WHERE available=0 AND item_id IN (SELECT value FROM json_each(?))) AND EXISTS(SELECT 1 FROM order_gate WHERE id=1 AND is_open=1)").bind(ref,p.key,p.table,p.holder,JSON.stringify(items),notes,total,language,validLoyalty,now,phone,phone?"waiting_payment":"none",p.table,p.holder,Date.now(),JSON.stringify(items.map(i=>i.id))).run();
    const saved=await env.DB.prepare("SELECT * FROM table_orders WHERE order_key=?").bind(p.key).first();if(!saved)return json({error:await ordersOpen(env)?"Table or items changed":"Ordering is closed"},409);if(saved.holder!==p.holder)return json({error:"Invalid order key"},403);return json(publicOrder(saved),ins.meta?.changes?201:200);
   }
   if(path==="/api/staff/orders"&&request.method==="GET"){
    const rows=await env.DB.prepare("SELECT * FROM table_orders WHERE kitchen_state!='done' AND (status='accepted' OR created_at>?) ORDER BY created_at DESC LIMIT 200").bind(now-86400000).all();return json({orders:(rows.results||[]).map(staffOrder),whatsapp_configured:waConfigured(env)});
   }
   if(path==="/api/staff/completed"&&request.method==="GET"){
    const before=url.searchParams.get("before"),ref=url.searchParams.get("ref");
    if((before!==null||ref!==null)&&(!before||!/^\d+$/.test(before)||!Number.isSafeInteger(Number(before))||!validRef(ref)))return json({error:"Invalid history cursor"},400);
    const query="SELECT * FROM table_orders WHERE kitchen_state='done' AND NOT EXISTS (SELECT 1 FROM order_archives WHERE order_archives.ref=table_orders.ref)";
    const rows=before!==null?await env.DB.prepare(query+" AND (completed_at<? OR (completed_at=? AND ref<?)) ORDER BY completed_at DESC, ref DESC LIMIT ?").bind(Number(before),Number(before),ref,51).all():await env.DB.prepare(query+" ORDER BY completed_at DESC, ref DESC LIMIT ?").bind(51).all();
    const result=rows.results||[],page=result.slice(0,50),last=page.at(-1);
    return json({orders:page.map(staffOrder),next:result.length>50?{before:last.completed_at,ref:last.ref}:null});
   }
   if(path==="/api/staff/payment"&&request.method==="POST"){
    const p=await readJSON(request);if(typeof p.ref!=="string"||!/^KH-[A-F0-9]{10}$/.test(p.ref)||!["cash","card"].includes(p.method))return json({error:"Invalid payment confirmation"},400);
    const original=await env.DB.prepare("SELECT * FROM table_orders WHERE ref=?").bind(p.ref).first();if(!original)return json({error:"Order not found"},404);
    if(original.status==="pending"){
     if(!Number.isSafeInteger(p.expected_total)||typeof p.expected_items!=="string")return json({error:"Refresh the staff dashboard before confirming payment"},409);
     if(original.total!==p.expected_total||original.items!==p.expected_items)return json({error:"Order amount or items changed. Review before taking payment."},409);
     await env.DB.prepare("UPDATE table_orders SET status='accepted',payment_method=?,accepted_at=?,whatsapp_status=CASE WHEN customer_phone IS NULL THEN 'none' ELSE 'queued' END WHERE ref=? AND status='pending' AND total=? AND items=?").bind(p.method,now,p.ref,p.expected_total,p.expected_items).run();
    }
    const row=await env.DB.prepare("SELECT * FROM table_orders WHERE ref=?").bind(p.ref).first();if(!row)return json({error:"Order not found"},404);if(row.status==="pending")return json({error:"Order changed; refresh before taking payment"},409);if(row.payment_method!==p.method)return json({error:"Payment already confirmed using another method"},409);if(row.whatsapp_status==="queued"){const task=scheduleWA(row.ref);if(!ctx?.waitUntil)await task;}return json({...staffOrder(await env.DB.prepare("SELECT * FROM table_orders WHERE ref=?").bind(p.ref).first()),inventory:await recipeOutcome(env,p.ref)});
   }
   if(path==="/api/staff/release"&&request.method==="POST"){
    const p=await readJSON(request);if(!validTable(p.table)||!Number.isSafeInteger(p.expires))return json({error:"Invalid table reservation"},400);
    const changed=await env.DB.prepare("DELETE FROM table_claims WHERE table_no=? AND expires_at=?").bind(p.table,p.expires).run();
    return changed.meta?.changes?json({ok:true}):json({error:"Table changed; refresh first"},409);
   }
   if(path==="/api/staff/workflow"&&request.method==="POST"){
    const p=await readJSON(request);if(!validRef(p.ref)||!["preparing","ready","done"].includes(p.state))return json({error:"Invalid order state"},400);
    const prev={preparing:"waiting",ready:"preparing",done:"ready"}[p.state],col={preparing:"kitchen_accepted_at",ready:"ready_at",done:"completed_at"}[p.state];
    const changed=await env.DB.prepare("UPDATE table_orders SET kitchen_state=?, "+col+"=?, customer_phone=CASE WHEN ?='done' THEN NULL ELSE customer_phone END WHERE ref=? AND status='accepted' AND kitchen_state=?").bind(p.state,now,p.state,p.ref,prev).run();
    const row=await env.DB.prepare("SELECT * FROM table_orders WHERE ref=?").bind(p.ref).first();if(!row)return json({error:"Order not found"},404);
    return changed.meta?.changes||row.kitchen_state===p.state?json(staffOrder(row)):json({error:"Order changed; refresh first"},409);
   }
   if(path==="/api/staff/whatsapp-retry"&&request.method==="POST"){
    const p=await readJSON(request);if(!validRef(p.ref))return json({error:"Invalid order"},400);if(!waConfigured(env))return json({error:"WhatsApp not connected"},409);
    const changed=await env.DB.prepare("UPDATE table_orders SET whatsapp_status='queued' WHERE ref=? AND status='accepted' AND customer_phone IS NOT NULL AND whatsapp_status IN ('not_configured','rejected')").bind(p.ref).run();
    if(!changed.meta?.changes)return json({error:"Message was already submitted or outcome is uncertain"},409);
    const task=scheduleWA(p.ref);if(!ctx?.waitUntil)await task;return json({ok:true});
   }
   return json({error:"Method not allowed"},405);
  }catch(e){if(e instanceof SyntaxError||e?.message==="Invalid body")return json({error:"Invalid request body"},400);console.error("Order workflow failure");return json({error:"Order service unavailable. Try again."},503)}
 }
 if(path==="/api/availability"){
  try{
   if(request.method==="GET"){const rows=await env.DB.prepare("SELECT item_id, available FROM item_availability").all();return json({disabled:(rows.results||[]).filter(r=>r.available===0).map(r=>r.item_id),manager:(await manager(request,env))})}
   if(request.method==="POST"){if(!(await manager(request,env)))return json({error:"Manager login required"},403);if(request.headers.get("origin")!==url.origin)return json({error:"Invalid origin"},403);
   const payload=await readJSON(request);if(!Number.isInteger(payload.id)||payload.id<0||payload.id>1000||typeof payload.available!=="boolean")return json({error:"Invalid item"},400);
   await env.DB.prepare("INSERT INTO item_availability(item_id,available) VALUES (?,?) ON CONFLICT(item_id) DO UPDATE SET available=excluded.available,updated_at=CURRENT_TIMESTAMP").bind(payload.id,payload.available?1:0).run();
   return json({ok:true,id:payload.id,available:payload.available})}
   return json({error:"Method not allowed"},405);
  }catch(e){if(e instanceof SyntaxError||e?.message==="Invalid body")return json({error:"Invalid request body"},400);console.error("Availability storage failure");return json({error:"Availability unavailable. Try again."},503)}
 }
 return new Response("Not found",{status:404});
}};
