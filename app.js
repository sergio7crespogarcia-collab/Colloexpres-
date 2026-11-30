
const $ = (id) => document.getElementById(id);
const BASKET_STORAGE_KEY = "colloexpres-shopping-list-v1";

const RECIPE_STORAGE_KEY = "colloexpres-saved-recipes-v1";
function loadSavedRecipes(){
  try {
    const data=JSON.parse(localStorage.getItem(RECIPE_STORAGE_KEY)||"[]");
    return Array.isArray(data)?data.filter(x=>x&&typeof x.title==="string").slice(0,300):[];
  } catch(_){return [];}
}
function persistSavedRecipes(recipes){
  try{localStorage.setItem(RECIPE_STORAGE_KEY,JSON.stringify(recipes));return true;}catch(_){return false;}
}
function saveRecipeEntry(recipe){
  const recipes=loadSavedRecipes();
  const title=String(recipe.title||"").trim().slice(0,160);
  if(!title)return {ok:false,message:"Escribe el nombre de la receta."};
  const existing=recipes.find(x=>x.title.toLocaleLowerCase("es")===title.toLocaleLowerCase("es"));
  if(existing){
    existing.notes=recipe.notes||existing.notes||"";
    existing.ingredients=recipe.ingredients||existing.ingredients||"";
    existing.steps=recipe.steps||existing.steps||"";
    existing.category=recipe.category||existing.category||"Otras";
    existing.source=recipe.source||existing.source||"Guardada desde COLLOEXPRES";
    existing.updatedAt=new Date().toISOString();
    return persistSavedRecipes(recipes)?{ok:true,duplicate:true}:{ok:false,message:"No hay espacio disponible para guardar."};
  }
  recipes.unshift({id:crypto.randomUUID?.()||String(Date.now()),title,category:recipe.category||"Otras",ingredients:recipe.ingredients||"",steps:recipe.steps||"",notes:recipe.notes||"",source:recipe.source||"Guardada desde COLLOEXPRES",favorite:false,rating:0,createdAt:new Date().toISOString()});
  return persistSavedRecipes(recipes)?{ok:true}:{ok:false,message:"No se pudo guardar. Revisa el espacio disponible del dispositivo."};
}
function makeSaveRecipeButton(title,source,notes){
  const button=document.createElement("button");button.type="button";button.className="recipe-save-btn";button.textContent="♡ Guardar receta";
  button.addEventListener("click",()=>{
    const result=saveRecipeEntry({title,source,notes});
    button.textContent=result.ok?(result.duplicate?"✓ Ya estaba guardada":"♥ Receta guardada"):"No se pudo guardar";
    button.disabled=Boolean(result.ok);
    window.dispatchEvent(new CustomEvent("colloexpres:recipes-updated"));
  });
  return button;
}

function loadBasket(){
  try {
    const saved = JSON.parse(localStorage.getItem(BASKET_STORAGE_KEY) || "[]");
    if (!Array.isArray(saved)) return [];
    return saved.filter(item => item && typeof item.name === 'string').slice(0, 500).map((item, index) => ({
      id: typeof item.id === "string" ? item.id : "saved-" + index,
      name: item.name.slice(0, 240),
      done: Boolean(item.done)
    }));
  } catch (_) { return []; }
}
let items = loadBasket();
function addItem(value){
  const name=value.trim();
  if(!name) return;
  items.push({id:crypto.randomUUID?.() || String(Date.now()+Math.random()),name,done:false});
  $("productInput").value="";
  render();
}
function render(){
  try { localStorage.setItem(BASKET_STORAGE_KEY, JSON.stringify(items)); } catch (_) {}
  $("itemCount").textContent=items.length;
  renderOnlineBasket();
  const list=$("shoppingList");
  list.innerHTML="";
  if(!items.length){list.innerHTML='<li class="empty-state">Tu lista está vacía. Añade el primer producto para empezar.</li>';return;}
  items.forEach(item=>{
    const li=document.createElement("li");
    const check=document.createElement("input");check.type="checkbox";check.className="item-check";check.checked=item.done;
    check.addEventListener("change",()=>{item.done=check.checked;render();});
    const name=document.createElement("span");name.className="item-name"+(item.done?" done":"");name.textContent=item.name;
    const remove=document.createElement("button");remove.className="remove";remove.textContent="×";remove.setAttribute("aria-label","Eliminar "+item.name);
    remove.addEventListener("click",()=>{items=items.filter(x=>x.id!==item.id);render();});
    li.append(check,name,remove);list.append(li);
  });
}
function getSavedPostalCode(){try{return localStorage.getItem("colloexpres-postal-code")||"";}catch(_){return "";}}
function setPostalCodeStatus(message){const el=$("postalCodeStatus");if(el)el.textContent=message;}
function renderPriceResults(data){
 const root=$("storeResults");root.innerHTML="";
 (data.stores||[]).forEach((store,index)=>{
  const card=document.createElement("details");card.className="store-card";card.open=false;
  const heading=document.createElement("summary");heading.className="store-summary";
  const title=document.createElement("strong");title.className="store-name";title.textContent=store.name;
  const hasReferencePrices=(store.products||[]).some(product=>product.price!==null&&product.price_scope==="online_reference");
  const total=document.createElement("span");total.className="store-price";total.textContent=store.priced_count===0?"Total no disponible":(hasReferencePrices?"Total online de referencia: ":"Total local: ")+new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"}).format(store.total);
  const count=document.createElement("small");count.className="store-meta";count.textContent=store.priced_count+" de "+store.products.length+" productos con precio · "+store.missing_count+" sin precio";
  heading.append(title,total,count);card.append(heading);
  const location=document.createElement("div");location.className="store-meta";location.textContent=[store.address,typeof store.distance_km==="number"?"A "+store.distance_km+" km":"Distancia no verificada"].filter(Boolean).join(" · ");card.append(location);
  const list=document.createElement("ul");list.className="store-product-list";
  (store.products||[]).forEach(product=>{
   const li=document.createElement("li"),info=document.createElement("span");
   const brandLabel=product.brand?"Marca: "+product.brand:"Marca no identificada";
   info.textContent=product.requested_product+" · "+brandLabel+": "+(product.price===null?"Precio no localizado":new Intl.NumberFormat("es-ES",{style:"currency",currency:"EUR"}).format(product.price))+(product.unit?" · "+product.unit:"")+(product.offer?" · Oferta":"")+(product.price!==null&&product.price_scope==="online_reference"?" · Precio online de referencia; no confirmado en tienda local":"")+(product.published_at?" · Publicado/actualizado: "+product.published_at:" · Fecha de publicación no indicada");
   li.append(info);
   if(product.source_url){const a=document.createElement("a");a.href=product.source_url;a.target="_blank";a.rel="noopener noreferrer";a.textContent="Fuente: "+(product.source_title||"ver precio");li.append(a);}
   if(product.notes){const note=document.createElement("small");note.textContent=product.notes;li.append(note);}list.append(li);
  });
  card.append(list);root.append(card);
 });
 $("savingCard").textContent="Código postal "+data.postalCode+" · Radio: "+(data.radiusKm||20)+" km · Consulta: "+new Date(data.checkedAt).toLocaleString("es-ES",{dateStyle:"short",timeStyle:"short"})+". El total suma solo los precios encontrados.";
 const foot=document.querySelector(".result-foot");if(foot)foot.textContent=data.disclaimer||"Comprueba el precio y la disponibilidad en la tienda antes de comprar.";
}
async function compare(){
 const pendingItems=items.filter(item=>!item.done);
 if(!pendingItems.length){$("savingCard").textContent="Añade productos pendientes a tu cesta para comparar.";$("results").classList.remove("hidden");return;}
 const postalCode=$("postalCodeInput")?.value.trim()||getSavedPostalCode();
 if(!/^\d{5}$/.test(postalCode)){setPostalCodeStatus("Introduce un código postal español de 5 cifras antes de comparar.");$("postalCodeInput")?.focus();return;}
 const stores=["DIA","Gadis","Familia","Eroski","Mercadona","Carrefour","Lidl","Aldi","Alcampo","Amazon"];
 const radiusKm=Number($("searchRadius")?.value)||20;
 const button=$("compareBtn"),original=button.textContent;button.disabled=true;button.textContent="Pepa está buscando precios…";
 $("storeResults").innerHTML='<p class="helper-status">Buscando precios publicados en Internet. Puede tardar un poco…</p>';
 $("savingCard").textContent="Los productos sin precio verificable no se sumarán al total.";
 $("results").classList.remove("hidden");$("results").scrollIntoView({behavior:"smooth",block:"start"});
 try{
  const response=await fetch("/api/compare-prices",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({postalCode,radiusKm,products:pendingItems.map(x=>({name:x.name})),stores})});
  const data=await response.json();if(!response.ok)throw new Error(data.error||"No se pudo comparar la cesta.");renderPriceResults(data);
 }catch(error){$("storeResults").textContent=error.message;$("savingCard").textContent="No se han mostrado precios estimados ni inventados.";}
 finally{button.disabled=false;button.textContent=original;}
}
const postalInput=$("postalCodeInput");
if(postalInput){postalInput.value=getSavedPostalCode();$("savePostalCodeBtn").addEventListener("click",()=>{const value=postalInput.value.trim();if(!/^\d{5}$/.test(value)){setPostalCodeStatus("Escribe un código postal español válido de 5 cifras.");postalInput.focus();return;}try{localStorage.setItem("colloexpres-postal-code",value);}catch(_){}setPostalCodeStatus("Código postal "+value+" guardado en este dispositivo.");});}
$("addBtn").addEventListener("click",()=>addItem($("productInput").value));
$("productInput").addEventListener("keydown",e=>{if(e.key==="Enter")addItem($("productInput").value);});
document.querySelectorAll("[data-item]").forEach(b=>b.addEventListener("click",()=>addItem(b.dataset.item)));
$("clearBtn").addEventListener("click",()=>{items=[];render();$("results").classList.add("hidden");});
$("compareBtn").addEventListener("click",compare);
const onlineStoreSelect=$("onlineStoreSelect");
const onlineBasketTools=$("onlineBasketTools");
const onlineStoreSearch={
 "Amazon":{domain:"amazon.es",url:q=>"https://www.amazon.es/s?k="+encodeURIComponent(q)},
 "Mercadona":{domain:"mercadona.es"},"Carrefour":{domain:"carrefour.es"},
 "DIA":{domain:"dia.es"},"Eroski":{domain:"eroski.es"},"Alcampo":{domain:"alcampo.es"},
 "Gadis":{domain:"gadisline.com"},"Familia":{domain:"familiaonline.es"},
 "Lidl":{domain:"lidl.es"},"ALDI":{domain:"aldi.es"},"Auchan":{domain:"auchan.pt"},
 "Continente":{domain:"continente.pt"}
};
function onlineSearchUrl(store,product){
 const config=onlineStoreSearch[store];if(!config)return "#";
 return config.url?config.url(product):"https://www.google.com/search?q="+encodeURIComponent("site:"+config.domain+" "+product);
}
function renderOnlineBasket(){
 if(!onlineBasketTools)return;
 const pending=items.filter(item=>!item.done),store=onlineStoreSelect?.value||"Amazon";
 onlineBasketTools.innerHTML="";
 if(!pending.length){const p=document.createElement("p");p.className="helper-status";p.textContent="Añade productos pendientes a «Mi lista» para preparar la compra en "+store+".";onlineBasketTools.append(p);return;}
 const heading=document.createElement("div");heading.className="online-basket-heading";
 const title=document.createElement("strong");title.textContent=pending.length+" productos pendientes para "+store;
 const copy=document.createElement("button");copy.type="button";copy.className="text-button";copy.textContent="Copiar productos";
 copy.addEventListener("click",()=>copyOnlineList());
 heading.append(title,copy);onlineBasketTools.append(heading);
 const list=document.createElement("ul");list.className="online-product-list";
 pending.forEach(item=>{
  const li=document.createElement("li"),name=document.createElement("span");name.textContent=item.name;
  const link=document.createElement("a");link.href=onlineSearchUrl(store,item.name);link.target="_blank";link.rel="noopener noreferrer";link.textContent="Buscar en "+store+" ↗";
  li.append(name,link);list.append(li);
 });
 onlineBasketTools.append(list);
 const note=document.createElement("p");note.className="helper-status";note.textContent="La lista se copia para pegarla en la tienda elegida. Debajo tienes un enlace de búsqueda por producto; revisa cada resultado y añádelo al carrito. Las tiendas no permiten importar automáticamente esta lista desde COLLOEXPRES.";
 onlineBasketTools.append(note);
}
function copyOnlineList(){
 const pending=items.filter(item=>!item.done);
 if(!pending.length)return;
 const store=onlineStoreSelect?.value||"Amazon";
 const content="Compra en "+store+"\n"+pending.map(item=>"• "+item.name).join("\n");
 if(navigator.clipboard?.writeText){navigator.clipboard.writeText(content).then(()=>{const button=$("copyOnlineListBtn");if(button){const old=button.textContent;button.textContent="Lista copiada";setTimeout(()=>button.textContent=old,1800);}}).catch(()=>{window.prompt("Copia tu lista:",content);});}
 else window.prompt("Copia tu lista:",content);
}
onlineStoreSelect?.addEventListener("change",renderOnlineBasket);
document.querySelectorAll("[data-store-select]").forEach(button=>button.addEventListener("click",()=>{const store=button.dataset.storeSelect;if(onlineStoreSelect)onlineStoreSelect.value=store;renderOnlineBasket();copyOnlineList();onlineBasketTools?.scrollIntoView({behavior:"smooth",block:"nearest"});}));
$("copyOnlineListBtn")?.addEventListener("click",copyOnlineList);


