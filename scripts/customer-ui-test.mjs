import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
const files=await Promise.all(['web/index.html','web/catalog.js','web/i18n.js','web/app.js'].map(x=>readFile(x,'utf8')));
const [html,catalog,translations,app]=files;
class Element{
 constructor(tag,text=''){this.tagName=tag.toUpperCase();this._text=text;this.children=[];this.value='';this.hidden=false;this.disabled=false;this.style={};this.attrs={};this.className='';this.classList={toggle:(cl,on)=>{let classes=this.className.split(/\s+/).filter(Boolean);if(on&&!classes.includes(cl))classes.push(cl);if(!on)classes=classes.filter(c=>c!==cl);this.className=classes.join(' ')},add:c=>this.classList.toggle(c,true),remove:c=>this.classList.toggle(c,false)}}
 append(...nodes){for(const n of nodes){if(n.tagName==='FRAGMENT')this.append(...n.children);else this.children.push(n)}}
 replaceChildren(...nodes){this.children=[];this._text='';this.append(...nodes)}
 setAttribute(name,val){this.attrs[name]=String(val)}
 get textContent(){return this._text+this.children.map(n=>n.textContent).join('')}
 set textContent(v){this.children=[];this._text=String(v)}
 get selectedOptions(){return this.children.filter(n=>String(n.value)===String(this.value))}
 scrollIntoView(){}
 showModal(){this.open=true}
 close(){this.open=false}
}
const el=(tag,text)=>new Element(tag,text);
function descendants(e,filter){return [e,...e.children.flatMap(c=>descendants(c,filter))].filter(filter)}
function browser(stored={},statusResponse){
 const ids=Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],el('div')]));
 const memory=new Map(Object.entries(stored).map(([k,v])=>[k,JSON.stringify(v)]));
 const ctx={document:{getElementById:id=>ids[id],createElement:el,createDocumentFragment:()=>el('fragment'),querySelectorAll:()=>[],addEventListener(){},documentElement:{},hidden:false},Option:class extends Element{constructor(t,v){super('option',t);this.value=v}},localStorage:{getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)},location:{search:"?table=1"},crypto:webcrypto,URLSearchParams,Intl,Date,JSON,console,Math,setTimeout:()=>0,clearTimeout(){},setInterval:()=>0,navigator:{},window:null};
 ctx.window=ctx;
 const resp=data=>Promise.resolve({ok:true,status:200,json:async()=>data});
 ctx.fetch=path=>{
  if(path==='/api/tables')return resp({tables:[]});if(path==='/api/order-state')return resp({open:true});if(path==='/api/availability')return resp({disabled:[]});if(path==='/api/whatsapp')return resp({enabled:false});
  if(path.startsWith('/api/orders/status'))return statusResponse||Promise.resolve({ok:false,status:404});
  throw Error('Unexpected mocked route '+path)
 };
 vm.createContext(ctx);vm.runInContext(catalog+'\n'+
  'if(typeof sauceOptions==="undefined"){globalThis.sauceOptions=[{id:"garlic",name:"Garlic",lv:"Ķiploku",ru:"Чесночный"},{id:"none",name:"No sauce",lv:"Bez mērces",ru:"Без соуса"}];menu[0].sauceChoice=true;menu[0].ingredients={en:"Verified ingredients",lv:"Pārbaudītas sastāvdaļas",ru:"Проверенные ингредиенты"}}'
  +'\n'+translations+'\n'+app,ctx);
 return {ctx,ids,memory}
}
const tick=async()=>{for(let i=0;i<12;i++)await Promise.resolve()};
test('customer menu renders accurate sizes, compact drinks and one counter notice without duplicate label',async()=>{
 const {ctx,ids}=browser({'kh-lang':'en'});await tick();
 const cards=()=>descendants(ids.items,n=>n.tagName==='ARTICLE');const find=name=>cards().find(c=>descendants(c,n=>n.tagName==='H3'&&n.textContent===name).length);
 const mix=find('Mix kebab');assert(mix);assert.match(mix.className,/four-sizes/);assert.equal(descendants(mix,n=>n.className.split(' ').includes('size')).length,4);assert(!mix.textContent.includes('Miks kebabs'));assert.equal(descendants(ids.items,n=>n.tagName==='IMG').length,0);assert.equal(descendants(mix,n=>n.className.includes('photo-placeholder')).length,1);assert(!cards().some(c=>descendants(c,n=>n.tagName==='H3'&&n.textContent.includes('salad')).length));
 assert.match(find('French fries').textContent,/€3.00/);assert.match(find('Waffle fries').textContent,/€4.20/);assert(!find('Kebab box').textContent.includes('L€'));assert.equal(descendants(find('Bacon burger'),n=>n.tagName==='IMG').length,0);
 vm.runInContext('category="Alcoholic drinks";renderMenu()',ctx);
 assert.equal(descendants(ids.items,n=>n.className==='alcohol-notice').length,1);assert.equal(descendants(ids.items,n=>n.tagName==='IMG').length,0);assert.equal(descendants(ids.items,n=>n.tagName==='BUTTON').length,0);assert(cards().every(n=>n.className.includes('drink-row')));
 assert(!html.includes('nearToggle'));assert(!app.includes('geolocation'));assert(!html.includes('10-stamp sample'));assert(!html.includes("url('/hero.jpg')"));assert.match(html,/Allergies\? Tell staff at the counter before paying/);
});
test('legacy saved order is reduced to key and timestamp; checkout remains blocked until status recovery',async()=>{
 const key='a'.repeat(64),stored={'kh-lang':'en','kh-shared-order':{key,created_at:123,notes:'Sensitive',items:[{id:0}],phone:'not retained'}};
 let resolve;const pending=new Promise(r=>resolve=r);const {ids,memory}=browser(stored,pending);await tick();
 assert.deepEqual(JSON.parse(memory.get('kh-shared-order')),{key,created_at:123});
 assert.equal(ids.checkout.disabled,true);assert.equal(ids.trackingNotice.hidden,false);
 resolve({ok:true,json:async()=>({key,ref:'KH-AABBCCDDEE',table:1,status:'pending',items:[],total:0,created_at:123})});await tick();assert.equal(ids.trackingNotice.hidden,true);assert.equal(ids.checkout.disabled,true);assert.equal(ids.reference.textContent,'KH-AABBCCDDEE');assert.deepEqual(JSON.parse(memory.get('kh-shared-order')),{key,created_at:123});
});

test("sauce choices are included in English order draft and retained as distinct cart rows",async()=>{
 const {ctx,ids}=browser({'kh-lang':'en'});await tick();
 vm.runInContext('change(0,"S",1,"garlic");change(0,"S",1,"none")',ctx);
 const entries=vm.runInContext('JSON.parse(JSON.stringify([...cart.values()]))',ctx);assert.equal(entries.length,2);assert.equal(entries[0].sauce,"garlic");assert.equal(entries[1].sauce,"none");assert.equal(entries[0].price,500);assert.equal(entries[1].price,500);
 assert.match(ids.cartLines.textContent,/Sauce/);const english=vm.runInContext('draft({ref:"DEMO",table:1,items:[...cart.values()],total:1000})',ctx);assert.match(english,/Garlic/i);assert.match(english,/No sauce/i)
});
