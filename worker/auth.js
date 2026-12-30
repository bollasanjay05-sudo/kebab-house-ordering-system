const encoder=new TextEncoder();
const utf8=value=>encoder.encode(value);
const hex=bytes=>Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
const unhex=value=>Uint8Array.from(value.match(/../g)||[],b=>parseInt(b,16));
const COOKIE="__Host-kh_staff";
const OWNER_COOKIE="__Host-kh_owner";
const LIFE=8*60*60*1000;
const configured=env=>typeof env.STAFF_PASSWORD==="string"&&env.STAFF_PASSWORD.length>=16&&typeof env.SESSION_SECRET==="string"&&env.SESSION_SECRET.length>=32;
const key=async env=>crypto.subtle.importKey("raw",utf8(env.SESSION_SECRET),{name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
const signed=async(env,message)=>hex(await crypto.subtle.sign("HMAC",await key(env),utf8(message)));
const checked=async(env,message,sig)=>/^[a-f0-9]{64}$/.test(sig)&&crypto.subtle.verify("HMAC",await key(env),unhex(sig),utf8(message));
const cookieValue=(request,cookie)=>request.headers.get("cookie")?.split(";").map(s=>s.trim()).find(s=>s.startsWith(cookie+"="))?.slice(cookie.length+1)||"";
const ownerConfigured=env=>configured(env)&&typeof env.OWNER_PASSWORD==="string"&&env.OWNER_PASSWORD.length>=20&&env.OWNER_PASSWORD!==env.STAFF_PASSWORD;
async function roleSession(request,env,role){
 if(role==="owner"?!ownerConfigured(env):!configured(env))return false;
 const password=role==="owner"?env.OWNER_PASSWORD:env.STAFF_PASSWORD;
 const token=cookieValue(request,role==="owner"?OWNER_COOKIE:COOKIE),parts=token.split(".");
 if(parts.length!==3||!/^\d{13}$/.test(parts[0])||!(/^[a-f0-9]{32}$/).test(parts[1]))return false;
 const expires=Number(parts[0]);if(expires<=Date.now()||expires>Date.now()+LIFE)return false;
 return checked(env,role+"|"+parts[0]+"."+parts[1]+"|"+password,parts[2]);
}
const manager=(request,env)=>roleSession(request,env,"staff");
const owner=(request,env)=>roleSession(request,env,"owner");
const page=(message="",status=401,view="",role="staff")=>new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Kebab & Sushi House – ${role==="owner"?"Owner":"Staff"} login</title><style>*{box-sizing:border-box}body{font-family:system-ui;background:#f8f6f1;color:#171717;margin:0;display:grid;min-height:100vh;place-items:center}main{background:white;border:1px solid #e4e0d9;border-radius:20px;max-width:420px;width:calc(100% - 32px);padding:30px}h1{font-size:27px;margin:12px 0}label{display:block;font-weight:650}input,button{display:block;width:100%;font:inherit;padding:12px;border-radius:10px;margin:8px 0 16px}input{border:1px solid #bbb}button{background:#171717;color:white;border:0;font-weight:700}p{color:#655e54}a{color:#171717}</style><main><strong>KEBAB &amp; SUSHI HOUSE</strong><h1>${role==="owner"?"Owner":"Staff"} sign in</h1><p>Dzirciema • authorized ${role==="owner"?"owner":"staff"} only</p><p role="alert">${message}</p><form action="/${role}/login${["kitchen","manager"].includes(view)?"?view="+view:""}" method="post"><label for="password">${role==="owner"?"Owner":"Staff"} password</label><input id="password" name="password" type="password" autocomplete="current-password" maxlength="256" required><button>Sign in</button></form><a href="/">Customer menu</a></main></html>`,{status,headers:{"content-type":"text/html; charset=utf-8","cache-control":"no-store","x-frame-options":"DENY","referrer-policy":"same-origin","content-security-policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});
const redirect=(cookie,view="",role="staff")=>new Response(null,{status:303,headers:{location:role==="owner"?"/owner":["kitchen","manager"].includes(view)?"/staff?view="+view:"/staff","set-cookie":cookie,"cache-control":"no-store"}});
async function authRoutes(request,env,path){
 if(!["/staff/login","/staff/logout","/owner/login","/owner/logout"].includes(path))return null;
 const role=path.startsWith("/owner/")?"owner":"staff",cookie=role==="owner"?OWNER_COOKIE:COOKIE,secret=role==="owner"?env.OWNER_PASSWORD:env.STAFF_PASSWORD;
 const loginURL=new URL(request.url),origin=loginURL.origin,view=loginURL.searchParams.get("view");
 if(request.method!=="POST"||request.headers.get("origin")!==origin)return new Response("Forbidden",{status:403});
 if(path.endsWith("/logout"))return redirect(cookie+"=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0",view,role);
 if(role==="owner"?!ownerConfigured(env):!configured(env))return page("Login is not configured. Contact the administrator.",503,view,role);
 if(Number(request.headers.get("content-length"))>2048)return page("Invalid request.",400,view,role);
 // Hash the connection address with a secret before retaining rate-limit counters.
 // Cloudflare sets CF-Connecting-IP at its edge; neither client-supplied identity headers nor browser storage are trusted.
 const ip=request.headers.get("CF-Connecting-IP")||"unknown";
 const bucket=await signed(env,"rate|"+role+"|"+ip);
 const now=Date.now(),windowStart=Math.floor(now/600000)*600000;
 try{
  await env.DB.prepare("DELETE FROM staff_login_attempts WHERE window_start<?").bind(windowStart-600000).run();
  const attempt=async(id,limit)=>{
   const row=await env.DB.prepare("INSERT INTO staff_login_attempts(bucket,window_start,attempts) VALUES(?,?,1) ON CONFLICT(bucket,window_start) DO UPDATE SET attempts=attempts+1 RETURNING attempts").bind(id,windowStart).first();
   return row&&row.attempts<=limit;
  };
  if(!await attempt(bucket,8)||!await attempt(role+"-all",100))return page("Too many attempts. Try again in 10 minutes.",429,view,role);
  if(!request.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded"))return page("Invalid request.",400,view,role);
  const reader=request.body?.getReader();let body="",size=0;
  if(!reader)return page("Invalid request.",400,view,role);
  const decoder=new TextDecoder();while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2048){await reader.cancel();return page("Invalid request.",400,view,role)}body+=decoder.decode(value,{stream:true})}body+=decoder.decode();
  const password=new URLSearchParams(body).get("password");
  const expected=await signed(env,"password|"+secret);
  if(typeof password!=="string"||password.length>256||!await checked(env,"password|"+password,expected))return page("Incorrect password.",401,view,role);
  const expires=Date.now()+LIFE,nonce=hex(crypto.getRandomValues(new Uint8Array(16)));
  const token=expires+"."+nonce+"."+await signed(env,role+"|"+expires+"."+nonce+"|"+secret);
  return redirect(cookie+"="+token+"; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=28800",view,role);
 }catch{return page("Sign in is temporarily unavailable.",503,view,role)}
}
