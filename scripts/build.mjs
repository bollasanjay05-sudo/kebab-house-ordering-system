import {readFile,mkdir,writeFile,rm,cp,readdir} from 'node:fs/promises';
const html=await readFile('web/index.html','utf8'),js=await readFile('web/app.js','utf8');
const i18n=await readFile('web/i18n.js','utf8'),hero=(await readFile('web/hero.jpg')).toString('base64');
const staff=await readFile('web/staff.html','utf8'),staffJS=(await readFile('web/staff.js','utf8'))+'\n'+(await readFile('web/order-gate-staff.js','utf8'))+'\n'+(await readFile('web/recipes-staff.js','utf8')),catalog=await readFile('web/catalog.js','utf8');
const owner=await readFile('web/owner.html','utf8'),ownerJS=await readFile('web/owner.js','utf8');
let images={};try{images=JSON.parse(await readFile("web/menu-images.json","utf8"))}catch(e){if(e.code!=="ENOENT")throw e}try{for(const name of await readdir('web/menu-images')){if(!/^[a-zA-Z0-9._-]+\.(jpg|webp|png|svg)$/.test(name))continue;const ext=name.split('.').pop();images['/menu-images/'+name]={type:{jpg:'image/jpeg',webp:'image/webp',png:'image/png',svg:'image/svg+xml'}[ext],data:(await readFile('web/menu-images/'+name)).toString('base64')};}}catch(e){if(e.code!=='ENOENT')throw e}
const {default:canonical,sauceOptions:canonicalSauces}=await import('data:text/javascript;base64,'+Buffer.from(catalog+'\nexport {sauceOptions}; export default allowedMenu.map(m=>({...m,sizes:sizes(m)}))').toString('base64'));
const workers=await Promise.all(['worker/auth.js','worker/whatsapp.js','worker/management.js','worker/order-gate.js','worker/closing.js','worker/recipes.js','worker/index.js'].map(x=>readFile(x,'utf8')));
const raw=workers.join('\n');if(!raw.includes('export default {'))throw new Error('Worker export shape changed');
const worker=raw.replace('export default {','const appWorker = {');
const security=`
export default {async fetch(request,env,ctx){
 let response;
 try{response=await appWorker.fetch(request,env,ctx)}catch(e){console.error("Request failure");response=new Response("Service unavailable",{status:503,headers:{"cache-control":"no-store"}})}
 const headers=new Headers(response.headers);
 headers.set("X-Content-Type-Options","nosniff");
 headers.set("X-Frame-Options","DENY");
 if(!headers.has("Referrer-Policy"))headers.set("Referrer-Policy","no-referrer");
 headers.set("Permissions-Policy","geolocation=(), microphone=(), camera=(), payment=()");
 headers.set("Strict-Transport-Security","max-age=31536000");
 if(!headers.has("Content-Security-Policy"))headers.set("Content-Security-Policy","default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
 if(!headers.has("Cache-Control"))headers.set("Cache-Control","no-store");
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}};`;
await rm('dist',{recursive:true,force:true});await mkdir('dist/server',{recursive:true});
const exports={HTML:html,CLIENT:js,I18N:i18n,HERO:hero,CATALOG:catalog,STAFF:staff,STAFFJS:staffJS,OWNER:owner,OWNERJS:ownerJS,MENU:canonical,SAUCE_OPTIONS:canonicalSauces,MENU_IMAGES:images};
await writeFile('dist/server/index.js',Object.entries(exports).map(([k,v])=>'const '+k+'='+JSON.stringify(v)+';\n').join('')+worker+security);
await cp('drizzle','dist/drizzle',{recursive:true});
