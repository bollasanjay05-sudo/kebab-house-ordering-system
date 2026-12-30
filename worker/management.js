const cleanText=(value,max=120)=>typeof value==="string"?value.trim().slice(0,max):"";
const validRefId=ref=>typeof ref==="string"&&/^KH-[A-F0-9]{10}$/.test(ref);
const bad=(message,status=400)=>json({error:message},status);
const validMonth=m=>typeof m==="string"&&/^20\d{2}-(0[1-9]|1[0-2])$/.test(m);
const rigaParts=(value,options)=>Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Riga",...options}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));
const rigaDate=value=>{let p=rigaParts(value,{year:"numeric",month:"2-digit",day:"2-digit"});return p.year+"-"+p.month+"-"+p.day};
const localStart=(day)=>{const [y,m,d]=day.split("-").map(Number),utc=Date.UTC(y,m-1,d);let t=utc;for(let i=0;i<3;i++){const p=rigaParts(t,{year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit",hourCycle:"h23"});t+=utc-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second)}return t};
const shiftMonth=(month,n)=>new Date(Date.UTC(+month.slice(0,4),+month.slice(5,7)-1+n,1)).toISOString().slice(0,7);
const monthlyRange=m=>[localStart(m+"-01"),localStart(shiftMonth(m,1)+"-01")];
const sumSQL="SELECT COALESCE(SUM(total),0) AS total,COALESCE(SUM(CASE WHEN payment_method='cash' THEN total ELSE 0 END),0) AS cash,COALESCE(SUM(CASE WHEN payment_method='card' THEN total ELSE 0 END),0) AS card,COUNT(*) AS count FROM table_orders WHERE status='accepted' AND payment_method IN ('cash','card') AND accepted_at>=? AND accepted_at<?";
const totals=(env,lo,hi)=>env.DB.prepare(sumSQL).bind(lo,hi).first();
const csvCell=v=>{let s=String(v??"");if(/^[=+\-@\t\r\n]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"'};
const csvRow=values=>values.map(csvCell).join(",");
const orderReportSQL="SELECT o.ref,o.table_no AS 'table',o.total,o.payment_method,o.accepted_at,o.completed_at,a.archived_at FROM table_orders o LEFT JOIN order_archives a ON a.ref=o.ref WHERE o.status='accepted' AND o.payment_method IN ('cash','card') AND o.accepted_at>=? AND o.accepted_at<? ORDER BY o.accepted_at DESC,o.ref DESC LIMIT ?";
async function managementRoutes(request,env,url){
 const p=url.pathname,method=request.method;
 if(!p.startsWith("/api/owner/")&&!["/api/staff/inventory","/api/staff/modify","/api/staff/paid-note","/api/staff/totals"].includes(p))return null;
 try{
  const ownerOnly=p.startsWith("/api/owner/");
  if(!(await (ownerOnly?owner(request,env):manager(request,env))))return bad("Access denied",403);
  if(method==="POST"&&request.headers.get("origin")!==url.origin)return bad("Invalid origin",403);
  if(p==="/api/staff/inventory"){
   if(method==="GET"){const rows=await env.DB.prepare("SELECT name,quantity,unit,updated_at FROM stock_inventory ORDER BY name LIMIT 500").all();return json({items:rows.results||[]})}
   if(method!=="POST")return bad("Method not allowed",405);
   const v=await readJSON(request),name=cleanText(v.name,100),unit=cleanText(v.unit,30),quantity=v.quantity;
   if(!name||!unit||typeof quantity!=="number"||!Number.isFinite(quantity)||quantity<0||quantity>1000000)return bad("Invalid stock entry");
   const existing=await env.DB.prepare("SELECT name,unit,quantity,updated_at FROM stock_inventory WHERE name=?").bind(name).first();
   if(existing&&existing.unit!==unit){
    const used=await env.DB.prepare("SELECT 1 AS used FROM recipe_current c JOIN recipe_versions v ON v.item_id=c.item_id AND v.size=c.size AND v.revision=c.revision,json_each(v.components) j WHERE json_extract(j.value,'$.name')=? COLLATE NOCASE LIMIT 1").bind(existing.name).first();
    if(used)return bad("Stock unit is used by a recipe; remove it from recipes before changing units",409);
   }
   if(!existing){const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM stock_inventory").first();if(count.n>=500)return bad("Inventory limit reached",409)}
   let saved;
   if(existing){
    if(v.expected_quantity!==existing.quantity||v.expected_unit!==existing.unit||v.expected_updated_at!==existing.updated_at)return bad("Inventory changed; refresh and recount before saving",409);
    saved=await env.DB.prepare("UPDATE stock_inventory SET quantity=?,unit=?,updated_at=MAX(updated_at+1,?) WHERE name=? AND quantity=? AND unit=? AND updated_at=? AND (unit=? OR NOT EXISTS (SELECT 1 FROM recipe_current c JOIN recipe_versions rv ON rv.item_id=c.item_id AND rv.size=c.size AND rv.revision=c.revision,json_each(rv.components) j WHERE json_extract(j.value,'$.name')=stock_inventory.name COLLATE NOCASE))").bind(quantity,unit,Date.now(),existing.name,existing.quantity,existing.unit,existing.updated_at,unit).run();
   }else saved=await env.DB.prepare("INSERT OR IGNORE INTO stock_inventory(name,quantity,unit,updated_at) VALUES(?,?,?,?)").bind(name,quantity,unit,Date.now()).run();
   if(!saved.meta?.changes)return bad("Stock or recipe changed; refresh and recount before saving",409);
   return json({ok:true});
  }
  if(p==="/api/staff/totals"&&method==="GET"){let d=rigaDate(Date.now());let next=new Date(Date.parse(d+"T00:00:00Z")+86400000).toISOString().slice(0,10);return json(await totals(env,localStart(d),localStart(next)))}
  if(p==="/api/staff/modify"&&method==="POST"){
   const v=await readJSON(request),reason=cleanText(v.reason,200),notes=cleanText(v.notes,400);
   if(!validRefId(v.ref)||!reason||!Array.isArray(v.items)||v.items.length<1||v.items.length>30||!Number.isSafeInteger(v.expected_total)||typeof v.expected_items!=="string")return bad("Invalid edit");
   const row=await env.DB.prepare("SELECT * FROM table_orders WHERE ref=?").bind(v.ref).first();
   if(!row)return bad("Order not found",404);
   if(row.status!=="pending")return bad("Paid orders must be corrected against the fiscal POS; recorded payment cannot be changed here",409);
   if(row.total!==v.expected_total||row.items!==v.expected_items)return bad("Order changed; refresh first",409);
   const old=JSON.parse(row.items),disabled=new Set(((await env.DB.prepare("SELECT item_id FROM item_availability WHERE available=0").all()).results||[]).map(x=>x.item_id));
   let items=[],seen=new Set(),total=0,baseQty=new Map();
   for(const i of v.items){
    if(!i||typeof i!=="object"||!Number.isInteger(i.id)||typeof i.size!=="string"||!Number.isInteger(i.qty)||i.qty<1||i.qty>25)return bad("Invalid item");
    const m=MENU.find(x=>x.id===i.id),size=m?.sizes.find(s=>s.label===i.size),sauce=i.sauce==null||i.sauce===""?null:SAUCE_OPTIONS.find(x=>x.id===i.sauce),baseKey=i.id+":"+i.size,key=baseKey+":"+(sauce?.id||"");
    const priorBase=old.filter(x=>x.id===i.id&&x.size===i.size),prior=priorBase.find(x=>(x.sauce||"")===(sauce?.id||"")),priorQty=priorBase.reduce((a,x)=>a+x.qty,0);
    if(seen.has(key)||((i.sauce!=null&&i.sauce!=="")&&(!sauce||(!m?.sauceChoice&&!prior))))return bad("Invalid item or sauce");
    const aggregate=(baseQty.get(baseKey)||0)+i.qty;baseQty.set(baseKey,aggregate);
    if(!m||m.counterOnly||!size){if(!prior||i.qty>prior.qty)return bad("Removed item cannot be added or increased",409);seen.add(key);items.push({...prior,qty:i.qty});total+=prior.price*i.qty;continue}
    if((disabled.has(i.id)||m.priceConfirmed===false)&&aggregate>priorQty)return bad("Item unavailable",409);
    seen.add(key);const price=prior?.price??(priorBase.length?priorBase[0].price:size.price);
    items.push({id:m.id,name:m.name,lv:m.lv,ru:m.ru,size:size.label,qty:i.qty,price,...(sauce?{sauce:sauce.id,sauceName:sauce.name,sauceLv:sauce.lv,sauceRu:sauce.ru}:{})});total+=price*i.qty;
   }
   if(total>50000)return bad("Order too large");
   const changed=await env.DB.prepare("INSERT INTO order_edits(id,ref,reason,old_items,new_items,old_notes,new_notes,old_total,new_total,edited_at) SELECT ?,ref,?,items,?,notes,?,total,?,? FROM table_orders WHERE ref=? AND status='pending' AND total=? AND items=? AND notes=?").bind(crypto.randomUUID(),reason,JSON.stringify(items),notes,total,Date.now(),v.ref,row.total,row.items,row.notes).run();
   if(!changed.meta?.changes)return bad("Order changed; refresh first",409);
   const updated=await env.DB.prepare("SELECT * FROM table_orders WHERE ref=?").bind(v.ref).first();
   return json(managementOrder(updated));
  }
  if(p==="/api/staff/paid-note"&&method==="POST"){
   const v=await readJSON(request),reason=cleanText(v.reason,200),notes=cleanText(v.notes,400);
   if(!validRefId(v.ref)||!reason||typeof v.expected_notes!=="string"||typeof v.notes!=="string")return bad("Invalid note correction");
   const changed=await env.DB.prepare("INSERT INTO paid_order_notes(id,ref,reason,old_notes,new_notes,edited_at) SELECT ?,ref,?,notes,?,? FROM table_orders WHERE ref=? AND status='accepted' AND kitchen_state!='done' AND notes=?").bind(crypto.randomUUID(),reason,notes,Date.now(),v.ref,v.expected_notes).run();
   if(!changed.meta?.changes)return bad("Order changed, not paid, or already collected; refresh first",409);
   return json(managementOrder(await env.DB.prepare("SELECT * FROM table_orders WHERE ref=?").bind(v.ref).first()));
  }
  if(p==="/api/owner/archive"&&method==="POST"){
   const v=await readJSON(request),reason=cleanText(v.reason,200);if(!validRefId(v.ref)||!reason)return bad("A completed order and reason are required");
   const result=await env.DB.prepare("INSERT OR IGNORE INTO order_archives(ref,reason,archived_at) SELECT ref,?,? FROM table_orders WHERE ref=? AND kitchen_state='done' AND status='accepted'").bind(reason,Date.now(),v.ref).run();
   if(!result.meta?.changes)return bad("Order is not completed or already archived",409);return json({ok:true});
  }
  if((p==="/api/owner/reports"||p==="/api/owner/reports.csv")&&method==="GET"){
   const month=url.searchParams.get("month")||rigaDate(Date.now()).slice(0,7);
   if(!validMonth(month))return bad("Invalid month");
   const [lo,hi]=monthlyRange(month);
   if(p.endsWith(".csv")){
    const result=await env.DB.prepare(orderReportSQL).bind(lo,hi,5001).all(),rows=result.results||[];
    if(rows.length>5000)return bad("Report too large for export; contact the administrator",413);
    const lines=[csvRow(["Order","Table","Paid amount EUR","Payment","Paid at UTC","Completed at UTC","Archived at UTC"]),...rows.map(r=>csvRow([r.ref,r.table,(r.total/100).toFixed(2),r.payment_method,new Date(r.accepted_at).toISOString(),r.completed_at?new Date(r.completed_at).toISOString():"",r.archived_at?new Date(r.archived_at).toISOString():""]))];
    return new Response("\ufeff"+lines.join("\r\n"),{headers:{"content-type":"text/csv; charset=utf-8","content-disposition":"attachment; filename=restaurant-sales-"+month+".csv","cache-control":"no-store"}});
   }
   const monthly=await totals(env,lo,hi),months=[];
   for(let i=-11;i<=0;i++){const m=shiftMonth(month,i);months.push({month:m,...await totals(env,...monthlyRange(m))})}
   const items=await env.DB.prepare("SELECT json_extract(j.value,'$.id') AS id,json_extract(j.value,'$.name') AS name,SUM(json_extract(j.value,'$.qty')) AS qty,SUM(json_extract(j.value,'$.qty')*json_extract(j.value,'$.price')) AS total FROM table_orders o,json_each(o.items) j WHERE o.status='accepted' AND o.payment_method IN ('cash','card') AND o.accepted_at>=? AND o.accepted_at<? GROUP BY json_extract(j.value,'$.id'),json_extract(j.value,'$.name') ORDER BY qty DESC,name LIMIT 1000").bind(lo,hi).all();
   const orders=await env.DB.prepare(orderReportSQL).bind(lo,hi,501).all(),raw=orders.results||[];
   return json({month,...monthly,months,items:items.results||[],orders:raw.slice(0,500),orders_truncated:raw.length>500});
  }
  return bad("Method not allowed",405);
 }catch(e){if(e instanceof SyntaxError||e?.message==="Invalid body")return bad("Invalid request body");console.error("Management service unavailable");return bad("Management service unavailable",503)}
}
const managementOrder=o=>({ref:o.ref,table:o.table_no,items:JSON.parse(o.items),notes:o.notes,total:o.total,language:o.language,loyalty:o.loyalty,status:o.status==="pending"?"pending":o.kitchen_state==="waiting"?"accepted":o.kitchen_state,payment_method:o.payment_method,created_at:o.created_at,accepted_at:o.accepted_at,ready_at:o.ready_at,completed_at:o.completed_at,whatsapp_status:o.whatsapp_status});
async function readJSON(request){
 const reader=request.body?.getReader();if(!reader)throw new Error("Invalid body");let size=0,parts=[];while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768){await reader.cancel();throw new Error("Invalid body")}parts.push(value)}
 const body=new Uint8Array(size);let offset=0;for(const part of parts){body.set(part,offset);offset+=part.length}
 const data=JSON.parse(new TextDecoder().decode(body));if(!data||typeof data!=="object"||Array.isArray(data))throw new Error("Invalid body");return data;
}

async function publicRequestAllowed(request,env,path){
 if(typeof env.SESSION_SECRET!=="string"||env.SESSION_SECRET.length<32)return false;
 const now=Date.now(),windowStart=Math.floor(now/300000)*300000,ip=request.headers.get("CF-Connecting-IP")||"unknown",bucket=await signed(env,"customer-rate|"+path+"|"+ip);
 const row=await env.DB.prepare("INSERT INTO customer_request_limits(bucket,window_start,attempts) VALUES(?,?,1) ON CONFLICT(bucket,window_start) DO UPDATE SET attempts=attempts+1 RETURNING attempts").bind(bucket,windowStart).first();
 if(Math.random()<0.05)await env.DB.prepare("DELETE FROM customer_request_limits WHERE window_start<?").bind(windowStart-300000).run();
 return row?.attempts<=120;
}
