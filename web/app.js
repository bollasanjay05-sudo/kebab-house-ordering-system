"use strict";
const $$=id=>document.getElementById(id), euro=n=>new Intl.NumberFormat("en-IE",{style:"currency",currency:"EUR"}).format(n/100);
const cart=new Map(), selections=new Map(), sauceSelections=new Map(), getStore=(key,d)=>{try{return JSON.parse(localStorage.getItem(key))??d}catch{return d}},setStore=(key,v)=>{try{localStorage.setItem(key,JSON.stringify(v))}catch{}};
const PHONE="37126650059",BRANCH="Dzirciema iela 7A";
let lang=getStore("kh-lang","lv");if(!["lv","ru","en"].includes(lang))lang="lv";
const t=k=>lang==="en"?k:(translations[k]?.[lang==="lv"?0:1]||k);const dish=m=>lang==="lv"?m.lv:lang==="ru"?(m.ru||russianDishes[m.id]||m.name):m.name;
window.khTranslate=t;
let acceptingOrders=false,gateReady=false;
let category="All",order=null,disabled=new Set(),stockReady=false,toastTimer,submitting=false,waEnabled=false;
// Migrate legacy full-order cache to minimal status tracking, keeping previously issued keys.
const legacyTracking=getStore("kh-shared-order",null);
let trackingKey=typeof legacyTracking?.key==="string"&&/^[a-f0-9]{64}$/.test(legacyTracking.key)?legacyTracking.key:null;
let trackingCreated=Number.isSafeInteger(legacyTracking?.created_at)?legacyTracking.created_at:Date.now();
if(legacyTracking)setStore("kh-shared-order",trackingKey?{key:trackingKey,created_at:trackingCreated}:null);
function rememberTracking(o){trackingKey=o.key;trackingCreated=Number.isSafeInteger(o.created_at)?o.created_at:Date.now();setStore("kh-shared-order",{key:trackingKey,created_at:trackingCreated})}

