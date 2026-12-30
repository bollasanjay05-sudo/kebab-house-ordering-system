async function getOrderGate(env){
 const row=await env.DB.prepare("SELECT is_open,revision,updated_at FROM order_gate WHERE id=1").first();
 if(!row)throw new Error("Order settings not configured");
 return {open:row.is_open===1,revision:row.revision,updated_at:row.updated_at};
}
async function ordersOpen(env){return (await getOrderGate(env)).open}
async function orderGateRoutes(request,env,url){
 if(!["/api/order-state","/api/staff/order-state"].includes(url.pathname))return null;
 try{
  const staff=url.pathname.startsWith("/api/staff/");
  if(staff&&!await manager(request,env))return json({error:"Staff access required"},403);
  if(request.method==="GET"){const gate=await getOrderGate(env);return json(staff?gate:{open:gate.open})}
  if(!staff||request.method!=="POST")return json({error:"Method not allowed"},405);
  if(request.headers.get("origin")!==url.origin)return json({error:"Invalid origin"},403);
  const p=await readJSON(request);
  if(typeof p.open!=="boolean"||!Number.isSafeInteger(p.revision)||p.revision<0)return json({error:"Invalid order setting"},400);
  const result=await env.DB.prepare("UPDATE order_gate SET is_open=?,revision=revision+1,updated_at=? WHERE id=1 AND revision=?").bind(p.open?1:0,Date.now(),p.revision).run();
  if(!result.meta?.changes)return json({error:"Order settings changed; refresh first"},409);
  return json(await getOrderGate(env));
 }catch(e){if(e instanceof SyntaxError||e?.message==="Invalid body")return json({error:"Invalid request body"},400);return json({error:"Ordering status unavailable"},503)}
}
