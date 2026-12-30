const recipeVariant=(id,size)=>Number.isInteger(id)&&typeof size==="string"&&MENU.some(m=>m.id===id&&!m.counterOnly&&m.orderable!==false&&m.priceConfirmed!==false&&m.sizes.some(s=>s.label===size));
const recipeMissing=snapshot=>snapshot.filter(x=>!Array.isArray(x.components)||!x.components.length).map(x=>({id:x.id,name:x.name,size:x.size,qty:x.qty}));
async function recipeOutcome(env,ref){
 const run=await env.DB.prepare("SELECT * FROM recipe_order_runs WHERE order_ref=?").bind(ref).first();
 if(!run)return null;
 const movements=(await env.DB.prepare("SELECT ingredient,unit,required_milli,quantity_before,applied,reason FROM recipe_stock_movements WHERE order_ref=? ORDER BY ingredient").bind(ref).all()).results||[];
 const resolution=await env.DB.prepare("SELECT reason,reconciled_at FROM recipe_reconciliations WHERE order_ref=?").bind(ref).first();
 return {ref,paid_at:run.paid_at,missing:recipeMissing(JSON.parse(run.snapshot)),movements,resolution};
}
async function recipePreview(env,ref){
 const row=await env.DB.prepare("SELECT ref,status,items FROM table_orders WHERE ref=?").bind(ref).first();if(!row)return null;
 if(row.status!=="pending")return {already_paid:true,...await recipeOutcome(env,ref)};
 const versions=(await env.DB.prepare("SELECT j.value AS item,v.components FROM json_each(?) j LEFT JOIN recipe_current c ON c.item_id=json_extract(j.value,'$.id') AND c.size=json_extract(j.value,'$.size') LEFT JOIN recipe_versions v ON v.item_id=c.item_id AND v.size=c.size AND v.revision=c.revision").bind(row.items).all()).results||[];
 const stockRows=(await env.DB.prepare("SELECT name,unit,quantity FROM stock_inventory LIMIT 501").all()).results||[],stockMap=new Map(stockRows.map(x=>[x.name.toLowerCase(),x]));
 const snapshot=[],totals=new Map();
 for(const v of versions){
  const item=JSON.parse(v.item),components=v.components?JSON.parse(v.components):null;snapshot.push({...item,components});
  for(const c of components||[]){const key=c.name.toLowerCase()+"\0"+c.unit;const r=totals.get(key)||{ingredient:c.name,unit:c.unit,required_milli:0};r.required_milli+=c.milli*item.qty;totals.set(key,r)}
 }
 const movements=[];
 for(const r of totals.values()){
  const stock=stockMap.get(r.ingredient.toLowerCase());
  const reason=!stock?"missing_stock":stock.unit!==r.unit?"unit_mismatch":stock.quantity+1e-9<r.required_milli/1000?"insufficient":null;
  movements.push({...r,quantity_before:stock?.quantity??null,applied:0,reason});
 }
 return {ref,missing:recipeMissing(snapshot),movements};
}
async function recipeRoutes(request,env,url){
 const p=url.pathname,method=request.method;
 if(!["/api/staff/recipes","/api/staff/recipe-preview","/api/staff/recipe-exceptions","/api/staff/recipe-reconcile"].includes(p))return null;
 try{
  if(!await manager(request,env))return bad("Staff access required",403);
  if(method==="POST"&&request.headers.get("origin")!==url.origin)return bad("Invalid origin",403);
  if(p==="/api/staff/recipes"){
   if(method==="GET"){
    const rows=(await env.DB.prepare("SELECT v.* FROM recipe_current c JOIN recipe_versions v ON v.item_id=c.item_id AND v.size=c.size AND v.revision=c.revision ORDER BY v.item_id,v.size LIMIT 2000").all()).results||[];
    return json({recipes:rows.map(r=>({...r,components:JSON.parse(r.components)}))});
   }
   if(method!=="POST")return bad("Method not allowed",405);
   const v=await readJSON(request);if(!recipeVariant(v.item_id,v.size)||!Number.isSafeInteger(v.expected_revision)||v.expected_revision<0||!Array.isArray(v.components)||v.components.length>40)return bad("Invalid recipe");
   let components=[],seen=new Set();
   for(const c of v.components){
    if(typeof c.name!=="string"||!c.name.trim()||typeof c.unit!=="string"||!Number.isSafeInteger(c.milli)||c.milli<1||c.milli>1000000000)return bad("Invalid ingredient quantity");
    const stock=await env.DB.prepare("SELECT name,unit FROM stock_inventory WHERE name=?").bind(c.name.trim()).first();
    if(!stock||stock.unit!==c.unit)return bad("Ingredient or stock unit changed; refresh",409);
    if(seen.has(stock.name.toLowerCase()))return bad("Duplicate ingredient");
    seen.add(stock.name.toLowerCase());components.push({name:stock.name,unit:stock.unit,milli:c.milli});
   }
   const result=await env.DB.prepare("INSERT OR IGNORE INTO recipe_versions(item_id,size,revision,components,edited_at) SELECT ?,?,?,?,? WHERE COALESCE((SELECT revision FROM recipe_current WHERE item_id=? AND size=?),0)=? AND NOT EXISTS (SELECT 1 FROM json_each(?) j LEFT JOIN stock_inventory s ON s.name=json_extract(j.value,'$.name') WHERE s.name IS NULL OR s.unit<>json_extract(j.value,'$.unit'))").bind(v.item_id,v.size,v.expected_revision+1,JSON.stringify(components),Date.now(),v.item_id,v.size,v.expected_revision,JSON.stringify(components)).run();
   if(!result.meta?.changes)return bad("Recipe changed; refresh before saving",409);
   return json({ok:true,revision:v.expected_revision+1});
  }
  if(p==="/api/staff/recipe-preview"&&method==="GET"){
   const ref=url.searchParams.get("ref");if(!validRefId(ref))return bad("Invalid order");
   const value=await recipePreview(env,ref);return value?json(value):bad("Order not found",404);
  }
  if(p==="/api/staff/recipe-exceptions"&&method==="GET"){
   const rows=(await env.DB.prepare("SELECT r.* FROM recipe_order_runs r WHERE NOT EXISTS (SELECT 1 FROM recipe_reconciliations x WHERE x.order_ref=r.order_ref) AND (EXISTS (SELECT 1 FROM recipe_stock_movements m WHERE m.order_ref=r.order_ref AND m.applied=0) OR EXISTS (SELECT 1 FROM json_each(r.snapshot) j WHERE COALESCE(json_array_length(json_extract(j.value,'$.components')),0)=0)) ORDER BY r.paid_at DESC LIMIT 51").all()).results||[];
   const selected=rows.slice(0,50);
   const movements=(await env.DB.prepare("SELECT * FROM recipe_stock_movements WHERE order_ref IN (SELECT value FROM json_each(?)) ORDER BY ingredient").bind(JSON.stringify(selected.map(r=>r.order_ref))).all()).results||[];
   const exceptions=selected.map(r=>({ref:r.order_ref,paid_at:r.paid_at,missing:recipeMissing(JSON.parse(r.snapshot)),movements:movements.filter(m=>m.order_ref===r.order_ref)}));
   return json({exceptions,more:rows.length>50});
  }
  if(p==="/api/staff/recipe-reconcile"&&method==="POST"){
   const v=await readJSON(request),reason=cleanText(v.reason,300);
   if(!validRefId(v.ref)||!reason)return bad("Order and reconciliation note required");
   const outcome=await recipeOutcome(env,v.ref);
   if(!outcome)return bad("Inventory record not found",404);
   if(!outcome.missing.length&&!outcome.movements.some(x=>!x.applied))return bad("No exception to reconcile",409);
   const result=await env.DB.prepare("INSERT OR IGNORE INTO recipe_reconciliations(order_ref,reason,reconciled_at) VALUES(?,?,?)").bind(v.ref,reason,Date.now()).run();
   if(!result.meta?.changes)return bad("Exception already reconciled",409);return json({ok:true});
  }
  return bad("Method not allowed",405);
 }catch(e){if(e instanceof SyntaxError||e?.message==="Invalid body")return bad("Invalid request body");console.error("Recipe inventory unavailable");return bad("Recipe inventory unavailable",503)}
}