$("aiBtn").addEventListener("click", async () => {
  const prompt = $("aiPrompt").value.trim();
  const status = $("aiStatus");
  const button = $("aiBtn");
  if (!prompt) { status.textContent = "Escribe qué necesitas comprar."; $("aiPrompt").focus(); return; }
  button.disabled = true;
  status.textContent = "La IA está organizando tu lista…";
  try {
    const response = await fetch("/api/interpret-list", {
      method: "POST", headers: {"Content-Type":"application/json"},
      body: JSON.stringify({prompt})
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "No se pudo conectar con la IA.");
    const products = Array.isArray(data.items) ? data.items : [];
    if (!products.length) throw new Error("La IA no encontró productos. Prueba a describir la compra con más detalle.");
    products.forEach(item => {
      const name = typeof item === "string" ? item : [item.quantity, item.name, item.size].filter(Boolean).join(" ").trim();
      if (name) items.push({id: crypto.randomUUID?.() || String(Date.now()+Math.random()), name, done:false});
    });
    render();
    status.textContent = (data.summary || "Lista organizada por IA.") + " Se han añadido " + products.length + " productos.";
    $("aiPrompt").value = "";
  } catch (error) {
    status.textContent = error.message + " Comprueba que el servidor y la clave API estén configurados.";
  } finally {
    button.disabled = false;
  }
});
if("serviceWorker" in navigator) window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js",{updateViaCache:"none"}).then(reg=>reg.update()).catch(()=>{}));
render();

$("menuBtn").addEventListener("click", async () => {
  const button=$("menuBtn"), status=$("menuStatus"), output=$("menuResults");
  const proteins=Array.from(document.querySelectorAll('input[name="menuProtein"]:checked')).map(input=>input.value);
  const preferences=[
    "Tipo de alimentación: "+$("menuDiet").value,
    "Verduras: "+$("menuVegetables").value,
    "Proteínas preferidas: "+(proteins.length?proteins.join(", "):"sin preferencia especial"),
    "Alergias o intolerancias declaradas: "+($("menuAllergies").value.trim()||"ninguna indicada"),
    "Alimentos que no quiere: "+($("menuAvoid").value.trim()||"ninguno indicado")
  ].join(". ");
  const prompt=[$("menuPrompt").value.trim(),preferences].filter(Boolean).join(". ");
  if(!prompt){status.textContent="Indica cuántas personas y tus preferencias.";return;}
  button.disabled=true;status.textContent="Preparando tu menú semanal…";output.classList.add("hidden");output.innerHTML="";
  try{
    const response=await fetch("/api/generate-menu",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt})});
    const data=await response.json();if(!response.ok)throw new Error(data.error||"No se pudo crear el menú.");
    const heading=document.createElement("p");heading.className="menu-summary";heading.textContent=data.summary||"Tu menú semanal";output.append(heading);
    (data.days||[]).forEach((day,index)=>{
      const card=document.createElement("article");card.className="day-card";
      const h=document.createElement("h4");h.textContent=day.day||("Día "+(index+1));
      const calorieText=value=>Number.isInteger(value)?" · ≈ "+value+" kcal/ración":" · Calorías no disponibles";
      const lunch=document.createElement("p");lunch.className="day-lunch";lunch.textContent="Comida: "+(day.lunch||"Por definir")+calorieText(day.lunch_kcal);
      const dinner=document.createElement("p");dinner.className="day-dinner";dinner.textContent="Cena: "+(day.dinner||"Por definir")+calorieText(day.dinner_kcal);
      const daily=document.createElement("p");daily.className="day-calories";
      const updateDailyCalories=()=>{day.daily_kcal=Number.isInteger(day.lunch_kcal)&&Number.isInteger(day.dinner_kcal)?day.lunch_kcal+day.dinner_kcal:null;daily.textContent=day.daily_kcal===null?"Subtotal comida + cena: estimación no disponible":"Subtotal comida + cena: ≈ "+day.daily_kcal+" kcal/persona";};
      updateDailyCalories();
      const edit=document.createElement("button");edit.type="button";edit.className="day-edit-btn";edit.textContent="✏️ Modificar este día";
      const editor=document.createElement("div");editor.className="day-editor hidden";
      const lunchLabel=document.createElement("label");lunchLabel.textContent="Comida";
      const lunchInput=document.createElement("input");lunchInput.type="text";lunchInput.value=day.lunch||"";lunchInput.maxLength=180;
      const dinnerLabel=document.createElement("label");dinnerLabel.textContent="Cena";
      const dinnerInput=document.createElement("input");dinnerInput.type="text";dinnerInput.value=day.dinner||"";dinnerInput.maxLength=180;
      const save=document.createElement("button");save.type="button";save.className="primary-btn day-save-btn";save.textContent="Guardar cambios";
      const cancel=document.createElement("button");cancel.type="button";cancel.className="text-button day-cancel-btn";cancel.textContent="Cancelar";
      editor.append(lunchLabel,lunchInput,dinnerLabel,dinnerInput,save,cancel);
      edit.addEventListener("click",()=>{lunchInput.value=day.lunch||"";dinnerInput.value=day.dinner||"";editor.classList.remove("hidden");edit.classList.add("hidden");});
      save.addEventListener("click",()=>{
        const nextLunch=lunchInput.value.trim()||"Por definir",nextDinner=dinnerInput.value.trim()||"Por definir";
        if(nextLunch!==(day.lunch||"Por definir"))day.lunch_kcal=null;
        if(nextDinner!==(day.dinner||"Por definir"))day.dinner_kcal=null;
        day.lunch=nextLunch;day.dinner=nextDinner;
        lunch.textContent="Comida: "+nextLunch+calorieText(day.lunch_kcal);
        dinner.textContent="Cena: "+nextDinner+calorieText(day.dinner_kcal);
        updateDailyCalories();editor.classList.add("hidden");edit.classList.remove("hidden");
      });
      cancel.addEventListener("click",()=>{editor.classList.add("hidden");edit.classList.remove("hidden");});
      const replaceDay=document.createElement("button");replaceDay.type="button";replaceDay.className="day-replace-btn";replaceDay.textContent="🔄 Proponer otro menú para este día";
      replaceDay.addEventListener("click",async()=>{
        const original=replaceDay.textContent;replaceDay.disabled=true;replaceDay.textContent="Preparando otra propuesta…";
        try{
          const avoid=(data.days||[]).flatMap((d,i)=>i===index?[]:[d.lunch,d.dinner]).filter(Boolean);
          const replacementPrompt=prompt+"\\n\\nIMPORTANTE: necesito una alternativa NUEVA para "+(day.day||"este día")+". Propón platos distintos de los actuales: "+JSON.stringify([day.lunch,day.dinner])+". Evita también repetir, si es posible, estos platos del resto de la semana: "+JSON.stringify(avoid)+". Devuelve una semana con alternativas variadas; usaré únicamente los platos del día "+(day.day||"solicitado")+". Respeta todas las alergias, intolerancias y preferencias anteriores.";
          const response=await fetch("/api/generate-menu",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt:replacementPrompt})});
          const replacementData=await response.json();if(!response.ok)throw new Error(replacementData.error||"No se pudo proponer otro menú.");
          const candidate=(replacementData.days||[]).find(d=>d.day===day.day)||(replacementData.days||[])[index];
          if(!candidate||!candidate.lunch||!candidate.dinner)throw new Error("No se recibió una alternativa completa para este día.");
          if(candidate.lunch===day.lunch&&candidate.dinner===day.dinner)throw new Error("La propuesta ha salido igual. Pulsa de nuevo para pedir otra diferente.");
          day.lunch=candidate.lunch;day.lunch_kcal=candidate.lunch_kcal;
          day.dinner=candidate.dinner;day.dinner_kcal=candidate.dinner_kcal;
          lunch.textContent="Comida: "+day.lunch+calorieText(day.lunch_kcal);
          dinner.textContent="Cena: "+day.dinner+calorieText(day.dinner_kcal);
          updateDailyCalories();
          status.textContent="Nueva propuesta para "+(day.day||"este día")+". Revisa los platos y sus ingredientes antes de añadirlos a la compra.";
          window.dispatchEvent(new CustomEvent("colloexpres:menu-created",{detail:{days:Array.isArray(data.days)?data.days:[]}}));
        }catch(error){status.textContent=error.message;}
        finally{replaceDay.disabled=false;replaceDay.textContent=original;}
      });
      const saveMeal=document.createElement("div");saveMeal.className="recipe-meal-save-actions";
      saveMeal.append(makeSaveRecipeButton(day.lunch||"Comida de "+(day.day||"menú"),"Menú semanal","Plato guardado desde "+(day.day||"el menú semanal")+". Calorías estimadas: "+(day.lunch_kcal??"no indicadas")+" kcal por ración."));
      saveMeal.append(makeSaveRecipeButton(day.dinner||"Cena de "+(day.day||"menú"),"Menú semanal","Plato guardado desde "+(day.day||"el menú semanal")+". Calorías estimadas: "+(day.dinner_kcal??"no indicadas")+" kcal por ración."));
      card.append(h,lunch,dinner,daily,saveMeal,edit,replaceDay,editor);output.append(card);
    });
    const listTitle=document.createElement("h4");listTitle.textContent="Lista de ingredientes";output.append(listTitle);
    const ul=document.createElement("ul");
    (data.shopping_list||[]).forEach(product=>{
      const li=document.createElement("li");li.textContent=[product.quantity,product.name].filter(Boolean).join(" ");ul.append(li);
    });
    output.append(ul);
    const add=document.createElement("button");add.className="primary-btn";add.textContent="Añadir ingredientes a mi lista";
    add.addEventListener("click",()=>{(data.shopping_list||[]).forEach(product=>{const name=[product.quantity,product.name].filter(Boolean).join(" ");if(name)items.push({id:crypto.randomUUID?.()||String(Date.now()+Math.random()),name,done:false});});render();status.textContent="Ingredientes añadidos a Mi lista.";});
    output.append(add);output.classList.remove("hidden");status.textContent="Menú creado. Revísalo y ajusta cantidades según tu hogar.";
    window.dispatchEvent(new CustomEvent("colloexpres:menu-created",{detail:{days:Array.isArray(data.days)?data.days:[]}}));
  }catch(error){status.textContent=error.message;}
  finally{button.disabled=false;}
});


