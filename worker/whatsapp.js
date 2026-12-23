const waConfigured=env=>/^\d+$/.test(env.WA_PHONE_NUMBER_ID||"")&&typeof env.WA_ACCESS_TOKEN==="string"&&env.WA_ACCESS_TOKEN.length>20&&/^v\d+\.\d+$/.test(env.WA_GRAPH_VERSION||"")&&/^[a-z0-9_]+$/.test(env.WA_CONFIRM_TEMPLATE||"");
const waLang=lang=>({lv:"lv",ru:"ru",en:"en_US"}[lang]||"en_US");
async function sendPaidWhatsApp(env,ref){
 // Claim exactly once. Never automatically repeat an ambiguous submission.
 const row=await env.DB.prepare("UPDATE table_orders SET whatsapp_status='sending',whatsapp_claimed_at=? WHERE ref=? AND status='accepted' AND customer_phone IS NOT NULL AND whatsapp_status='queued' RETURNING ref,customer_phone,language").bind(Date.now(),ref).first();
 if(!row)return;
 let state="not_configured",messageId=null;
 if(waConfigured(env)){
  try{
   const response=await fetch("https://graph.facebook.com/"+env.WA_GRAPH_VERSION+"/"+env.WA_PHONE_NUMBER_ID+"/messages",{method:"POST",headers:{authorization:"Bearer "+env.WA_ACCESS_TOKEN,"content-type":"application/json"},body:JSON.stringify({messaging_product:"whatsapp",recipient_type:"individual",to:row.customer_phone.slice(1),type:"template",template:{name:env.WA_CONFIRM_TEMPLATE,language:{code:waLang(row.language)},components:[{type:"body",parameters:[{type:"text",text:row.ref}]}]}}),signal:AbortSignal.timeout(10000)});
   const data=await response.json().catch(()=>({}));
   messageId=typeof data.messages?.[0]?.id==="string"?data.messages[0].id:null;
   state=response.ok&&messageId?"submitted":response.status>=400&&response.status<500?"rejected":"uncertain";
  }catch{state="uncertain"}
 }
 // Do not log numbers, customer messages or tokens. Submitted is not delivery confirmation.
 await env.DB.prepare("UPDATE table_orders SET whatsapp_status=?,whatsapp_message_id=?,customer_phone=CASE WHEN ? IN ('submitted','uncertain') THEN NULL ELSE customer_phone END WHERE ref=? AND whatsapp_status='sending'").bind(state,messageId,state,ref).run();
}