const node=(tag,text,className)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(className)n.className=className;return n};
const button=(text,action,cl)=>{const b=node("button",text,cl);b.type="button";b.onclick=action;return b};
const qp=new URLSearchParams(location.search);
const randomKey=()=>crypto.randomUUID().replace(/-/g,"")+crypto.randomUUID().replace(/-/g,"");
let holder=getStore("kh-table-holder",null)||randomKey();setStore("kh-table-holder",holder);
let claim=getStore("kh-table-claim",null),locks=[],tableReady=false;
if(claim&&claim.expires<=Date.now()){claim=null;setStore("kh-table-claim",null)}
let requestedTable=/^(?:[1-9]|[12][0-9]|30)$/.test(qp.get("table")||"")?Number(qp.get("table")):0;
const tableIsMine=()=>claim&&claim.expires>Date.now();
function renderTables(){
 if(claim&&claim.expires<=Date.now()){claim=null;setStore("kh-table-claim",null);renderCart()}
 const select=$$("table"),old=Number(select.value)||requestedTable;select.replaceChildren(new Option(t("Choose table"),""));
 const now=Date.now();for(let i=1;i<=30;i++){const unavailable=locks.some(x=>x.table_no===i&&x.expires_at>now)&&!(tableIsMine()&&claim.table===i);const opt=new Option(t("Table")+" "+i+(unavailable?" · "+t("Occupied"):""),String(i));opt.disabled=unavailable;select.append(opt)}
 select.value=String(tableIsMine()?claim.table:old||"");select.disabled=Boolean(tableIsMine())||!tableReady;
 $$("reserveTable").disabled=Boolean(tableIsMine())||!tableReady||!gateReady||!acceptingOrders||!Number(select.value)||select.selectedOptions[0]?.disabled;
 $$("tableStatus").textContent=tableIsMine()?t("Your table is reserved for")+" "+Math.ceil((claim.expires-now)/60000)+" "+t("minutes"):t("Choose your table to start a 20-minute reservation.");
}
async function refreshTables(){try{const r=await fetch("/api/tables",{cache:"no-store",headers:{"X-Table-Holder":holder}});if(!r.ok)throw Error();locks=(await r.json()).tables;if(claim&&!locks.some(x=>x.table_no===claim.table&&x.expires_at===claim.expires&&x.mine===1)){claim=null;setStore("kh-table-claim",null);renderCart()}tableReady=true;renderTables()}catch{tableReady=false;renderTables()}}
$$("table").onchange=renderTables;
$$("reserveTable").onclick=async()=>{const table=Number($$("table").value);if(!table||tableIsMine()||!gateReady||!acceptingOrders)return;$$("reserveTable").disabled=true;try{const r=await fetch("/api/tables/claim",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({table,holder})});if(r.status===409){const j=await r.json();toast(t(j.error==="Ordering is closed"?"Ordering is closed":"This table is already occupied."));await refreshOrderGate();await refreshTables();return}if(!r.ok)throw Error();const v=await r.json();claim={table:v.table,expires:v.expires};setStore("kh-table-claim",claim);toast(t("Table reserved."));await refreshTables();renderCart()}catch{toast(t("Could not reserve table."));renderTables()}};
function selected(m){return sizes(m).find(s=>s.label===selections.get(m.id))||sizes(m)[0]}
function toast(text){const el=$$("toast");el.textContent=text;el.classList.add("show");clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove("show"),2200)}
function renderTabs(){const el=$$("tabs");el.replaceChildren();for(const t of ["All",...new Set(allowedMenu.filter(m=>m.category!=="Salads").map(m=>m.category))])el.append(button(window.khTranslate(t),()=>{category=t;renderTabs();renderMenu()},t===category?"active":""))}
function keyFor(id,size,sauce){return id+":"+size+":"+(sauce||"")}
const sauceList=()=>typeof sauceOptions!=="undefined"?sauceOptions:[];
function sauceLabel(id,language=lang){const option=sauceList().find(s=>s.id===id);if(!option)return id||"";return language==="lv"?option.lv:language==="ru"?option.ru:option.name}
function ingredientsOf(m){return m.ingredients?.[lang]||m.ingredients?.en||""}
const drinkCategories=new Set(["Drinks","Tea and coffee","Alcoholic drinks"]);
const showSize=(id,size)=>size!=="Regular"&&!(id===15&&size==="L");
function renderMenu(){
 const q=$$("search").value.trim().toLowerCase(),el=$$("items"),visible=allowedMenu.filter(m=>m.category!=="Salads"&&(category==="All"||category===m.category)&&(!q||(m.name+" "+m.lv+" "+dish(m)+" "+t(m.category)).toLowerCase().includes(q)));el.replaceChildren();let batch=document.createDocumentFragment(),alcoholNotice=false;
 for(const m of visible){
  const alcohol=m.category==="Alcoholic drinks",drink=drinkCategories.has(m.category),options=sizes(m),s=selected(m),sauce=sauceSelections.get(m.id)||"",key=keyFor(m.id,s.label,sauce),qty=cart.get(key)?.qty||0;
  if(alcohol&&!alcoholNotice){batch.append(node("p",t("Only at the counter"),"alcohol-notice"));alcoholNotice=true}
  let card=node("article",null,"item"+(disabled.has(m.id)?" sold":"")+(m.counterOnly?" counter-only":"")+(drink?" drink-row":"")+(options.length===4?" four-sizes":"")),top=node("div"),nameBlock=node("div",null,"dish-title"),info=node("div",null,"dish-info");
  // Photo slots remain empty until the restaurant supplies its own photographs.
  const placeholder=node("div",null,"dish-photo photo-placeholder");placeholder.setAttribute("aria-hidden","true");nameBlock.append(placeholder);
  info.append(node("h3",dish(m)));if(ingredientsOf(m))info.append(node("p",ingredientsOf(m),"ingredients"));
  if(m.counterOnly&&!alcohol)info.append(node("div",t("Only at the counter"),"counter-label"));else if(m.priceConfirmed===false)info.append(node("div",t("Price pending confirmation"),"stock"));else if(disabled.has(m.id))info.append(node("div",t("Sold out"),"stock"));
  nameBlock.append(info);top.append(nameBlock);
  if(options.length===1&&showSize(m.id,s.label))top.append(node("span",t(s.label),"small"));
  if(options.length>1){let choices=node("div",null,"size-row");
   for(const v of options){
    if(alcohol){choices.append(node("span",t(v.label)+" "+euro(v.price),"drink-variant"));continue}
    const b=button(t(v.label)+" "+euro(v.price),()=>{selections.set(m.id,v.label);renderMenu()},"size"+(v.label===s.label?" chosen":""));
    if(options.length===4){b.replaceChildren(node("span",t(v.label)),node("span",euro(v.price)));b.setAttribute("aria-label",t(v.label)+" "+euro(v.price))}
    b.setAttribute("aria-pressed",v.label===s.label);b.disabled=disabled.has(m.id)||m.priceConfirmed===false;choices.append(b)
   }
   top.append(choices)
  }
  if(m.sauceChoice){
   const label=node("label",t("Sauce"),"sauce-choice"),select=node("select");select.setAttribute("aria-label",t("Sauce")+" — "+dish(m));
   const initial=node("option",t("Choose sauce"));initial.value="";select.append(initial);
   for(const option of sauceList()){const opt=node("option",sauceLabel(option.id));opt.value=option.id;select.append(opt)}
   select.value=sauce;select.onchange=()=>{sauceSelections.set(m.id,select.value);renderMenu()};select.disabled=disabled.has(m.id)||m.priceConfirmed===false;
   label.append(select);top.append(label)
  }
  let foot=node("div",null,"item-foot"),price=node("span",m.priceConfirmed===false?t("Ask staff"):euro(s.price),"price"),add=button(qty?"✓ "+t("Added")+" ("+qty+")":t("+ Add"),()=>{change(m.id,s.label,1,sauce);toast(dish(m)+(showSize(m.id,s.label)?" "+s.label:"")+" "+t("added to cart"))},qty?"add added":"add");
  add.disabled=disabled.has(m.id)||!stockReady||m.priceConfirmed===false||m.counterOnly===true||(m.sauceChoice&&!sauce)||qty>=25;
  if(!(alcohol&&options.length>1))foot.append(price);if(!m.counterOnly)foot.append(add);card.append(top);if(foot.children.length)card.append(foot);batch.append(card)
 }
 el.append(batch);if(!el.children.length)el.append(node("p",t("No matching dishes."),"small"))
}
function change(id,size,by,sauce=""){
 const m=menu[id];if(by>0&&(!stockReady||disabled.has(id)||m?.priceConfirmed===false||m?.counterOnly===true)){toast(t("This item is unavailable."));return}
 if(by>0&&m?.sauceChoice&&!sauceList().some(s=>s.id===sauce)){toast(t("Choose sauce"));return}
 const key=keyFor(id,size,sauce),n=(cart.get(key)?.qty||0)+by;
 if(n<=0)cart.delete(key);else{const v=m&&sizes(m).find(s=>s.label===size);if(!m||!v||n>25)return;cart.set(key,{...m,size,price:v.price,qty:n,sauce:sauce||undefined})}
 renderCart();renderMenu()
}
function counts(){return [...cart.values()].reduce((r,i)=>({total:r.total+i.price*i.qty,count:r.count+i.qty}),{total:0,count:0})}
function renderCart(){const el=$$("cartLines");el.replaceChildren();for(const i of cart.values()){const line=node("div",null,"line"),name=node("div");name.append(node("strong",dish(i)+(showSize(i.id,i.size)?" · "+i.size:"")),node("div",euro(i.price*i.qty),"small"));if(i.sauce)name.append(node("div",t("Sauce")+": "+sauceLabel(i.sauce),"small"));if(disabled.has(i.id))name.append(node("div",t("Sold out"),"stock"));const qty=node("div",null,"qty");qty.append(button("−",()=>change(i.id,i.size,-1,i.sauce)),node("span",i.qty),button("+",()=>change(i.id,i.size,1,i.sauce)));line.append(name,qty);el.append(line)}if(!cart.size)el.append(node("p",t("Your cart is empty."),"small"));const {total,count}=counts();$$("total").textContent=euro(total);$$("bottomText").textContent=count+" "+t(count===1?"item":"items")+" · "+euro(total);$$("checkout").disabled=!count||!stockReady||!gateReady||!acceptingOrders||!tableIsMine()||Boolean(order)||Boolean(trackingKey)||submitting||[...cart.values()].some(i=>disabled.has(i.id))}
function draft(o){return ["KEBAB & SUSHI HOUSE ORDER","Order: "+o.ref,"Branch: "+BRANCH,"Table: "+o.table,"",...o.items.map(i=>i.qty+" × "+i.name+(showSize(i.id,i.size)?" ("+i.size+")":"")+(i.sauce?" ["+sauceLabel(i.sauce,"en")+"]":"")+" — "+euro(i.price*i.qty)), "", "Estimated total: "+euro(o.total),"Payment: AT COUNTER (UNPAID)",o.loyalty?"Loyalty card: "+o.loyalty:"",o.notes?"Customer note (as entered): "+o.notes:"","Do not prepare until payment confirmed. Confirm final price at counter."].join("\n")}
function wa(o){return "https://wa.me/"+PHONE+"?text="+encodeURIComponent(draft(o))}
function displayOrder(){if(!order)return;$$("reference").textContent=order.ref;$$("receipt").textContent=[t("Order")+": "+order.ref,t("Table")+": "+order.table,"",...order.items.map(i=>i.qty+" × "+dish(i)+(showSize(i.id,i.size)?" ("+i.size+")":"")+(i.sauce?" ["+sauceLabel(i.sauce)+"]":"")+" — "+euro(i.price*i.qty)),"",t("Estimated total")+": "+euro(order.total),t("Payment: AT COUNTER (UNPAID)")].join("\n");$$("summary").classList.add("show");$$("send").href=wa(order);const accepted=order.status!=="pending",ready=order.status==="ready",done=order.status==="done",preparing=order.status==="preparing";
$$("orderBadge").textContent=t(done?"ORDER COMPLETED":ready?"READY FOR PICKUP":preparing?"PREPARING":accepted?"PAYMENT CONFIRMED • ORDER ACCEPTED":"AWAITING PAYMENT");$$("orderBadge").classList.toggle("accepted",accepted);$$("confirmationText").textContent=t(done?"Thank you! Your order is complete.":ready?"Your order is ready! Please collect it at the counter.":preparing?"The kitchen is preparing your food.":accepted?"Order received! Payment confirmed by staff. Your food is now being prepared.":"Show your order number at the counter. Staff will accept it after payment.");$$("waWarning").classList.toggle("hidden",accepted);$$("send").classList.toggle("hidden",accepted);$$("copy").classList.toggle("hidden",accepted);$$("receipt").classList.toggle("hidden",accepted);$$("orderBadge").setAttribute("role","status");$$("newOrder").disabled=!accepted}
async function refreshStock(quiet=false){try{let r=await fetch("/api/availability",{cache:"no-store"});if(!r.ok)throw Error();let j=await r.json();let old=[...disabled].join(","),wasReady=stockReady;disabled=new Set(j.disabled);stockReady=true;if(!wasReady||old!==[...disabled].join(",")){renderMenu();renderCart();if(!quiet&&[...cart.values()].some(i=>disabled.has(i.id)))toast(t("A cart item is sold out. Remove it to proceed."))}return true}catch{const wasReady=stockReady;stockReady=false;if(wasReady){renderMenu();renderCart()}if(!quiet)toast(t("Unable to check availability. Please try again."));return false}}
let requestKey=getStore("kh-request-key",null);
$$("checkout").onclick=async()=>{if(!cart.size||!tableIsMine()||order||trackingKey||submitting||!gateReady||!acceptingOrders)return;
const consent=waEnabled&&$$("waConsent").checked,phone=$$("waPhone").value.trim().replace(/[ ()-]/g,"");
if(consent&&!/^\+[1-9]\d{7,14}$/.test(phone)){toast(t("Enter a valid international WhatsApp number."));return}
submitting=true;$$("checkout").disabled=true;if(!await refreshStock()||[...cart.values()].some(i=>disabled.has(i.id))){submitting=false;renderCart();toast(t("Please check your cart before ordering."));return}
if(!requestKey){requestKey=randomKey();setStore("kh-request-key",requestKey)}
try{const r=await fetch("/api/orders",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({table:claim.table,holder,key:requestKey,items:[...cart.values()].map(i=>({id:i.id,size:i.size,qty:i.qty,...(i.sauce?{sauce:i.sauce}:{})})),notes:$$("notes").value.trim(),language:lang,loyalty:memberCode||null,wa_consent:consent,phone:consent?phone:null})});
if(!r.ok){const j=await r.json();if(r.status===409){toast(t(j.error==="Ordering is closed"?"Ordering is closed":"Table or items changed. Please check your table and cart."));await refreshOrderGate();await refreshTables();await refreshStock();}else toast(t("Order could not be submitted. Try again."));renderCart();return}
order=await r.json();order.key=requestKey;rememberTracking(order);requestKey=null;setStore("kh-request-key",null);displayOrder();renderCart();$$("summary").scrollIntoView({behavior:"smooth"});location.href=wa(order)}
catch{toast(t("Connection issue. Retry the same order."))}finally{submitting=false;renderCart()}};
async function refreshOrder(){
 const key=order?.key||trackingKey;
 if(!key||order?.status==="done")return;
 try{
  const r=await fetch("/api/orders/status?key="+encodeURIComponent(key),{cache:"no-store"});
  if(!r.ok){if(!order)$$("trackingNotice").textContent=t("Could not load your previous order. Retrying…");return}
  const next=await r.json();if(key!==trackingKey)return;$$("trackingNotice").hidden=true;
  const before=order?.status;
  if(!order||next.status!==order.status||next.whatsapp_status!==order.whatsapp_status||next.total!==order.total||JSON.stringify(next.items)!==JSON.stringify(order.items)||next.notes!==order.notes){order={...order,...next,key};rememberTracking(order);displayOrder();renderCart();if(before&&order.status==="accepted")toast(t("Order received! Payment confirmed by staff. Your food is now being prepared."));if(before&&order.status==="ready")toast(t("Your order is ready! Please collect it at the counter."))}
 }catch{if(!order)$$("trackingNotice").textContent=t("Could not load your previous order. Retrying…")}
}
$$("copy").onclick=async()=>{if(!order)return;try{await navigator.clipboard.writeText(draft(order));toast(t("WhatsApp message copied"))}catch{toast(t("Select and copy the message manually."))}};
$$("newOrder").onclick=()=>{order=null;trackingKey=null;$$("trackingNotice").hidden=true;setStore("kh-shared-order",null);setStore("kh-request-key",null);requestKey=null;cart.clear();$$("notes").value="";$$("summary").classList.remove("show");renderCart();renderMenu();window.scrollTo({top:0,behavior:"smooth"})};
$$("goCart").onclick=()=>$$("cart").scrollIntoView({behavior:"smooth"});$$("search").oninput=renderMenu;
refreshStock();setInterval(()=>{if(!document.hidden)refreshStock(true)},20000+Math.floor(Math.random()*5000));document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshStock(true)});
if(trackingKey){$$("trackingNotice").hidden=false;$$("trackingNotice").textContent=t("Loading your previous order…");refreshOrder()}else if(requestKey){fetch("/api/orders/status?key="+encodeURIComponent(requestKey),{cache:"no-store"}).then(async r=>{if(r.ok){order=await r.json();order.key=requestKey;rememberTracking(order);requestKey=null;setStore("kh-request-key",null);displayOrder();renderCart()}}).catch(()=>{})}
let memberCode=getStore("kh-loyalty-code",null),stampCount=null;
function applyLanguage(){document.documentElement.lang=lang;$$("lang").value=lang;for(const e of document.querySelectorAll("[data-t]"))e.textContent=t(e.dataset.t);for(const e of document.querySelectorAll("[data-placeholder]"))e.placeholder=t(e.dataset.placeholder);renderOrderGate();renderTables();renderTabs();renderMenu();renderCart();if(order)displayOrder();renderCard();if(trackingKey&&!order)$$("trackingNotice").textContent=t("Loading your previous order…")}
$$("lang").onchange=()=>{lang=$$("lang").value;setStore("kh-lang",lang);applyLanguage()};
function renderCard(){const has=Boolean(memberCode);$$("memberCard").classList.toggle("hidden",!has);$$("join").classList.toggle("hidden",has);$$("refreshCard").classList.toggle("hidden",!has);if(!has)return;$$("memberCode").textContent=memberCode;$$("stampCount").textContent=stampCount===null?"…":stampCount+" "+t("stamps")}
async function readCard(){if(!memberCode)return;try{const r=await fetch("/api/loyalty?code="+encodeURIComponent(memberCode),{cache:"no-store"});if(!r.ok)throw Error();stampCount=(await r.json()).stamps;renderCard()}catch{toast(t("Could not load loyalty card."))}}
$$("loyaltyBtn").onclick=()=>{$$("loyalty").showModal();renderCard();readCard()};$$("closeLoyalty").onclick=()=>$$("loyalty").close();$$("refreshCard").onclick=readCard;
$$("join").onclick=async()=>{$$("join").disabled=true;try{const r=await fetch("/api/loyalty",{method:"POST",headers:{"content-type":"application/json"},body:"{}"});if(!r.ok)throw Error();let j=await r.json();memberCode=j.code;stampCount=j.stamps;setStore("kh-loyalty-code",memberCode);renderCard()}catch{toast(t("Could not load loyalty card."))}finally{$$("join").disabled=false}};
applyLanguage();renderCard();readCard();