/* Book-style navigation: each section is a separate page */
(function setupBookNavigation(){
  const main=document.querySelector("main");
  const home=document.getElementById("inicio");
  const hero=document.querySelector(".hero");
  const workspace=document.querySelector(".workspace");
  if(!main||!home||!workspace)return;
  const add=workspace.querySelector(".add-panel");
  const ai=workspace.querySelector(".ai-panel");
  const menu=workspace.querySelector(".menu-panel");
  const retailers=workspace.querySelector(".retailers-panel");
  const retailerCompareButton=document.createElement("button");
  retailerCompareButton.type="button";retailerCompareButton.className="primary-btn retailer-compare-btn";
  retailerCompareButton.textContent="Comparar mi cesta en estas tiendas →";
  retailerCompareButton.addEventListener("click",()=>{compare();});
  retailers.append(retailerCompareButton);
  const list=workspace.querySelector(".list-area");
  const compareRow=workspace.querySelector(".compare-row");
  const results=document.getElementById("results");
  const page=(title,subtitle)=>{const el=document.createElement("section");el.className="book-page";el.innerHTML='<header class="book-page-heading"><span class="book-kicker">COLLOEXPRES</span><h2>'+title+'</h2><p>'+subtitle+'</p></header>';return el;};
  const weekly=page("Menú semanal","Planifica comidas y cenas para toda la semana.");
  const basket=page("Cesta de la compra","Añade productos y organiza tu lista.");
  const menuPage=page("Hacer menú","Crea ideas de comidas con ayuda de la IA.");
  const comparePage=page("Comparación de supermercados","DIA · Eroski · Gadis · Familia y más.");
  const flyersPage=page("Folletos y ofertas","Consulta los catálogos vigentes de supermercados en Vigo y alrededores.");
  const onlinePage=page("Compra online","Elige una tienda para preparar tu lista de la compra.");
  const utensilsPage=page("Utensilios recomendados","Un ganador por categoría, contrastado con cocineros, pruebas y foros.");
  utensilsPage.insertAdjacentHTML("beforeend", `
    <section class="utensils-panel">
      <div class="utensils-intro"><span>🏆</span><div><h3>Un producto recomendado por categoría</h3><p>Priorizamos utilidad, durabilidad, facilidad de limpieza y consenso. No existe un ganador objetivo de todo Internet: mostramos la mejor elección editorial encontrada y explicamos sus límites.</p></div></div>
      <p class="utensils-updated">Primera revisión: 29/11/2026 · España. Precio y stock pueden variar.</p>
      <div class="utensils-grid">
        <article class="utensil-card"><span class="utensil-category">CUCHILLOS</span><img class="utensil-photo" src="https://a.allegroimg.com/original/114f26/bbe6dd3f498ab932ae8b656af0ae/Victorinox-5-2063-20-noz-Szefa-Kuchni-ostrze-20-cm-Fibrox" alt="Cuchillo de chef Victorinox Fibrox 20 cm" loading="lazy" decoding="async"><h3>Victorinox Fibrox Pro · chef 20 cm</h3><p class="utensil-verdict">Elección principal</p><p>Ligero, buen agarre y fácil de mantener; muy buena compra para uso diario.</p><p><strong>Por qué:</strong> destaca en comparativas de cuchillos por rendimiento y relación calidad-precio.</p><a class="utensil-buy" href="https://www.amazon.es/s?k=Victorinox+Fibrox+Pro+cuchillo+chef+20+cm" target="_blank" rel="noopener noreferrer">Dónde comprar · Amazon España ↗</a><a class="utensil-source" href="https://www.culturera.com/es/stories/mejor-primer-cuchillo-de-chef" target="_blank" rel="noopener noreferrer">Ver comparativa ↗</a><div class="utensil-options"><strong>Otras opciones</strong><p><b>Económico:</b> Arcos Universal 20 cm · <a href="https://www.amazon.es/s?k=Arcos+Universal+cuchillo+chef+20+cm" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Calidad-precio:</b> Victorinox Fibrox Pro · <a href="https://www.amazon.es/s?k=Victorinox+Fibrox+Pro+20+cm" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Premium:</b> Wüsthof Classic 20 cm · <a href="https://www.amazon.es/s?k=Wusthof+Classic+20+cm" target="_blank" rel="noopener noreferrer">buscar ↗</a></p></div></article>
        <article class="utensil-card"><span class="utensil-category">SARTENES</span><img class="utensil-photo" src="https://media2.debuyer.com/64223-thickbox_default/poele-en-acier-mineral-b.jpg" alt="Sartén De Buyer Mineral B 28 cm" loading="lazy" decoding="async"><h3>De Buyer Mineral B · hierro/acero al carbono</h3><p class="utensil-verdict">Elección principal para dorar</p><p>Robusta y duradera si se cura y seca correctamente. Necesita mantenimiento y no sustituye a una antiadherente para todos los usos.</p><p><strong>Por qué:</strong> chefs profesionales destacan hierro y acero al carbono para sellar y dorar.</p><a class="utensil-buy" href="https://www.amazon.es/s?k=De+Buyer+Mineral+B+sarten+28+cm" target="_blank" rel="noopener noreferrer">Dónde comprar · Amazon España ↗</a><a class="utensil-source" href="https://www.youtube.com/watch?v=pRR6OuEGOsQ" target="_blank" rel="noopener noreferrer">Ver recomendaciones de chefs ↗</a><div class="utensil-options"><strong>Otras opciones</strong><p><b>Económica:</b> ProCook Professional Bi-Ply · <a href="https://www.google.com/search?q=ProCook+Professional+Bi-Ply+sarten+comprar+Espa%C3%B1a" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Calidad-precio:</b> Zwilling Pro acero inoxidable · <a href="https://www.google.com/search?q=Zwilling+Pro+sarten+comprar+Espa%C3%B1a" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Premium:</b> Le Creuset acero inoxidable · <a href="https://www.google.com/search?q=Le+Creuset+sarten+inox+comprar+Espa%C3%B1a" target="_blank" rel="noopener noreferrer">buscar ↗</a></p></div></article>
        <article class="utensil-card"><span class="utensil-category">COMPLEMENTOS INTERESANTES</span><img class="utensil-photo" src="https://media.falabella.com/falabellaPE/119643607_01/public" alt="Organizador de utensilios de cocina" loading="lazy" decoding="async"><h3>Accesorios útiles para cocinar</h3><p class="utensil-verdict">Ideas prácticas que ahorran tiempo</p><p>Una selección de pequeños accesorios ingeniosos que pueden facilitar tareas concretas: moldes, prensadores, dispensadores, cortadores y herramientas multiuso. Elige según el uso real y la facilidad de limpieza.</p><p><strong>Nota:</strong> No hay un único complemento ganador para todos: conviene valorar utilidad, durabilidad, espacio que ocupa y si se puede lavar fácilmente.</p><a class="utensil-buy" href="https://www.google.com/search?q=accesorios+de+cocina+ingeniosos+comprar+Espa%C3%B1a" target="_blank" rel="noopener noreferrer">Dónde encontrar complementos ↗</a><a class="utensil-source" href="https://www.amazon.es/s?k=complementos+interesantes+cocina" target="_blank" rel="noopener noreferrer">Ver opiniones y alternativas ↗</a><div class="utensil-options"><strong>Otras opciones</strong><p><b>Económica:</b> manga pastelera resistente · <a href="https://www.amazon.es/s?k=manga+pastelera+reutilizable+croquetas" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Calidad-precio:</b> molde manual para croquetas · <a href="https://www.amazon.es/s?k=molde+manual+croquetas" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Más rápida:</b> máquina extrusora de croquetas · <a href="https://www.amazon.es/s?k=maquina+extrusora+croquetas" target="_blank" rel="noopener noreferrer">buscar ↗</a></p></div></article>
        <article class="utensil-card"><span class="utensil-category">PELADORES</span><img class="utensil-photo" src="https://www.thekitchenwhisk.ie/contentfiles/productImages/Large/YPeel.jpg" alt="Pelador OXO Good Grips Y" loading="lazy" decoding="async"><h3>OXO Good Grips · pelador Y</h3><p class="utensil-verdict">Mejor compra sencilla</p><p>Mango cómodo y hoja giratoria para patatas, zanahorias y verduras.</p><p><strong>Por qué:</strong> valoraciones altas y presencia habitual en recomendaciones de cocina.</p><a class="utensil-buy" href="https://www.amazon.es/s?k=OXO+Good+Grips+pelador+Y" target="_blank" rel="noopener noreferrer">Dónde comprar · Amazon España ↗</a><div class="utensil-options"><strong>Otras opciones</strong><p><b>Económico:</b> pelador básico de acero inoxidable · <a href="https://www.amazon.es/s?k=pelador+acero+inoxidable+cocina" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Calidad-precio:</b> OXO Good Grips Y · <a href="https://www.amazon.es/s?k=OXO+Good+Grips+pelador+Y" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Premium:</b> Kuhn Rikon Original · <a href="https://www.amazon.es/s?k=Kuhn+Rikon+Original+pelador" target="_blank" rel="noopener noreferrer">buscar ↗</a></p></div></article>
        <article class="utensil-card"><span class="utensil-category">AFILADO</span><img class="utensil-photo" src="https://jp.images-monotaro.com/Monotaro3/pi/highreso/mono09182975-090612-02.jpg" alt="Piedra de afilar King Deluxe grano 1000" loading="lazy" decoding="async"><h3>Piedra de afilar al agua · grano 1000</h3><p class="utensil-verdict">La más útil para mantenimiento general</p><p>Permite recuperar el filo de cuchillos domésticos en buen estado; requiere aprender el ángulo correcto.</p><p><strong>Por qué:</strong> cocineros profesionales consideran esencial mantener los cuchillos afilados.</p><a class="utensil-buy" href="https://www.amazon.es/s?k=piedra+afilar+cuchillos+agua+grano+1000" target="_blank" rel="noopener noreferrer">Dónde comprar · Amazon España ↗</a><a class="utensil-source" href="https://elpais.com/gastronomia/2025-02-08/los-utensilios-y-cacharros-indispensables-para-los-cocineros.html" target="_blank" rel="noopener noreferrer">Leer opiniones de 17 chefs ↗</a><div class="utensil-options"><strong>Otras opciones</strong><p><b>Económico:</b> afilador manual sencillo · <a href="https://www.amazon.es/s?k=afilador+manual+cuchillos" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Calidad-precio:</b> piedra al agua grano 1000/3000 · <a href="https://www.amazon.es/s?k=piedra+afilar+1000+3000" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Premium:</b> sistema guiado de afilado · <a href="https://www.amazon.es/s?k=sistema+guiado+afilado+cuchillos" target="_blank" rel="noopener noreferrer">buscar ↗</a></p></div></article>
        <article class="utensil-card"><span class="utensil-category">PINZAS</span><img class="utensil-photo" src="https://thecooksnookmcpherson.com/cdn/shop/products/28481_2_9_tongs.jpg?v=1648137308&width=720" alt="Pinzas de cocina de acero inoxidable OXO" loading="lazy" decoding="async"><h3>Pinzas de acero inoxidable · 30 cm</h3><p class="utensil-verdict">Básico versátil</p><p>Para girar, saltear y emplatar. Mejor un modelo sencillo, firme y fácil de limpiar.</p><p><strong>Por qué:</strong> cocineros españoles citan las pinzas como herramienta habitual de precisión.</p><a class="utensil-buy" href="https://www.amazon.es/s?k=pinzas+cocina+acero+inoxidable+30+cm" target="_blank" rel="noopener noreferrer">Dónde comprar · Amazon España ↗</a><a class="utensil-source" href="https://elpais.com/gastronomia/2025-02-08/los-utensilios-y-cacharros-indispensables-para-los-cocineros.html" target="_blank" rel="noopener noreferrer">Ver opiniones de chefs ↗</a><div class="utensil-options"><strong>Otras opciones</strong><p><b>Económicas:</b> pinzas inox básicas · <a href="https://www.amazon.es/s?k=pinzas+cocina+inox+30+cm" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Calidad-precio:</b> pinzas OXO Good Grips · <a href="https://www.amazon.es/s?k=OXO+Good+Grips+pinzas+cocina" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Profesional:</b> pinzas de precisión inox · <a href="https://www.amazon.es/s?k=pinzas+precision+cocina+inoxidable" target="_blank" rel="noopener noreferrer">buscar ↗</a></p></div></article>
        <article class="utensil-card"><span class="utensil-category">TERMÓMETROS</span><img class="utensil-photo" src="https://cdn11.bigcommerce.com/s-2mj19jirgg/images/stencil/1280x1280/attribute_rule_images/1746_source_1698868455.jpg" alt="Termómetro Thermapen ONE" loading="lazy" decoding="async"><h3>Thermapen ONE</h3><p class="utensil-verdict">Elección premium</p><p>Lectura muy rápida para controlar carnes, frituras y temperaturas; es caro frente a modelos básicos.</p><p><strong>Por qué:</strong> aparece en la selección de herramientas probadas por America's Test Kitchen.</p><a class="utensil-buy" href="https://www.amazon.es/s?k=ThermoWorks+Thermapen+ONE" target="_blank" rel="noopener noreferrer">Dónde comprar · buscar en España ↗</a><a class="utensil-source" href="https://www.youtube.com/watch?v=4ULlkx7fZc0" target="_blank" rel="noopener noreferrer">Ver selección de pruebas ↗</a><div class="utensil-options"><strong>Otras opciones</strong><p><b>Económico:</b> termómetro digital instantáneo · <a href="https://www.amazon.es/s?k=termometro+cocina+digital+instantaneo" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Calidad-precio:</b> ThermoPro TP19 · <a href="https://www.amazon.es/s?k=ThermoPro+TP19" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Premium:</b> Thermapen ONE · <a href="https://www.amazon.es/s?k=Thermapen+ONE" target="_blank" rel="noopener noreferrer">buscar ↗</a></p></div></article>
        <article class="utensil-card"><span class="utensil-category">BÁSCULAS</span><img class="utensil-photo" src="https://pleasanthillgrain.com/media/31/0c/33/1712339340/escali_primo_black_p115ch_1200_2.jpg?ts=1720037662" alt="Báscula digital Escali Primo" loading="lazy" decoding="async"><h3>Báscula digital Escali Primo / OXO</h3><p class="utensil-verdict">Prioriza precisión y tara</p><p>Útil para repostería, raciones y recetas repetibles. Busca lectura en gramos y plataforma fácil de limpiar.</p><p><strong>Por qué:</strong> las básculas aparecen entre los básicos recomendados por cocineros y aficionados.</p><a class="utensil-buy" href="https://www.amazon.es/s?k=bascula+cocina+digital+Escali+OXO" target="_blank" rel="noopener noreferrer">Dónde comprar · Amazon España ↗</a><a class="utensil-source" href="https://www.reddit.com/r/AskCulinary/comments/1ws5l8p/lets_talk_about_kitchen_equipment/" target="_blank" rel="noopener noreferrer">Leer conversación de aficionados ↗</a><div class="utensil-options"><strong>Otras opciones</strong><p><b>Económica:</b> báscula digital con tara · <a href="https://www.amazon.es/s?k=bascula+cocina+digital+tara" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Calidad-precio:</b> Soehnle Page Compact · <a href="https://www.amazon.es/s?k=Soehnle+Page+Compact+bascula" target="_blank" rel="noopener noreferrer">buscar ↗</a></p><p><b>Premium:</b> MyWeigh KD-8000 · <a href="https://www.amazon.es/s?k=MyWeigh+KD-8000" target="_blank" rel="noopener noreferrer">buscar ↗</a></p></div></article>
      </div>
      <div class="utensils-method"><h3>Fuentes y actualizaciones</h3><p>La selección se contrasta con artículos de pruebas, recomendaciones de chefs y conversaciones de aficionados. En esta primera versión, los enlaces permiten consultar fuentes y novedades, pero la app todavía no rastrea ni actualiza automáticamente Internet. No se cambia la fecha de revisión sin volver a comprobar las recomendaciones.</p><a href="https://www.reddit.com/r/Cooking/" target="_blank" rel="noopener noreferrer">Foro r/Cooking ↗</a> · <a href="https://www.reddit.com/r/AskCulinary/" target="_blank" rel="noopener noreferrer">Foro AskCulinary ↗</a> · <a href="https://www.foodnetwork.com/how-to/packages/shopping/articles/food-network-test-kitchen-staffer-favorite-products" target="_blank" rel="noopener noreferrer">Food Network Test Kitchen ↗</a></div>
    </section>`);
  const thermomixPage=page("Recetas Thermomix","Busca ideas para tu robot y consulta recetas paso a paso.");
  thermomixPage.insertAdjacentHTML("beforeend",'<section class="thermomix-panel"><div class="thermomix-intro"><span class="thermomix-icon">🍲</span><div><h3>Menús semanales para Thermomix</h3><p>Genera un menú completo de comidas y cenas, igual que el menú habitual, pero con platos pensados para preparar en Thermomix.</p></div></div><div class="thermomix-machine-picker"><span class="thermomix-machine-title">Elige tu máquina</span><div class="thermomix-machine-options" role="group" aria-label="Modelo de Thermomix"><button type="button" class="thermomix-machine-option" data-thermomix-model="TM5" aria-pressed="false">TM5</button><button type="button" class="thermomix-machine-option" data-thermomix-model="TM6" aria-pressed="false">TM6</button><button type="button" class="thermomix-machine-option" data-thermomix-model="TM7" aria-pressed="false">TM7</button></div><p id="thermomixMachineStatus" class="helper-status" aria-live="polite">Elige TM5, TM6 o TM7 para adaptar las recetas y sus instrucciones.</p></div><label for="thermomixMenuPrompt">¿Para cuántas personas y qué menú quieres?</label><textarea id="thermomixMenuPrompt" rows="3" placeholder="Ej. Menú económico para 4 personas, comidas y cenas, recetas variadas."></textarea><div class="thermomix-preferences"><h3>Preferencias y restricciones alimentarias</h3><p class="helper-status">Configura aquí directamente las preferencias que se aplicarán a este menú Thermomix.</p><label for="thermomixDiet">Tipo de alimentación</label><select id="thermomixDiet"><option value="omnívora">De todo (omnívora)</option><option value="vegetariana">Vegetariana (sin carne ni pescado)</option><option value="vegana">Vegana (sin productos animales)</option><option value="pescetariana">Pescetariana (sin carne)</option></select><label for="thermomixVegetables">Verduras</label><select id="thermomixVegetables"><option value="normales">Incluir verduras variadas</option><option value="muchas">Quiero bastantes verduras</option><option value="pocas">Prefiero pocas verduras</option><option value="ninguna">No quiero verduras</option></select><span class="thermomix-machine-title">Carnes y proteínas que prefieres (puedes elegir varias)</span><div class="thermomix-proteins"><label><input type="checkbox" name="thermomixProtein" value="pollo"> Pollo</label><label><input type="checkbox" name="thermomixProtein" value="otras carnes"> Otras carnes</label><label><input type="checkbox" name="thermomixProtein" value="pescado"> Pescado</label><label><input type="checkbox" name="thermomixProtein" value="huevos y lácteos"> Huevos y lácteos</label><label><input type="checkbox" name="thermomixProtein" value="legumbres y tofu"> Legumbres y tofu</label></div><label for="thermomixAllergies">Alergias o intolerancias (separadas por comas)</label><input id="thermomixAllergies" type="text" maxlength="300" placeholder="Ej. cacahuetes, marisco, gluten, lactosa"><label for="thermomixAvoid">Ingredientes o alimentos que no quieres</label><input id="thermomixAvoid" type="text" maxlength="300" placeholder="Ej. champiñones, cebolla, cerdo"></div><button type="button" id="thermomixCreateMenuBtn" class="primary-btn">Crear menú semanal Thermomix con IA</button><div id="thermomixMenuStatus" class="helper-status" aria-live="polite"></div><div id="thermomixMenuResults" class="thermomix-menu-results" aria-live="polite"></div><div class="thermomix-divider"></div><h3>Buscar una receta concreta</h3><p class="helper-status">También puedes buscar recetas en Cookidoo y YouTube.</p><label for="thermomixSearch">¿Qué te apetece cocinar?</label><div class="input-row"><input id="thermomixSearch" type="search" placeholder="Ej. lentejas, crema de calabacín, arroz…"><button type="button" id="thermomixSearchBtn" class="primary-btn">Buscar recetas</button></div><div id="thermomixSearchResults" class="thermomix-search-results" aria-live="polite"><p class="helper-status">Escribe un plato o ingrediente para encontrar recetas adaptadas a Thermomix.</p></div><div class="thermomix-source-links"><a href="https://cookidoo.es/" target="_blank" rel="noopener noreferrer">Abrir Cookidoo oficial ↗</a><a href="https://www.youtube.com/results?search_query=recetas+Thermomix" target="_blank" rel="noopener noreferrer">Ver recetas Thermomix en YouTube ↗</a></div><p class="helper-status">Los resultados se consultan en webs externas. Comprueba el modelo de Thermomix, las cantidades y los tiempos antes de cocinar.</p></section>');
  const thermomixMenuPrompt=thermomixPage.querySelector("#thermomixMenuPrompt");
  const thermomixCreateMenu=thermomixPage.querySelector("#thermomixCreateMenuBtn");
  let thermomixModel="";
  const thermomixMachineStatus=thermomixPage.querySelector("#thermomixMachineStatus");
  const thermomixMachineButtons=[...thermomixPage.querySelectorAll("[data-thermomix-model]")];
  const selectThermomixModel=model=>{thermomixModel=model;thermomixMachineButtons.forEach(button=>{const active=button.dataset.thermomixModel===model;button.classList.toggle("selected",active);button.setAttribute("aria-pressed",String(active));});try{localStorage.setItem("colloexpres-thermomix-machine",model);}catch(_){}thermomixMachineStatus.textContent="Máquina elegida: Thermomix "+model+". Se usará para adaptar menús y búsquedas."};
  try{const saved=localStorage.getItem("colloexpres-thermomix-machine");if(["TM5","TM6","TM7"].includes(saved))selectThermomixModel(saved);}catch(_){}
  thermomixMachineButtons.forEach(button=>button.addEventListener("click",()=>selectThermomixModel(button.dataset.thermomixModel)));
  const thermomixMenuStatus=thermomixPage.querySelector("#thermomixMenuStatus");
  const thermomixMenuResults=thermomixPage.querySelector("#thermomixMenuResults");
  thermomixCreateMenu.addEventListener("click",async()=>{const request=thermomixMenuPrompt.value.trim();const model=thermomixModel;if(!model){thermomixMachineStatus.textContent="Primero toca TM5, TM6 o TM7 para elegir tu máquina.";return;}if(!request){thermomixMenuPrompt.focus();thermomixMenuPrompt.placeholder="Indica personas y preferencias para crear el menú.";return;}
    const basePreferences=[ "Tipo de alimentación: "+(thermomixPage.querySelector("#thermomixDiet")?.value||"omnívora"),"Verduras: "+(thermomixPage.querySelector("#thermomixVegetables")?.value||"normales"),"Proteínas preferidas: "+[...thermomixPage.querySelectorAll('input[name="thermomixProtein"]:checked')].map(x=>x.value).join(", "),"Alergias o intolerancias declaradas: "+(thermomixPage.querySelector("#thermomixAllergies")?.value.trim()||"ninguna indicada"),"Alimentos que no quiere: "+(thermomixPage.querySelector("#thermomixAvoid")?.value.trim()||"ninguno indicado")].join(". ");
    const servings=(document.getElementById("menuPrompt")?.value||"").trim();
    const prompt="MENÚ EXCLUSIVO PARA THERMOMIX "+model+". Todas las comidas y cenas de los siete días deben ser recetas que se preparen realmente con el vaso y funciones disponibles de este modelo. No incluyas recetas de horno, sartén, plancha ni platos que solo se puedan montar fuera del robot. Para cada comida y cena, escribe ingredientes principales y pasos/parámetros orientativos compatibles con Thermomix "+model+" (tiempo, temperatura y velocidad/modo), más kcal aproximadas por ración para comida y cena. Devuelve lunch_kcal y dinner_kcal como enteros y daily_kcal como suma de ambas por persona. Incluye lista de compra consolidada con cantidades aproximadas. No inventes funciones ni accesorios. Solicitud: "+request+". Datos adicionales de raciones/personas y preferencias indicados en Hacer menú: "+servings+". Preferencias del usuario: "+basePreferences+". Respeta estrictamente alergias/intolerancias y alimentos excluidos. Indica que hay que revisar etiquetas, trazas y contaminación cruzada; nunca garantices ausencia de trazas.";
    thermomixCreateMenu.disabled=true;thermomixCreateMenu.textContent="La IA está preparando tu menú…";thermomixMenuStatus.textContent="Generando siete días de recetas exclusivamente Thermomix "+model+"…";thermomixMenuResults.replaceChildren();
    try{const response=await fetch("/api/generate-menu",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({prompt})});const data=await response.json();if(!response.ok)throw new Error(data.error||"No se pudo generar el menú.");if(!Array.isArray(data.days)||data.days.length!==7)throw new Error("La IA no devolvió los siete días completos. Inténtalo otra vez.");
      const summary=document.createElement("p");summary.className="menu-summary";summary.textContent=(data.summary||"Menú semanal Thermomix "+model+".")+" Las calorías son estimaciones por ración. Revisa etiquetas, posibles trazas y contaminación cruzada; comprueba también los parámetros en el manual de tu máquina.";thermomixMenuResults.append(summary);
      data.days.forEach(day=>{const card=document.createElement("article");card.className="day-card";const h=document.createElement("h4");h.textContent=day.day||"Día";const kcal=value=>Number.isInteger(value)?" · ≈ "+value+" kcal/ración":" · kcal no disponibles";const lunch=document.createElement("p");lunch.textContent="Comida: "+(day.lunch||"Por definir")+kcal(day.lunch_kcal);const dinner=document.createElement("p");dinner.textContent="Cena: "+(day.dinner||"Por definir")+kcal(day.dinner_kcal);const total=document.createElement("p");total.className="day-calories";const daily=Number.isInteger(day.lunch_kcal)&&Number.isInteger(day.dinner_kcal)?day.lunch_kcal+day.dinner_kcal:null;total.textContent=daily===null?"Subtotal comida + cena: estimación no disponible":"Subtotal comida + cena: ≈ "+daily+" kcal/persona";const saves=document.createElement("div");saves.className="recipe-meal-save-actions";
      saves.append(makeSaveRecipeButton(day.lunch||"Comida de "+(day.day||"menú"),"Thermomix","Receta de "+model+" guardada desde "+(day.day||"el menú semanal")+". Calorías estimadas: "+(day.lunch_kcal??"no indicadas")+" kcal por ración."));
      saves.append(makeSaveRecipeButton(day.dinner||"Cena de "+(day.day||"menú"),"Thermomix","Receta de "+model+" guardada desde "+(day.day||"el menú semanal")+". Calorías estimadas: "+(day.dinner_kcal??"no indicadas")+" kcal por ración."));
      card.append(h,lunch,dinner,total,saves);thermomixMenuResults.append(card);});
      const shopping=Array.isArray(data.shopping_list)?data.shopping_list:[];if(shopping.length){const heading=document.createElement("h3");heading.textContent="Ingredientes para la cesta";thermomixMenuResults.append(heading);const list=document.createElement("ul");shopping.forEach(item=>{const li=document.createElement("li");li.textContent=[item.quantity,item.name].filter(Boolean).join(" ");list.append(li);});thermomixMenuResults.append(list);const add=document.createElement("button");add.type="button";add.className="primary-btn";add.textContent="Añadir ingredientes a mi cesta";add.addEventListener("click",()=>{shopping.forEach(item=>addItem([item.quantity,item.name].filter(Boolean).join(" ")));thermomixMenuStatus.textContent="Ingredientes añadidos a tu cesta.";});thermomixMenuResults.append(add);}
      thermomixMenuStatus.textContent="Menú creado con IA para Thermomix "+model+". Revisa las cantidades y los parámetros antes de cocinar.";
    }catch(error){thermomixMenuStatus.textContent=error.message;}finally{thermomixCreateMenu.disabled=false;thermomixCreateMenu.textContent="Crear menú semanal Thermomix con IA";}
  });
  const thermomixInput=thermomixPage.querySelector("#thermomixSearch");
  const thermomixButton=thermomixPage.querySelector("#thermomixSearchBtn");
  const thermomixResults=thermomixPage.querySelector("#thermomixSearchResults");
  const searchThermomix=()=>{const query=thermomixInput.value.trim();if(!query){thermomixResults.textContent="Escribe primero un plato o ingrediente.";return;}const model=thermomixModel||(()=>{try{return localStorage.getItem("colloexpres-thermomix-machine")||"";}catch(_){return "";}})();const cooked=query+" Thermomix "+(model||"") +" receta";thermomixResults.replaceChildren();const cookidoo=document.createElement("a");cookidoo.href="https://www.google.com/search?q="+encodeURIComponent("site:cookidoo.es "+cooked);cookidoo.target="_blank";cookidoo.rel="noopener noreferrer";cookidoo.textContent="Buscar «"+query+"» en Cookidoo ↗";const youtube=document.createElement("a");youtube.href="https://www.youtube.com/results?search_query="+encodeURIComponent(cooked);youtube.target="_blank";youtube.rel="noopener noreferrer";youtube.textContent="Ver vídeos de «"+query+"» en YouTube ↗";thermomixResults.append(cookidoo,youtube);};
  thermomixButton.addEventListener("click",searchThermomix);
  thermomixInput.addEventListener("keydown",event=>{if(event.key==="Enter")searchThermomix();});
  const onlinePanel=document.getElementById("compras-online");
  if(onlinePanel)onlinePage.append(onlinePanel);
  flyersPage.insertAdjacentHTML("beforeend",'<section class="flyers-panel"><p class="helper-status">Consulta folletos y promociones recientes de Carrefour, Lidl, Aldi, DIA, Eroski, Froiz, Gadis, Alcampo y otras cadenas. Las fechas y la disponibilidad pueden variar según la tienda.</p><a class="flyer-main-link" href="https://quecomprar.org/ofertas/vigo/" target="_blank" rel="noopener noreferrer"><span>📍</span><span><strong>Ofertas actuales en Vigo</strong><small>Folletos, productos y fechas de validez por supermercado</small></span><b>↗</b></a><a class="flyer-link" href="https://www.kimbino.es/ciudad/vigo/categoria/supermercados/" target="_blank" rel="noopener noreferrer"><span>📰</span><span><strong>Todos los folletos en Kimbino</strong><small>Catálogos de supermercados y tiendas en Vigo</small></span><b>↗</b></a><a class="flyer-link" href="https://www.ofertero.es/ofertas/vigo/supermercados/" target="_blank" rel="noopener noreferrer"><span>🏷️</span><span><strong>Más catálogos y promociones</strong><small>Otra recopilación de folletos vigentes en Vigo</small></span><b>↗</b></a><p class="flyer-note">Los enlaces abren páginas externas. COLLOEXPRES no controla sus publicaciones ni garantiza que cada oferta siga disponible; comprueba siempre la fecha y las condiciones del folleto.</p></section>');
  menuPage.append(menu);
  weekly.append(ai);

  const printBasketButton=document.createElement("button");
  printBasketButton.type="button";
  printBasketButton.className="primary-btn print-basket-button";
  printBasketButton.textContent="🖨️ Imprimir cesta de la compra";
  printBasketButton.addEventListener("click",()=>{
    const previous=document.getElementById("colloexpres-print-sheet");
    if(previous)previous.remove();
    const sheet=document.createElement("section");
    sheet.id="colloexpres-print-sheet";
    const heading=document.createElement("h1");heading.textContent="COLLOEXPRES · Cesta de la compra";
    const date=document.createElement("p");date.className="print-basket-date";date.textContent="Preparada el "+new Date().toLocaleDateString("es-ES",{day:"2-digit",month:"long",year:"numeric"});
    const pending=items.filter(item=>!item.done),completed=items.filter(item=>item.done);
    sheet.append(heading,date);
    const addGroup=(title,entries,checked)=>{
      const group=document.createElement("section");group.className="print-basket-group";
      const h=document.createElement("h2");h.textContent=title+" ("+entries.length+")";group.append(h);
      if(!entries.length){const empty=document.createElement("p");empty.textContent="Ningún producto.";group.append(empty);}
      entries.forEach(item=>{const row=document.createElement("div");row.className="print-basket-item";const mark=document.createElement("span");mark.className="print-basket-mark";mark.textContent=checked?"☑":"□";const name=document.createElement("span");name.textContent=item.name;row.append(mark,name);group.append(row);});
      sheet.append(group);
    };
    addGroup("Pendiente de comprar",pending,false);
    if(completed.length)addGroup("Ya comprado",completed,true);
    if(!items.length){const empty=document.createElement("p");empty.textContent="La cesta está vacía.";sheet.append(empty);}
    const footer=document.createElement("p");footer.className="print-basket-footer";footer.textContent="Lista creada con COLLOEXPRES";sheet.append(footer);
    document.body.append(sheet);
    const cleanup=()=>{sheet.remove();window.removeEventListener("afterprint",cleanup);};
    window.addEventListener("afterprint",cleanup);
    window.print();
    setTimeout(()=>{if(sheet.isConnected)cleanup();},60000);
  });
  basket.querySelector(".book-page-heading").append(printBasketButton);

  basket.append(add,list,compareRow);
  comparePage.append(retailers,results);
  if(hero)hero.remove();
  workspace.remove();

  const recipesPage=page("Mis recetas guardadas","Tu recetario personal: guarda, valora y organiza tus platos favoritos.");
  recipesPage.insertAdjacentHTML("beforeend",`
    <section class="recipe-library">
      <div class="recipe-library-summary" id="recipeLibrarySummary" aria-live="polite"></div>
      <form class="recipe-entry-form" id="recipeEntryForm">
        <h3>＋ Añadir una receta</h3>
        <label for="recipeTitle">Nombre del plato</label><input id="recipeTitle" maxlength="160" required placeholder="Ej. Lentejas caseras">
        <label for="recipeCategory">Categoría</label><select id="recipeCategory"><option>Comida</option><option>Cena</option><option>Postre</option><option>Thermomix</option><option>Rápida</option><option>Otras</option></select>
        <label for="recipeIngredients">Ingredientes y cantidades</label><textarea id="recipeIngredients" rows="3" placeholder="Ej. 300 g de lentejas, 1 zanahoria…"></textarea>
        <label for="recipeSteps">Preparación</label><textarea id="recipeSteps" rows="4" placeholder="Escribe los pasos, tiempos y temperaturas…"></textarea>
        <label for="recipeNotes">Notas personales</label><input id="recipeNotes" maxlength="300" placeholder="Ej. Añadir más pimentón la próxima vez">
        <button class="primary-btn" type="submit">Guardar en mi recetario</button>
      </form>
      <div class="recipe-library-tools">
        <input id="recipeFilter" type="search" placeholder="Buscar en mis recetas…">
        <select id="recipeCategoryFilter"><option value="">Todas las categorías</option><option>Comida</option><option>Cena</option><option>Postre</option><option>Thermomix</option><option>Rápida</option><option>Otras</option></select>
        <button type="button" class="secondary-btn" id="recipeFavoritesOnly" aria-pressed="false">☆ Solo mis mejores</button>
      </div>
      <div id="savedRecipeList" class="saved-recipe-list" aria-live="polite"></div>
    </section>`);
  const recipeTitle=recipesPage.querySelector("#recipeTitle");
  const recipeForm=recipesPage.querySelector("#recipeEntryForm");
  const recipeFilter=recipesPage.querySelector("#recipeFilter");
  const recipeCategoryFilter=recipesPage.querySelector("#recipeCategoryFilter");
  const recipeFavoritesOnly=recipesPage.querySelector("#recipeFavoritesOnly");
  const savedRecipeList=recipesPage.querySelector("#savedRecipeList");
  let favoritesOnly=false;
  const renderSavedRecipes=()=>{
    const all=loadSavedRecipes();
    const filtered=all.filter(recipe=>(!favoritesOnly||recipe.favorite)&&(!recipeCategoryFilter.value||recipe.category===recipeCategoryFilter.value)&&((recipe.title+" "+(recipe.ingredients||"")+" "+(recipe.notes||"")).toLocaleLowerCase("es").includes(recipeFilter.value.trim().toLocaleLowerCase("es"))));
    recipesPage.querySelector("#recipeLibrarySummary").textContent=all.length+" recetas guardadas · "+all.filter(x=>x.favorite).length+" favoritas";
    savedRecipeList.replaceChildren();
    if(!filtered.length){const empty=document.createElement("p");empty.className="helper-status";empty.textContent=all.length?"No hay recetas que coincidan con este filtro.":"Todavía no tienes recetas. Guarda una desde un menú o añade tu primera receta aquí.";savedRecipeList.append(empty);return;}
    filtered.forEach(recipe=>{
      const card=document.createElement("article");card.className="saved-recipe-card";
      const head=document.createElement("div");head.className="saved-recipe-head";
      const title=document.createElement("h3");title.textContent=recipe.title;
      const category=document.createElement("span");category.className="saved-recipe-category";category.textContent=recipe.category||"Otras";head.append(title,category);
      const rating=document.createElement("div");rating.className="saved-recipe-rating";
      const ratingLabel=document.createElement("label");ratingLabel.textContent="Tu valoración";
      const stars=document.createElement("select");stars.setAttribute("aria-label","Valorar "+recipe.title);stars.innerHTML='<option value="0">Sin valorar</option><option value="1">★☆☆☆☆</option><option value="2">★★☆☆☆</option><option value="3">★★★☆☆</option><option value="4">★★★★☆</option><option value="5">★★★★★</option>';stars.value=String(recipe.rating||0);
      stars.addEventListener("change",()=>{const list=loadSavedRecipes();const item=list.find(x=>x.id===recipe.id);if(item){item.rating=Number(stars.value);persistSavedRecipes(list);}});
      rating.append(ratingLabel,stars);
      const favorite=document.createElement("button");favorite.type="button";favorite.className="recipe-favorite-btn";favorite.textContent=recipe.favorite?"♥ En mis mejores":"♡ Marcar como de las mejores";favorite.setAttribute("aria-pressed",String(Boolean(recipe.favorite)));
      favorite.addEventListener("click",()=>{const list=loadSavedRecipes();const item=list.find(x=>x.id===recipe.id);if(item){item.favorite=!item.favorite;persistSavedRecipes(list);renderSavedRecipes();}});
      card.append(head,rating,favorite);
      if(recipe.ingredients){const ing=document.createElement("p");ing.className="saved-recipe-detail";ing.textContent="Ingredientes: "+recipe.ingredients;card.append(ing);}
      if(recipe.steps){const steps=document.createElement("details");const summary=document.createElement("summary");summary.textContent="Ver preparación";const body=document.createElement("p");body.textContent=recipe.steps;steps.append(summary,body);card.append(steps);}
      if(recipe.notes){const notes=document.createElement("p");notes.className="saved-recipe-notes";notes.textContent="Nota: "+recipe.notes;card.append(notes);}
      const actions=document.createElement("div");actions.className="saved-recipe-actions";
      const addIngredients=document.createElement("button");addIngredients.type="button";addIngredients.className="secondary-btn";addIngredients.textContent="＋ Añadir ingredientes a la cesta";addIngredients.disabled=!recipe.ingredients;
      addIngredients.addEventListener("click",()=>{recipe.ingredients.split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean).forEach(addItem);render();addIngredients.textContent="✓ Ingredientes añadidos";});
      const remove=document.createElement("button");remove.type="button";remove.className="text-button";remove.textContent="Eliminar";remove.addEventListener("click",()=>{if(!window.confirm("¿Eliminar «"+recipe.title+"» de tu recetario?"))return;persistSavedRecipes(loadSavedRecipes().filter(x=>x.id!==recipe.id));renderSavedRecipes();});
      actions.append(addIngredients,remove);card.append(actions);savedRecipeList.append(card);
    });
  };
  recipeForm.addEventListener("submit",event=>{event.preventDefault();const result=saveRecipeEntry({title:recipeTitle.value,category:recipesPage.querySelector("#recipeCategory").value,ingredients:recipesPage.querySelector("#recipeIngredients").value,steps:recipesPage.querySelector("#recipeSteps").value,notes:recipesPage.querySelector("#recipeNotes").value,source:"Añadida manualmente"});if(!result.ok){window.alert(result.message);return;}recipeForm.reset();renderSavedRecipes();});
  recipeFilter.addEventListener("input",renderSavedRecipes);
  recipeCategoryFilter.addEventListener("change",renderSavedRecipes);
  recipeFavoritesOnly.addEventListener("click",()=>{favoritesOnly=!favoritesOnly;recipeFavoritesOnly.setAttribute("aria-pressed",String(favoritesOnly));recipeFavoritesOnly.textContent=favoritesOnly?"♥ Mostrando mis mejores":"☆ Solo mis mejores";renderSavedRecipes();});
  window.addEventListener("colloexpres:recipes-updated",renderSavedRecipes);
  renderSavedRecipes();

  const pages=[home,menuPage,weekly,comparePage,basket,onlinePage,flyersPage,thermomixPage,utensilsPage,recipesPage];
  const book=document.createElement("div");book.className="book-view";
  const frame=document.createElement("div");frame.className="book-frame";
  pages.forEach((p,i)=>{
    p.classList.add("book-page");p.dataset.page=i;
    if(i>0){
      const back=document.createElement("button");
      back.type="button";back.className="page-home-button";back.textContent="⌂ Volver al menú principal";
      back.addEventListener("click",()=>show(0));
      p.insertBefore(back,p.firstChild);
    }
    frame.append(p);
  });
  book.append(frame);
  const controls=document.createElement("nav");controls.className="book-controls";controls.setAttribute("aria-label","Navegación de páginas");
  controls.innerHTML='<button type="button" class="book-prev" aria-label="Página anterior">‹</button><button type="button" class="book-home" aria-label="Volver al menú principal">⌂ Inicio</button><span class="book-page-count">1 / '+pages.length+'</span><button type="button" class="book-next" aria-label="Página siguiente">›</button>';
  book.append(controls);main.replaceChildren(book);
  let current=0;
  function show(n){current=Math.max(0,Math.min(pages.length-1,n));pages.forEach((p,i)=>{p.classList.toggle("active-page",i===current);p.setAttribute("aria-hidden",i===current?"false":"true");});controls.querySelector(".book-page-count").textContent=(current+1)+" / "+pages.length;controls.querySelector(".book-prev").disabled=current===0;controls.querySelector(".book-next").disabled=current===pages.length-1;window.scrollTo({top:0,behavior:"smooth"});}

  const libraryButton=(label)=>{const button=document.createElement("button");button.type="button";button.className="primary-btn recipe-library-open";button.textContent="📚 "+label;button.addEventListener("click",()=>show(9));return button;};
  menuPage.querySelector(".book-page-heading").append(libraryButton("Mis recetas guardadas"));
  weekly.querySelector(".book-page-heading").append(libraryButton("Abrir mi recetario"));
  thermomixPage.querySelector(".book-page-heading").append(libraryButton("Mis recetas guardadas"));

  // Enlaces directos para que cada tarjeta abra su página, también en Safari iPhone.
  const homeCards=home.querySelectorAll(".main-menu-card");
  const destinations=[1,2,3,4,5,6,8,7,9];
  homeCards.forEach((card,index)=>card.addEventListener("click",event=>{
    event.preventDefault();
    show(destinations[index] ?? 1);
  }));
  // Respaldo de navegación en captura: los botones siguen funcionando aunque otra capa intercepte el toque.
  main.addEventListener("click",event=>{
    const card=event.target.closest(".main-menu-card");
    if(!card || !home.contains(card)) return;
    const index=Array.prototype.indexOf.call(homeCards,card);
    if(index<0) return;
    event.preventDefault();
    event.stopPropagation();
    show(destinations[index] ?? 1);
  },true);

  const targets={"#hacer-menu":1,"#menuResults":1,"#supermercados":3,"#lista":4,"#comparar":4,"#results":3};
  main.addEventListener("click",event=>{
    const link=event.target.closest('a[href^="#"]');
    if(!link)return;
    const target=link.getAttribute("href");
    if(target==="#hacer-menu"||target==="#supermercados"||target==="#lista"){
      event.preventDefault();
      show(targets[target]);
    }
  });
  controls.querySelector(".book-home").addEventListener("click",()=>show(0));
  // La barra inferior permanece visible y navega entre las páginas del libro.
  const bottomDestinations={"#inicio":0,"#hacer-menu":1,"#supermercados":3,"#lista":4,"#compras-online":5,"#folletos":6,"#recetas-thermomix":7,"#utensilios-recomendados":8};
  document.querySelectorAll(".bottom-nav-link").forEach(link=>link.addEventListener("click",event=>{
    const destination=bottomDestinations[link.getAttribute("href")];
    if(destination===undefined)return;
    event.preventDefault();
    show(destination);
  }));
  controls.querySelector(".book-prev").addEventListener("click",()=>show(current-1));
  controls.querySelector(".book-next").addEventListener("click",()=>show(current+1));
  // También se puede pasar de hoja deslizando o tocando los bordes.
  let x=0,y=0;
  frame.addEventListener("touchstart",event=>{x=event.changedTouches[0].clientX;y=event.changedTouches[0].clientY;},{passive:true});
  frame.addEventListener("touchend",event=>{const dx=event.changedTouches[0].clientX-x,dy=event.changedTouches[0].clientY-y;if(Math.abs(dx)>45&&Math.abs(dx)>Math.abs(dy)*1.2)show(current+(dx<0?1:-1));},{passive:true});
  show(0);
  // La comparación vive en su propia página: mostrarla tras generar los resultados.
  const compareButton=document.getElementById("compareBtn");
  if(compareButton)compareButton.addEventListener("click",()=>{if(items.length)show(3);});
})();

