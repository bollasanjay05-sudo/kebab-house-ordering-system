import {readFile, mkdir, writeFile, rm, cp} from 'node:fs/promises';
const html=await readFile('web/index.html','utf8'),js=await readFile('web/app.js','utf8');
const i18n=await readFile('web/i18n.js','utf8'),hero=(await readFile('web/hero.jpg')).toString('base64');
const staff=await readFile('web/staff.html','utf8'),staffJS=await readFile('web/staff.js','utf8'),catalog=await readFile('web/catalog.js','utf8');
const {default:canonical}=await import('data:text/javascript;base64,'+Buffer.from(catalog+'\nexport default allowedMenu.map(m=>({...m,sizes:sizes(m)}))').toString('base64'));
const worker=await readFile('worker/auth.js','utf8')+'\n'+await readFile('worker/whatsapp.js','utf8')+'\n'+await readFile('worker/index.js','utf8');
await rm('dist',{recursive:true,force:true});await mkdir('dist/server',{recursive:true});
await writeFile('dist/server/index.js','const HTML='+JSON.stringify(html)+';\nconst CLIENT='+JSON.stringify(js)+';\nconst I18N='+JSON.stringify(i18n)+';\nconst HERO='+JSON.stringify(hero)+';\nconst CATALOG='+JSON.stringify(catalog)+';\nconst STAFF='+JSON.stringify(staff)+';\nconst STAFFJS='+JSON.stringify(staffJS)+';\nconst MENU='+JSON.stringify(canonical)+';\n'+worker);
await cp('drizzle','dist/drizzle',{recursive:true});
