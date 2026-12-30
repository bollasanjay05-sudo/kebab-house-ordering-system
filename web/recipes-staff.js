// Recipe configuration and deduction exception management.
let recipeRows=[],recipeStock=[],recipeLoaded=false,recipeDraft=[],recipeRevision=0;
function recipeQty(milli){return String(milli/1000)}
function recipeDescription(r){return r.name+" × "+r.qty+" ("+r.size+")"}
async function checkInventoryBeforePayment(o,method){
 try{
  const result=await jsonCall("/api/staff/recipe-preview?ref="+encodeURIComponent(o.ref));
  const warnings=[...(result.missing||[]).map(r=>"Recipe not configured: "+recipeDescription(r)),...(result.movements||[]).filter(m=>m.reason).map(m=>m.ingredient+": need "+recipeQty(m.required_milli)+" "+m.unit+" ("+m.reason.replaceAll("_"," ")+")")];
  const note=warnings.length?"\n\nInventory warning:\n"+warnings.slice(0,15).join("\n")+(warnings.length>15?"\n…more warnings":"")+"\nIf payment was already taken, confirm it and physically reconcile inventory.":"";
  if(confirm("Confirm "+euro(o.total)+" received by "+method+" for "+o.ref+"? Record in the fiscal POS first."+note))await mutate(o,"/api/staff/payment",{ref:o.ref,method,expected_total:o.total,expected_items:JSON.stringify(o.items)});
 }catch(e){
  if(confirm("Inventory pre-check unavailable. If payment has already been received in the fiscal POS, confirm it here and review inventory afterwards. Proceed?"))await mutate(o,"/api/staff/payment",{ref:o.ref,method,expected_total:o.total,expected_items:JSON.stringify(o.items)});
 }
}
function recipeSetVariants(){
 const id=Number($("recipeDish").value),m=allowedMenu.find(m=>m.id===id);$("recipeSize").replaceChildren();if(m)for(const v of sizes(m)){const opt=node("option",v.label);opt.value=v.label;$("recipeSize").append(opt)}recipeLoadDraft()
}
function recipeLoadDraft(){
 const id=Number($("recipeDish").value),size=$("recipeSize").value,record=recipeRows.find(r=>r.item_id===id&&r.size===size);
 recipeRevision=record?.revision||0;recipeDraft=(record?.components||[]).map(x=>({...x}));renderRecipeDraft()
}
function renderRecipeDraft(){
 const out=$("recipeLines");out.replaceChildren();if(!recipeDraft.length)out.append(node("p","No recipe configured. This variant will not deduct stock until a recipe is saved.","small"));
 for(const [index,c] of recipeDraft.entries()){
  const row=node("div",null,"inventory-entry muteline"),label=node("div");label.append(node("strong",c.name),node("div",c.unit+" per single item","small"));
  const qty=node("input");qty.type="number";qty.min=".001";qty.max="1000000";qty.step=".001";qty.value=recipeQty(c.milli);qty.setAttribute("aria-label",c.name+" amount per item");qty.oninput=()=>{const n=Number(qty.value),m=Math.round(n*1000);c.milli=qty.value&&qty.checkValidity()&&Number.isSafeInteger(m)?m:0};
  row.append(label,qty,button("Remove",()=>{recipeDraft.splice(index,1);renderRecipeDraft()},"danger"));out.append(row)
 }
 const ingredients=$("recipeIngredient"),old=ingredients.value;ingredients.replaceChildren();
 for(const stock of recipeStock.filter(x=>!recipeDraft.some(c=>c.name.toLowerCase()===x.name.toLowerCase()))){const opt=node("option",stock.name+" ("+stock.unit+")");opt.value=stock.name;ingredients.append(opt)}if([...ingredients.options].some(o=>o.value===old))ingredients.value=old;
 $("recipeAdd").disabled=!ingredients.options.length;
}
async function loadRecipes(){
 try{const [r,i]=await Promise.all([jsonCall("/api/staff/recipes"),jsonCall("/api/staff/inventory")]);recipeRows=r.recipes;recipeStock=i.items;
  if(!recipeLoaded){recipeLoaded=true;for(const m of allowedMenu.filter(m=>!m.counterOnly&&m.orderable!==false&&m.priceConfirmed!==false)){const option=node("option",m.name);option.value=m.id;$("recipeDish").append(option)}recipeSetVariants()}else recipeLoadDraft();
  $("recipeStatus").textContent=recipeRows.filter(r=>r.components.length).length+" configured item variants. Stock units must match exactly.";
 }catch(e){$("recipeStatus").textContent=e.message}
}
async function refreshRecipeExceptions(){
 try{const j=await jsonCall("/api/staff/recipe-exceptions"),el=$("recipeExceptionList");el.replaceChildren();if(!j.exceptions.length)el.append(node("p","No unresolved recipe-deduction exceptions.","small"));
 for(const x of j.exceptions){const card=node("article",null,"order");card.append(node("strong",x.ref),node("p",new Date(x.paid_at).toLocaleString("en-GB",{timeZone:"Europe/Riga"}),"small"));
  const list=node("ul");for(const m of x.missing)list.append(node("li","Not configured: "+recipeDescription(m)));for(const m of x.movements)list.append(node("li",m.ingredient+": "+recipeQty(m.required_milli)+" "+m.unit+" — "+(m.applied?"deducted":m.reason.replaceAll("_"," ")+", not deducted")));card.append(list);
  card.append(button("Mark physically reconciled",async()=>{const reason=prompt("After checking and correcting actual inventory counts, explain how the discrepancy was reconciled. This does not deduct stock again.");if(!reason?.trim())return;try{await jsonCall("/api/staff/recipe-reconcile",{ref:x.ref,reason});status("Inventory exception reconciled.");refreshRecipeExceptions()}catch(e){status(e.message)}},"secondary"));el.append(card)}
 if(j.more)el.append(node("p","More unresolved entries exist. Reconcile shown entries to reveal older entries.","small"));
 }catch(e){$("recipeExceptionList").textContent=e.message}
}
if(!kitchen){
 $("recipePanel").classList.remove("hidden");
 $("recipeDish").onchange=recipeSetVariants;$("recipeSize").onchange=recipeLoadDraft;
 $("recipeAdd").onclick=()=>{const stock=recipeStock.find(x=>x.name===$("recipeIngredient").value);if(!stock)return;recipeDraft.push({name:stock.name,unit:stock.unit,milli:0});renderRecipeDraft()};
 $("recipeSave").onclick=async()=>{if(recipeDraft.some(c=>!c.milli))return $("recipeStatus").textContent="Enter measured quantities for every ingredient.";if(!recipeDraft.length&&!confirm("Disable recipe deduction for this item size? Future paid orders will be flagged as unconfigured."))return;
  try{await jsonCall("/api/staff/recipes",{item_id:Number($("recipeDish").value),size:$("recipeSize").value,expected_revision:recipeRevision,components:recipeDraft});await loadRecipes();$("recipeStatus").textContent="Recipe saved for future paid orders."}catch(e){$("recipeStatus").textContent=e.message+" — refresh before retrying."}
 };
 $("recipeReload").onclick=()=>{if(confirm("Reload and discard unsaved recipe changes?"))loadRecipes();refreshRecipeExceptions()};loadRecipes();refreshRecipeExceptions();setInterval(refreshRecipeExceptions,30000)
}