/* Planificador: calendario del móvil, recordatorio de compra y recetas en YouTube */
(function setupMenuPlanner(){
  const panel=document.querySelector(".menu-panel");
  const results=document.getElementById("menuResults");
  if(!panel||!results)return;
  const planner=document.createElement("section");
  planner.className="menu-planner";
  planner.innerHTML='<h3>🗓️ Organiza tu semana</h3><p>Prepara eventos para tu calendario. Los avisos solo funcionarán después de importar el archivo y aceptar sus alertas en el móvil.</p><div class="planner-fields"><label>Primer día del menú<input id="menuStartDate" type="date"></label><label>Día para hacer la compra<input id="shoppingReminderDate" type="date"></label><label>Hora del aviso<input id="shoppingReminderTime" type="time" value="10:00"></label></div><div class="planner-actions"><button type="button" class="primary-btn" id="calendarMenuBtn">Añadir menú al calendario</button><button type="button" class="secondary-btn" id="calendarShoppingBtn">Avisarme para hacer la compra</button></div><p class="helper-status" id="calendarStatus" aria-live="polite">Se abrirá un archivo de calendario para añadir los eventos al calendario del móvil.</p>';
  const menuButton=document.getElementById("menuBtn");
  // El calendario y los recordatorios pertenecen a «Menú semanal»,
  // no a «Hacer menú», donde se genera la propuesta de comidas.
  const weeklyPage=document.querySelector('.book-page[data-page="2"]');
  if(weeklyPage) weeklyPage.append(planner);
  else menuButton.insertAdjacentElement("afterend",planner);
  const today=new Date();
  const dateValue=d=>{const local=new Date(d.getTime()-d.getTimezoneOffset()*60000);return local.toISOString().slice(0,10);};
  const start=new Date(today);start.setDate(start.getDate()+((1-start.getDay()+7)%7));
  document.getElementById("menuStartDate").value=dateValue(start);
  document.getElementById("shoppingReminderDate").value=dateValue(start);
  let currentMenu=null;
  const pad=n=>String(n).padStart(2,"0");
  const toICSDate=d=>d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+"T"+pad(d.getHours())+pad(d.getMinutes())+"00";
  const escapeICS=s=>String(s||"").replace(/\\/g,"\\\\").replace(/\n/g,"\\n").replace(/,/g,"\\,").replace(/;/g,"\\;");
  function downloadCalendar(events,name){
    const stamp=toICSDate(new Date());
    const body=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//COLLOEXPRES//Planificador//ES","CALSCALE:GREGORIAN","METHOD:PUBLISH",...events.flatMap(e=>["BEGIN:VEVENT","UID:"+Date.now()+"-"+Math.random().toString(36).slice(2)+"@colloexpres","DTSTAMP:"+stamp,"DTSTART:"+toICSDate(e.start),"DTEND:"+toICSDate(e.end),"SUMMARY:"+escapeICS(e.title),"DESCRIPTION:"+escapeICS(e.description),"BEGIN:VALARM","TRIGGER:-PT30M","ACTION:DISPLAY","DESCRIPTION:"+escapeICS(e.title),"END:VALARM","END:VEVENT"]),"END:VCALENDAR"].join("\r\n");
    const blob=new Blob([body],{type:"text/calendar;charset=utf-8"});
    const url=URL.createObjectURL(blob);const a=document.createElement("a");a.href=url;a.download=name+".ics";document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  function dayDate(index){const d=new Date(document.getElementById("menuStartDate").value+"T00:00:00");d.setDate(d.getDate()+index);return d;}
  function eventAt(date,hour,minute,title,description){const start=new Date(date);start.setHours(hour,minute,0,0);const end=new Date(start);end.setMinutes(end.getMinutes()+45);return {start,end,title,description};}
  document.getElementById("calendarMenuBtn").addEventListener("click",()=>{
    if(!currentMenu||!Array.isArray(currentMenu.days)||!currentMenu.days.length){document.getElementById("calendarStatus").textContent="Primero crea tu menú semanal con el botón de arriba.";return;}
    if(!document.getElementById("menuStartDate").value){document.getElementById("calendarStatus").textContent="Elige el primer día del menú.";return;}
    const events=[];
    currentMenu.days.forEach((day,index)=>{
      const date=dayDate(index);
      if(day.lunch)events.push(eventAt(date,13,30,"Comida: "+day.lunch,"Menú de COLLOEXPRES"));
      if(day.dinner)events.push(eventAt(date,20,30,"Cena: "+day.dinner,"Menú de COLLOEXPRES"));
    });
    if(!events.length){document.getElementById("calendarStatus").textContent="Este menú no contiene platos para añadir.";return;}
    downloadCalendar(events,"colloexpres-menu-semanal");
    document.getElementById("calendarStatus").textContent="Archivo creado. Ábrelo y añádelo al calendario del móvil. Cada comida y cena incluye una alerta 30 minutos antes, si tu calendario admite y tiene activadas las alertas.";
  });
  document.getElementById("calendarShoppingBtn").addEventListener("click",()=>{
    const date=document.getElementById("shoppingReminderDate").value,time=document.getElementById("shoppingReminderTime").value;
    if(!date||!time){document.getElementById("calendarStatus").textContent="Elige el día y la hora del recordatorio.";return;}
    const startAt=new Date(date+"T"+time+":00");
    if(Number.isNaN(startAt.getTime()))return;
    const end=new Date(startAt);end.setMinutes(end.getMinutes()+30);
    downloadCalendar([{start:startAt,end,title:"Hacer la compra · COLLOEXPRES",description:"Revisa tu lista de la compra en COLLOEXPRES."}],"colloexpres-recordatorio-compra");
    document.getElementById("calendarStatus").textContent="Evento preparado. Abre el archivo y añádelo al calendario del móvil. La alerta dependerá de los ajustes de esa aplicación.";
  });
  window.addEventListener("colloexpres:menu-created",event=>{
    currentMenu=event.detail;
  });
  const originalMenuBtn=document.getElementById("menuBtn");
  originalMenuBtn.addEventListener("click",()=>{currentMenu=null;});
  const observer=new MutationObserver(()=>{
    if(results.classList.contains("hidden"))return;
    const days=results.querySelectorAll(".day-card");
    days.forEach(card=>{
      if(card.querySelector(".youtube-recipe-link"))return;
      const title=card.querySelector("h4")?.textContent||"";
      const mealTexts=[...card.querySelectorAll("p")].map(p=>p.textContent.replace(/^(Comida|Cena):\\s*/,""));
      mealTexts.forEach(meal=>{
        if(!meal||meal==="Por definir")return;
        const link=document.createElement("a");link.className="youtube-recipe-link";link.target="_blank";link.rel="noopener noreferrer";
        link.href="https://www.youtube.com/results?search_query="+encodeURIComponent(meal+" receta paso a paso");
        link.textContent="▶ Ver recetas en YouTube: "+meal;
        card.append(link);
      });
    });
  });
  observer.observe(results,{childList:true,subtree:true});

})();


/* PEPA: asistente conversacional y acciones dentro de COLLOEXPRES */
(function setupPepa(){
  if(document.getElementById("pepaAssistant"))return;
  const panel=document.createElement("section");
  panel.id="pepaAssistant";panel.className="pepa-panel";
  panel.innerHTML='<button type="button" class="pepa-launcher" id="pepaLauncher" aria-expanded="false" aria-label="Hablar con Pepa"><span class="pepa-grandma"><img src="data:image/webp;base64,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" alt="Pepa"></span><span class="pepa-name">Pepa</span></button><div class="pepa-chat hidden" id="pepaChat"><header class="pepa-head"><span class="pepa-avatar"><img src="data:image/webp;base64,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" alt="Pepa"></span><div><strong>Pepa</strong><small>Tu ayudante de COLLOEXPRES</small></div><button type="button" id="pepaClose" aria-label="Cerrar Pepa">×</button></header><div class="pepa-voice-face" aria-hidden="true"><div class="pepa-avatar"><img src="data:image/webp;base64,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" alt="Pepa"></div><strong id="pepaOrbLabel">Hola, cariño. ¿Qué hacemos hoy?</strong><div class="pepa-activity" id="pepaActivity" role="status" aria-live="polite"><span class="pepa-activity-dot"></span><span id="pepaActivityText">Estoy aquí, lista para ayudarte.</span><a id="pepaActivityLink" class="hidden" target="_blank" rel="noopener noreferrer">Abrir Spotify</a></div></div><div class="pepa-mode-choice" id="pepaModeChoice"><p>¿Cómo quieres hablar conmigo?</p><div><button type="button" id="pepaWriteMode">✍️ Escribir</button><button type="button" id="pepaVoiceMode">🎙️ Hablar</button></div></div><div class="pepa-messages" id="pepaMessages" aria-live="polite"><p class="pepa-bubble pepa-bot">¡Hola, cariño! Soy Pepa 😊 ¿Prefieres que hablemos o que me escribas?</p></div><form id="pepaForm" class="pepa-form hidden"><textarea id="pepaInput" rows="2" maxlength="2000" placeholder="Dime qué necesitas…" aria-label="Mensaje para Pepa"></textarea><button type="submit" id="pepaSend">Enviar</button><button type="button" id="pepaSpeakReplyText" disabled>🔊 Escuchar a Pepa</button><button type="button" id="pepaSwitchVoice">🎙️ Hablar</button></form><div class="pepa-voice-controls hidden" id="pepaVoiceControls"><button type="button" id="pepaListen">🎙️ Toca para hablar</button><button type="button" id="pepaSpeakReply" disabled>🔊 Escuchar a Pepa</button><button type="button" id="pepaStopVoice">Detener voz</button><button type="button" id="pepaSwitchWrite">✍️ Escribir</button></div><p class="pepa-voice-status" id="pepaVoiceStatus" aria-live="polite">Puedes cambiar entre escribir y hablar cuando quieras.</p><p class="pepa-hint">Pepa solo realizará acciones dentro de COLLOEXPRES que tú le pidas.</p></div>';
  const host=document.querySelector('.topbar');
  (host||document.body).append(panel);
  const launcher=document.getElementById("pepaLauncher"),chat=document.getElementById("pepaChat"),messages=document.getElementById("pepaMessages"),input=document.getElementById("pepaInput"),form=document.getElementById("pepaForm"),send=document.getElementById("pepaSend");
  document.body.append(chat); // El chat vive fuera de la cabecera para ocupar toda la pantalla sin recortes.
  const activity=document.getElementById("pepaActivity"),activityText=document.getElementById("pepaActivityText"),activityLink=document.getElementById("pepaActivityLink"),orbLabel=document.getElementById("pepaOrbLabel");
  function setPepaActivity(state,message,link){chat.dataset.pepaState=state;activityText.textContent=message;if(orbLabel)orbLabel.textContent=state==="listening"?"Te estoy escuchando…":state==="thinking"?"Estoy pensando…":state==="working"?"Estoy trabajando…":state==="done"?"¡Terminado!":state==="error"?"Necesito tu ayuda":"Hola, cariño. ¿Qué hacemos hoy?";if(link){activityLink.href=link;activityLink.classList.remove("hidden");}else{activityLink.removeAttribute("href");activityLink.classList.add("hidden");}}
  const speakReplyTextBtn=document.getElementById("pepaSpeakReplyText");const switchVoice=document.getElementById("pepaSwitchVoice"),switchWrite=document.getElementById("pepaSwitchWrite");const modeChoice=document.getElementById("pepaModeChoice"),writeMode=document.getElementById("pepaWriteMode"),voiceMode=document.getElementById("pepaVoiceMode"),voiceControls=document.getElementById("pepaVoiceControls"),listenBtn=document.getElementById("pepaListen"),speakReplyBtn=document.getElementById("pepaSpeakReply"),stopVoiceBtn=document.getElementById("pepaStopVoice"),voiceStatus=document.getElementById("pepaVoiceStatus");
  let interactionMode="choose",recognition=null;
  const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
  function chooseMode(mode){interactionMode=mode;chat.classList.toggle("pepa-voice-mode",mode==="voice");chat.classList.toggle("pepa-write-mode",mode==="write");modeChoice.classList.add("hidden");form.classList.toggle("hidden",mode!=="write");voiceControls.classList.toggle("hidden",mode!=="voice");messages.classList.toggle("hidden",mode==="voice");if(mode==="write"){form.style.setProperty("display","grid","important");form.style.setProperty("grid-template-columns","repeat(3,minmax(0,1fr))","important");form.style.setProperty("grid-template-rows","auto auto","important");form.style.setProperty("width","100%","important");form.style.setProperty("box-sizing","border-box","important");input.style.setProperty("grid-column","1 / -1","important");input.style.setProperty("width","100%","important");input.style.setProperty("min-width","0","important");input.style.setProperty("flex","none","important");document.getElementById("pepaSend").style.setProperty("grid-column","1","important");speakReplyTextBtn.style.setProperty("grid-column","2","important");switchVoice.style.setProperty("grid-column","3","important");voiceControls.classList.add("hidden");}voiceStatus.textContent=mode==="voice"?(SpeechRecognition?"Pepa te escucha. Toca el micrófono y dile qué necesitas.":"Este navegador no permite dictado por voz. Puedes volver a Escribir."): "Escríbeme y pulsa Enviar.";if(mode==="write")input.focus();}
  function stopListening(){if(recognition){try{recognition.stop();}catch(_){}}listenBtn.disabled=false;listenBtn.textContent="🎙️ Toca para hablar";}
  let lastPepaReply="";
  function speakPepa(text,manual=false){
    lastPepaReply=String(text||"");
    if(!lastPepaReply){voiceStatus.textContent="Todavía no tengo una respuesta para leer.";return;}
    if(!("speechSynthesis" in window)||!("SpeechSynthesisUtterance" in window)){
      voiceStatus.textContent="Este navegador no ofrece lectura de voz. Prueba a abrir COLLOEXPRES en Safari.";
      return;
    }
    speakReplyBtn.disabled=false;if(speakReplyTextBtn)speakReplyTextBtn.disabled=false;
    const synth=window.speechSynthesis;
    try{synth.cancel();synth.resume();}catch(_){}
    const utterance=new SpeechSynthesisUtterance(lastPepaReply);
    utterance.lang="es-ES";
    utterance.rate=1;
    utterance.pitch=1;
    const chooseSpanishVoice=()=>{
      const voices=synth.getVoices();
      const spanish=voices.filter(v=>/^es([_-]|$)/i.test(v.lang));
      return spanish.find(v=>/españa|spain|peninsular/i.test(v.name+" "+v.lang))||spanish[0]||null;
    };
    utterance.voice=chooseSpanishVoice();
    utterance.onstart=()=>{voiceStatus.textContent="Pepa te está hablando…";};
    utterance.onend=()=>{voiceStatus.textContent="Pepa terminó de hablar. Puedes volver a escucharla.";};
    utterance.onerror=(event)=>{
      const reason=event.error||"error de audio";
      voiceStatus.textContent="Chrome no pudo reproducir la voz ("+reason+"). Comprueba el volumen y vuelve a tocar Escuchar a Pepa.";
      setPepaActivity("error",voiceStatus.textContent);
    };
    voiceStatus.textContent="Preparando la voz de Pepa…";
    try{
      synth.cancel();
      synth.resume();
      if(!utterance.voice){
        const refreshVoice=()=>{if(!utterance.voice)utterance.voice=chooseSpanishVoice();};
        synth.addEventListener?.("voiceschanged",refreshVoice,{once:true});
      }
      synth.speak(utterance);
      synth.resume();
    }catch(error){voiceStatus.textContent="No se pudo iniciar el audio: "+error.message;}
  }
  speakReplyBtn.addEventListener("click",()=>speakPepa(lastPepaReply,true));
  if(speakReplyTextBtn)speakReplyTextBtn.addEventListener("click",()=>speakPepa(lastPepaReply,true));
  writeMode.addEventListener("click",()=>chooseMode("write"));voiceMode.addEventListener("click",()=>chooseMode("voice"));switchVoice.addEventListener("click",()=>chooseMode("voice"));switchWrite.addEventListener("click",()=>{stopListening();window.speechSynthesis?.cancel();chooseMode("write");});
  listenBtn.addEventListener("click",()=>{
    if(!SpeechRecognition){voiceStatus.textContent="Este navegador no ofrece reconocimiento de voz. Puedes usar Escribir.";return;}
    stopListening();
    recognition=new SpeechRecognition();
    recognition.lang="es-ES";
    recognition.interimResults=true;
    recognition.maxAlternatives=3;
    let finalTranscript="";
    let sent=false;
    recognition.onstart=()=>{
      listenBtn.disabled=true;
      listenBtn.textContent="👂 Te escucho…";
      setPepaActivity("listening","Te escucho. Puedes hablar con naturalidad.");
      voiceStatus.textContent="Te escucho…";
    };
    recognition.onresult=event=>{
      let interim="";
      for(let i=0;i<event.results.length;i++){
        const result=event.results[i];
        const phrase=result[0]&&result[0].transcript?result[0].transcript:"";
        if(result.isFinal)finalTranscript+=phrase+" ";
        else interim+=phrase;
      }
      const confirmed=finalTranscript.trim();
      if(confirmed&&!sent){
        sent=true;
        voiceStatus.textContent="He entendido: "+confirmed;
        sendMessage(confirmed);
        return;
      }
      if(interim)voiceStatus.textContent="Te estoy entendiendo: "+interim;
      else if(confirmed)voiceStatus.textContent="He entendido: "+confirmed;
    };
    recognition.onerror=event=>{
      const messages={
        "not-allowed":"Permite el acceso al micrófono en los ajustes del navegador.",
        "no-speech":"No he detectado voz. Acerca un poco el móvil y vuelve a hablar.",
        "audio-capture":"No encuentro el micrófono. Comprueba que esté disponible.",
        "network":"El reconocimiento de voz necesita conexión. Comprueba Internet.",
        "aborted":"Se ha detenido la escucha."
      };
      voiceStatus.textContent=messages[event.error]||"No he podido reconocer la voz ("+event.error+"). Inténtalo otra vez o escribe.";
      setPepaActivity("error",voiceStatus.textContent);
    };
    recognition.onend=()=>{
      listenBtn.disabled=false;
      listenBtn.textContent="🎙️ Toca para hablar";
      if(!sent&&interactionMode==="voice"&&finalTranscript.trim()){
        sent=true;
        sendMessage(finalTranscript.trim());
      }else if(!sent&&interactionMode==="voice"){
        voiceStatus.textContent="No he recibido una frase completa. Toca el micrófono y prueba otra vez.";
        setPepaActivity("error","No he recibido una frase completa.");
      }
    };
    try{recognition.start();}
    catch(_){voiceStatus.textContent="No se pudo iniciar el micrófono. Espera un momento y vuelve a tocar.";}
  }); 
  stopVoiceBtn.addEventListener("click",()=>{window.speechSynthesis?.cancel();stopListening();voiceStatus.textContent="He detenido la voz.";});
  function sendMessage(prompt){if(!prompt.trim())return;setPepaActivity("thinking","He recibido tu petición. Estoy pensando qué hacer.");send.disabled=true;send.textContent="…";say(prompt,"user");say("Déjame ayudarte, cariño…");const pending=messages.lastElementChild;
    fetch("/api/pepa",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({message:prompt,items:items.map(x=>({name:x.name,done:x.done})),page:document.querySelector(".book-page.active-page")?.dataset.page||"0",last_recipe:window.colloexpresLastRecipe||"",weekly_menu:[...document.querySelectorAll("#menuResults .day-card")].map(card=>({day:card.querySelector("h4")?.textContent||"",meals:[...card.querySelectorAll("p")].map(p=>p.textContent)}))})})
      .then(async response=>{const data=await response.json();if(!response.ok)throw new Error(data.error||"No pude responder ahora.");const actionText=await handleAction(data);const answer=[data.reply,actionText].filter(Boolean).join(" ");pending.remove();say(answer);if(!activityLink.getAttribute("href"))setPepaActivity("done",answer);if(interactionMode==="voice")speakPepa(answer);})
      .catch(error=>{pending.remove();say(error.message);setPepaActivity("error",error.message);})
      .finally(()=>{send.disabled=false;send.textContent="Enviar";input.focus();});
  }
  const pages={"inicio":"0","portada":"0","hacer menú":"1","menú":"1","menú semanal":"2","planificador":"2","comparación":"3","supermercados":"3","cesta":"4","lista":"4","compra":"4","folletos":"6","ofertas":"6","mis recetas":"9","recetas guardadas":"9","compras online":"compras-online","online":"compras-online"};
  function say(text,who="bot"){const p=document.createElement("p");p.className="pepa-bubble "+(who==="user"?"pepa-user":"pepa-bot");p.textContent=text;messages.append(p);messages.scrollTop=messages.scrollHeight;}
  function goPage(destination){const bookPage=document.querySelector('.book-page[data-page="'+destination+'"]');if(bookPage){const n=Number(destination);document.querySelectorAll(".book-page").forEach((p,i)=>{p.classList.toggle("active-page",i===n);p.setAttribute("aria-hidden",i===n?"false":"true");});const count=document.querySelector(".book-page-count");if(count)count.textContent=(n+1)+" / "+document.querySelectorAll(".book-page").length;const prev=document.querySelector(".book-prev"),next=document.querySelector(".book-next");if(prev)prev.disabled=n===0;if(next)next.disabled=n===document.querySelectorAll(".book-page").length-1;return true;}const section=document.getElementById(String(destination));if(section){section.scrollIntoView({behavior:"smooth",block:"start"});return true;}return false;}
  function addProducts(products){let count=0;(products||[]).slice(0,35).forEach(item=>{const name=typeof item==="string"?item:[item.quantity,item.name,item.size].filter(Boolean).join(" ").trim();if(name){items.push({id:crypto.randomUUID?.()||String(Date.now()+Math.random()),name,done:false});count++;}});render();return count;}
  async function handleAction(data){
    const action=data.action||"none",params=data.parameters||{};
    if(action==="navigate"){const key=String(params.page||"").toLowerCase();const destination=pages[key];if(!destination)return "No reconozco esa sección. Puedo abrir hacer menú, menú semanal, supermercados, cesta o folletos.";setPepaActivity("working","Abriendo la sección "+key+"…");if(!goPage(destination))return "No encuentro esa sección en esta versión de la app.";return "He abierto "+key+".";}
    if(action==="add_items"){setPepaActivity("working","Añadiendo los productos a tu cesta…");const count=addProducts(params.items||[]);if(count)goPage("4");return count?"He añadido "+count+" productos a tu cesta.":"No recibí productos para añadir.";}
    if(action==="generate_menu"){const prompt=String(params.prompt||"");if(!prompt)return "Dime para cuántas personas y qué preferencias tienes.";setPepaActivity("working","Abriendo el planificador y preparando tu menú…");goPage("1");const field=document.getElementById("menuPrompt");if(field)field.value=prompt;const btn=document.getElementById("menuBtn");if(btn)btn.click();return "He iniciado la preparación del menú. Lo verás en Hacer menú.";}
    if(action==="show_youtube"){const query=String(params.query||"");if(!query)return "Dime qué receta quieres ver.";window.colloexpresLastRecipe=query;const url="https://www.youtube.com/results?search_query="+encodeURIComponent(query+" receta paso a paso");setPepaActivity("done","He preparado la búsqueda de recetas. Pulsa el enlace para abrirla.",url);activityLink.textContent="Abrir YouTube";return "He preparado YouTube con recetas de "+query+". Pulsa el enlace para abrirlo.";}
    if(action==="open_spotify"){const query=String(params.query||"").trim();if(!query)return "Dime qué música quieres escuchar.";const url="https://open.spotify.com/search/"+encodeURIComponent(query);setPepaActivity("done","He preparado Spotify para: "+query+". Pulsa el enlace para abrirlo.",url);activityLink.textContent="Abrir Spotify";return "He preparado Spotify para "+query+". Pulsa el enlace verde para abrirlo.";}
    if(action==="amazon_search"){const query=String(params.query||items.filter(x=>!x.done).map(x=>x.name).join(" ")).trim();if(!query)return "La cesta está vacía. Primero preparemos la lista de productos.";const url="https://www.amazon.es/s?k="+encodeURIComponent(query);setPepaActivity("done","He preparado la búsqueda en Amazon. Pulsa el enlace para revisar los productos.",url);activityLink.textContent="Abrir Amazon";return "He preparado Amazon España con la búsqueda de tu lista. Pulsa el enlace para revisar los resultados y añadirlos tú.";}
    if(action==="show_list"){setPepaActivity("working","Abriendo tu lista de la compra…");goPage("4");return "Aquí tienes tu cesta. Tienes "+items.length+" productos.";}
    if(action==="none")return "";
    return "Puedo ayudarte con menús, listas, recetas de YouTube, Spotify y las secciones de la app.";
  }
  launcher.addEventListener("click",()=>{const open=chat.classList.toggle("hidden")===false;launcher.setAttribute("aria-expanded",String(open));if(open){modeChoice.classList.remove("hidden");form.classList.add("hidden");voiceControls.classList.add("hidden");interactionMode="choose";}});
  document.getElementById("pepaClose").addEventListener("click",()=>{chat.classList.add("hidden");launcher.setAttribute("aria-expanded","false");stopListening();window.speechSynthesis?.cancel();});
  form.addEventListener("submit",event=>{event.preventDefault();const prompt=input.value.trim();input.value="";sendMessage(prompt);});
})();