refreshTables();setInterval(()=>{if(!document.hidden)refreshTables()},12000+Math.floor(Math.random()*4000));setInterval(()=>{if(!document.hidden)refreshOrder()},5000);document.addEventListener("visibilitychange",()=>{if(!document.hidden){refreshOrder();refreshTables()}});

fetch("/api/whatsapp",{cache:"no-store"}).then(r=>r.ok?r.json():{}).then(c=>{waEnabled=c.enabled===true;$$("waOpt").hidden=!waEnabled}).catch(()=>{});$$("waConsent").onchange=()=>{$$("waPhoneField").hidden=!$$("waConsent").checked};

for(const [btn,dialog] of [["privacyBtn","privacyDialog"],["cookiesBtn","cookiesDialog"],["termsBtn","termsDialog"]]){$$(btn).onclick=()=> $$(dialog).showModal()}
for(const b of document.querySelectorAll("[data-close]"))b.onclick=()=> $$(b.dataset.close).close();
$$("storageNotice").hidden=getStore("kh-storage-notice",false);
$$("storageDismiss").onclick=()=>{setStore("kh-storage-notice",true);$$("storageNotice").hidden=true};
$$("clearDevice").onclick=()=>{if(!confirm(t("Clear saved data on this device?")))return;for(const k of Object.keys(localStorage))if(k.startsWith("kh-"))localStorage.removeItem(k);location.reload()};

function renderOrderGate(){const el=$$("orderGateNotice");el.textContent=t(!gateReady?"Checking whether ordering is open":acceptingOrders?"Ordering is open":"Ordering is closed. You can browse the menu, but new orders are paused.");el.style.background=acceptingOrders&&gateReady?"#deefdf":"#fff5e4";el.style.color=acceptingOrders&&gateReady?"#19553b":"#7a4d16";}
async function refreshOrderGate(){try{const r=await fetch("/api/order-state",{cache:"no-store"});if(!r.ok)throw Error();const v=await r.json();if(typeof v.open!=="boolean")throw Error();acceptingOrders=v.open;gateReady=true}catch{gateReady=false;acceptingOrders=false}renderOrderGate();renderTables();renderCart()}
refreshOrderGate();setInterval(()=>{if(!document.hidden)refreshOrderGate()},10000);document.addEventListener("visibilitychange",()=>{if(!document.hidden)refreshOrderGate()});
