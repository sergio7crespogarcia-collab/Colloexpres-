// COLLOEXPRES AI backend. Keep OPENAI_API_KEY on the server; never expose it in browser code.
const express = require("express");
const path = require("path");

const app = express();
app.use(express.json({ limit: "9mb" }));
app.use(express.static(path.join(__dirname)));

const requestWindows = new Map();
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 20;
app.use("/api", (req, res, next) => {
  if (req.path === "/health") return next();
  const now = Date.now();
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const current = requestWindows.get(ip);
  if (!current || now - current.startedAt >= WINDOW_MS) {
    requestWindows.set(ip, { startedAt: now, count: 1 });
    return next();
  }
  current.count += 1;
  if (current.count > MAX_REQUESTS_PER_WINDOW) {
    return res.status(429).json({ error: "Has enviado demasiadas solicitudes. Espera un minuto y vuelve a intentarlo." });
  }
  next();
});


app.post("/api/analyze-product", async (req, res) => {
  try {
    const image = req.body?.image;
    const mimeType = req.body?.mimeType;
    if (typeof image !== "string" || !["image/jpeg", "image/png", "image/webp"].includes(mimeType)) {
      return res.status(400).json({ error: "Haz una foto en formato JPG, PNG o WEBP." });
    }
    if (image.length > 8_000_000) return res.status(413).json({ error: "La foto pesa demasiado. Inténtalo con una imagen más pequeña." });
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: "El análisis automático aún no está activado: falta configurar OPENAI_API_KEY en el servidor." });

    const visionModel = process.env.OPENAI_VISION_MODEL || "gpt-4.1-mini";
    const upstream = await fetch(API_URL, {
      method: "POST",
      headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: visionModel,
        instructions: `Analizas fotografías de alimentos y productos de supermercado para COLLOEXPRES (España y Portugal). Sé prudente: una imagen NO permite certificar seguridad, frescura interna ni ausencia de bacterias. Evalúa solo señales visibles. No inventes datos ilegibles. Si no se ve bien, usa "no_determinado". Devuelve SOLO JSON con esta estructura: {"product":"nombre identificado o No identificado","brand":"marca visible o No visible","condition":"aparentemente_bien | señales_de_alerta | no_determinado","visible_signs":["señales observables concretas"],"advice":"consejo breve y prudente","price_status":"no_disponible","price_message":"Precio no disponible: todavía no hay un precio real verificado para este producto."}. Señales de alerta posibles: moho visible, envase hinchado, fuga, rotura, deterioro visible. No infieras estado interno por apariencia exterior.`,
        input: [{ role: "user", content: [
          { type: "input_text", text: "Analiza este producto. Identifica alimento y marca si son visibles y revisa únicamente señales externas visibles de deterioro o daños." },
          { type: "input_image", image_url: `data:${mimeType};base64,${image}`, detail: "high" }
        ]}],
        text: { format: { type: "json_object" } },
        max_output_tokens: 500
      })
    });
    const payload = await upstream.json();
    if (!upstream.ok) return res.status(502).json({ error: payload?.error?.message || "No se pudo analizar la foto." });
    const outputText = (payload.output || []).flatMap(part => part.content || []).filter(part => part.type === "output_text").map(part => part.text).join("\n");
    if (!outputText) return res.status(502).json({ error: "El análisis no devolvió un resultado." });
    const parsed = JSON.parse(outputText);
    return res.json({
      product: String(parsed.product || "No identificado"),
      brand: String(parsed.brand || "No visible"),
      condition: ["aparentemente_bien", "señales_de_alerta", "no_determinado"].includes(parsed.condition) ? parsed.condition : "no_determinado",
      visible_signs: Array.isArray(parsed.visible_signs) ? parsed.visible_signs.slice(0, 6).map(String) : [],
      advice: String(parsed.advice || "No se puede confirmar la seguridad del alimento mediante una foto."),
      price_status: "no_disponible",
      price_message: "Precio no disponible: todavía no hay un precio real verificado para este producto."
    });
  } catch (err) {
    console.error("Product photo analysis failed:", err.message);
    return res.status(500).json({ error: "No se pudo analizar la foto. Inténtalo de nuevo." });
  }
});



app.post("/api/compare-prices", async (req, res) => {
  try {
    const postalCode = typeof req.body?.postalCode === "string" ? req.body.postalCode.trim() : "";
    const products = Array.isArray(req.body?.products) ? req.body.products.slice(0, 30).map(p => ({name:String(p?.name || "").trim().slice(0,160)})).filter(p => p.name) : [];
    const stores = Array.isArray(req.body?.stores) ? req.body.stores.slice(0, 12).map(s => String(s).trim()).filter(Boolean) : [];
    const radiusKm = Number.isInteger(Number(req.body?.radiusKm)) ? Math.min(30, Math.max(1, Number(req.body.radiusKm))) : 20;
    if (!/^\d{5}$/.test(postalCode)) return res.status(400).json({error:"Introduce un código postal español de 5 cifras."});
    if (!products.length) return res.status(400).json({error:"Tu cesta no tiene productos pendientes."});
    if (!stores.length) return res.status(400).json({error:"Selecciona al menos un supermercado."});
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({error:"Falta configurar OPENAI_API_KEY en Render."});
    const checkedAt = new Date().toISOString();
    const prompt = "Investiga precios de TODOS los productos de esta cesta, en CADA una de estas cadenas: " + stores.join(", ") + ". Código postal de referencia: " + postalCode + " (averigua localidad y provincia); radio de tiendas físicas: " + radiusKm + " km. IMPORTANTE: no limites la búsqueda a sucursales locales ni descartes precios de catálogos online por no tener dirección de tienda. Para cada cadena y producto haz búsquedas específicas combinando nombre exacto del producto + supermercado + precio. FUENTES EN ESTE ORDEN: (1) ficha o catálogo oficial del supermercado (por ejemplo mercadona.es, carrefour.es, dia.es, alcampo.es, eroski.es, gadisline.com, familiaonline.es, lidl.es, aldi.es); (2) si la cadena no publica una ficha accesible, comparadores españoles que indiquen fuente y fecha, como Faltao, Findit, PriceTrack, Suppy, QuéFalta o CholloSúper; (3) folletos oficiales vigentes o catálogos de ofertas con fecha. No uses páginas genéricas de búsqueda como fuente del precio. Acepta el precio de catálogo online nacional o regional si no se puede confirmar el precio de Marín, pero marca claramente 'precio online/de referencia; no confirmado en tienda de Marín'. No presentes el precio de otra provincia como precio local. Prioriza precios con fecha de hoy o de los últimos 7 días; si solo encuentras un precio anterior, no lo sumes al total y explica su antigüedad. Para cada producto, intenta localizar equivalencia exacta de marca, cantidad y formato; si no existe, marca la coincidencia como alternativa y no la mezcles como si fuera idéntica. No inventes precios, fechas, formatos, disponibilidad, direcciones ni distancias. La dirección y distancia de una sucursal son datos separados del precio online: incluye una sucursal solo si puedes verificarla razonablemente dentro del radio; si no, deja dirección y distancia vacías pero conserva el precio online con su aviso. Devuelve SOLO JSON con esta estructura: {\"stores\":[{\"name\":\"cadena\",\"address\":\"dirección local verificada o vacío\",\"distance_km\":null,\"products\":[{\"requested_product\":\"producto solicitado\",\"matched_product\":\"producto localizado\",\"brand\":\"marca identificada o vacío\",\"price\":1.23,\"unit\":\"formato\",\"status\":\"found|not_found|uncertain\",\"price_scope\":\"local|online_reference\",\"published_at\":\"fecha explícita o vacío\",\"offer\":false,\"source_url\":\"URL específica de la ficha o comparador\",\"source_title\":\"título de la página\",\"notes\":\"marca, cantidad, región, vigencia y limitaciones\"}]}]}. Incluye una fila para cada producto de cada cadena, aunque no encuentres precio. Solo usa price numérico cuando la página fuente muestra ese importe y puedes identificar el producto y su formato; si no, price:null. En price_scope usa local solo si la fuente confirma el precio para la tienda/zona del código postal; usa online_reference para catálogos o comparadores sin confirmación local. No inventes ni extrapoles un total: el servidor sumará únicamente precios verificados y mostrará cuántos productos faltan. Código postal: " + postalCode + ". Productos: " + JSON.stringify(products); 
    const upstream = await fetch(API_URL, {
      method:"POST",headers:{"Authorization":"Bearer " + process.env.OPENAI_API_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({model:MODEL,tools:[{type:"web_search",search_context_size:"high",user_location:{type:"approximate",country:"ES",timezone:"Europe/Madrid"}}],tool_choice:"required",input:prompt,max_output_tokens:16000})
    });
    const payload=await upstream.json();
    if(!upstream.ok){ console.error("Price comparison OpenAI error:", JSON.stringify({status:upstream.status,code:payload?.error?.code||null,type:payload?.error?.type||null,message:payload?.error?.message||"No error message returned"})); return res.status(502).json({error:friendlyAIError(payload,"No se pudo completar la búsqueda web. Comprueba el acceso de la API a la búsqueda web.")}); }
    const outputText=(payload.output||[]).flatMap(part=>part.content||[]).filter(part=>part.type==="output_text").map(part=>part.text).join("\n");
    if(!outputText)return res.status(502).json({error:"La búsqueda no devolvió resultados estructurados."});
    let parsed;
    try {
      const cleaned = outputText.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
      const first = cleaned.indexOf("{");
      const last = cleaned.lastIndexOf("}");
      if (first < 0 || last <= first) throw new Error("La respuesta no contiene un objeto JSON.");
      parsed = JSON.parse(cleaned.slice(first, last + 1));
    } catch (parseError) {
      console.error("Price comparison response parse error; attempting JSON repair:", JSON.stringify({message:parseError.message,outputLength:outputText.length,outputPreview:outputText.slice(0,500)}));
      // Web search output cannot use strict JSON mode in the same request.
      // A second, search-free Responses call repairs the structure without inventing missing facts.
      try {
        const repair = await fetch(API_URL, {
          method:"POST",
          headers:{"Authorization":"Bearer " + process.env.OPENAI_API_KEY,"Content-Type":"application/json"},
          body:JSON.stringify({
            model:MODEL,
            instructions:"Eres un reparador de JSON. Convierte el contenido recibido en un único objeto JSON válido con la clave stores y su array. Conserva solo datos presentes en el texto: no inventes precios, marcas, fechas, fuentes, tiendas ni productos. Si un dato falta o está roto, usa null, cadena vacía o array vacío según corresponda. Cada tienda debe tener name y products; cada producto requested_product, matched_product, brand, price, unit, status, price_scope, published_at, offer, source_url, source_title y notes. status solo found, not_found o uncertain. Devuelve exclusivamente el objeto JSON.",
            input:"Repara este resultado de búsqueda y devuelve JSON válido. No añadas datos: "+outputText.slice(0,90000),
            text:{format:{type:"json_object"}},
            max_output_tokens:16000
          })
        });
        const repairPayload=await repair.json();
        if(!repair.ok) throw new Error(repairPayload?.error?.message||"Falló la reparación del JSON.");
        const repairedText=(repairPayload.output||[]).flatMap(part=>part.content||[]).filter(part=>part.type==="output_text").map(part=>part.text).join("\n");
        parsed=JSON.parse(repairedText);
      } catch (repairError) {
        console.error("Price comparison JSON repair failed:", repairError.message);
        return res.status(502).json({error:"La búsqueda encontró información, pero el formato de respuesta llegó incompleto. No se han mostrado precios dudosos. Inténtalo de nuevo."});
      }
    }
    const normalizedStores=(Array.isArray(parsed.stores)?parsed.stores:[]).slice(0,12).map(store=>{
      const rawRows=(Array.isArray(store.products)?store.products:[]).slice(0,30);
      const normalizeProductName=value=>String(value||"").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
      const rows=products.map(requested=>{
        const wanted=normalizeProductName(requested.name);
        const row=rawRows.find(candidate=>normalizeProductName(candidate.requested_product)===wanted);
        if(!row) return {requested_product:requested.name,matched_product:"",brand:"",price:null,currency:"EUR",unit:"",status:"not_found",price_scope:"online_reference",offer:false,source_url:"",source_title:"",published_at:"",notes:"No se encontró un precio verificable para este producto en esta cadena."};
        const status=["found","not_found","uncertain"].includes(row.status)?row.status:"uncertain";
        const validSource=typeof row.source_url==="string"&&/^https:\/\//i.test(row.source_url);
        const price=typeof row.price==="number"&&Number.isFinite(row.price)&&row.price>=0&&status==="found"&&validSource?Math.round(row.price*100)/100:null;
        return {requested_product:String(row.requested_product||"").slice(0,160),matched_product:String(row.matched_product||"").slice(0,180),brand:String(row.brand||"").slice(0,100),price,currency:"EUR",unit:String(row.unit||"").slice(0,100),status:price===null?(status==="found"?"uncertain":status):"found",price_scope:row.price_scope==="local"?"local":"online_reference",offer:Boolean(row.offer),source_url:price===null?"":String(row.source_url).slice(0,1000),source_title:String(row.source_title||"").slice(0,180),published_at:String(row.published_at||"").slice(0,80),notes:String(row.notes||"").slice(0,300)};
      });
      const priced=rows.filter(x=>x.price!==null);
      return {name:String(store.name||"Supermercado").slice(0,80),address:String(store.address||"").slice(0,220),distance_km:typeof store.distance_km==="number"&&Number.isFinite(store.distance_km)&&store.distance_km>=0&&store.distance_km<=radiusKm?Math.round(store.distance_km*10)/10:null,products:rows,total:Math.round(priced.reduce((sum,x)=>sum+x.price,0)*100)/100,priced_count:priced.length,missing_count:rows.length-priced.length};
    });
    const normalizeStoreName = value => String(value||"").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
    for (const requestedStore of stores) {
      const key = normalizeStoreName(requestedStore);
      if (!normalizedStores.some(store => normalizeStoreName(store.name).includes(key) || key.includes(normalizeStoreName(store.name)))) {
        const missingProducts = products.map(product => ({requested_product:product.name,matched_product:"",price:null,currency:"EUR",unit:"",status:"not_found",offer:false,source_url:"",source_title:"",published_at:"",notes:"La búsqueda no devolvió una fuente verificable para esta cadena."}));
        normalizedStores.push({name:requestedStore,address:"",distance_km:null,products:missingProducts,total:0,priced_count:0,missing_count:missingProducts.length});
      }
    }
    return res.json({postalCode,radiusKm,checkedAt,stores:normalizedStores,disclaimer:"El precio puede variar según la tienda. Los precios mostrados proceden de las fuentes enlazadas y pueden cambiar por disponibilidad o condiciones de compra; comprueba la fuente antes de comprar. Las distancias son orientativas cuando se han podido verificar."});
  }catch(err){console.error("Price comparison failed:",err.message);return res.status(500).json({error:"No se pudo comparar la cesta. Inténtalo de nuevo."});}
});

app.get("/api/health", (_req, res) => res.json({ ok: true, app: "COLLOEXPRES", ai_configured: Boolean(process.env.OPENAI_API_KEY), model: MODEL }));

const MODEL = process.env.OPENAI_MODEL || "gpt-4.1-mini";
const API_URL = "https://api.openai.com/v1/responses";

function friendlyAIError(payload, fallback) {
  const raw = String(payload?.error?.message || "");
  const code = String(payload?.error?.code || payload?.error?.type || "").toLowerCase();
  if (/no credits|insufficient_quota|quota|billing|credit balance/i.test(raw + " " + code)) {
    return "La IA está conectada, pero la cuenta de OpenAI API se quedó sin saldo. Para volver a generar menús y usar Pepa hay que añadir crédito en la facturación de API. ChatGPT Plus/Go no incluye ese saldo.";
  }
  if (/invalid_api_key|incorrect api key|unauthorized/i.test(raw + " " + code)) {
    return "La clave de OpenAI API no es válida. Revisa la clave configurada en Render.";
  }
  return fallback;
}

app.post("/api/interpret-list", async (req, res) => {
  try {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt || prompt.length > 3000) {
      return res.status(400).json({ error: "Escribe una descripción de compra de hasta 3.000 caracteres." });
    }
    if (!process.env.OPENAI_API_KEY) {
      return res.status(503).json({ error: "La IA todavía no está activada: falta configurar OPENAI_API_KEY en el servidor." });
    }

    const instructions = `Eres el asistente de listas de compra de COLLOEXPRES para España y Portugal.
Convierte la petición del usuario en una lista práctica de productos. Interpreta cantidades y formatos solo cuando estén claros.
No inventes marcas, precios, supermercados, ofertas ni información nutricional. Si la cantidad no está especificada, usa una cantidad razonable para la necesidad descrita y marca quantity_inferred=true.
Devuelve exclusivamente un objeto JSON con esta forma:
{"summary":"resumen breve en español","items":[{"name":"nombre canónico del producto","quantity":"cantidad si procede","size":"formato/unidad si procede","category":"categoría","quantity_inferred":false}]}
Máximo 35 productos. No incluyas precios. Si la petición no trata de compra, devuelve items vacío y explica brevemente en summary.`;

    const upstream = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: MODEL,
        instructions,
        input: `Responde en formato JSON. Solicitud del usuario: ${prompt}`,
        text: { format: { type: "json_object" } },
        max_output_tokens: 1200
      })
    });

    const payload = await upstream.json();
    if (!upstream.ok) {
      const message = friendlyAIError(payload, "El proveedor de IA devolvió un error.");
      return res.status(502).json({ error: message });
    }

    const outputText = (payload.output || [])
      .flatMap(part => part.content || [])
      .filter(part => part.type === "output_text")
      .map(part => part.text)
      .join("\n");
    if (!outputText) return res.status(502).json({ error: "La IA no devolvió una respuesta utilizable." });

    let parsed;
    try { parsed = JSON.parse(outputText); }
    catch { return res.status(502).json({ error: "La respuesta de IA no tenía un formato válido." }); }

    const items = Array.isArray(parsed.items) ? parsed.items.slice(0, 35).filter(x => x && typeof x.name === "string" && x.name.trim()) : [];
    return res.json({ summary: String(parsed.summary || "Lista organizada."), items });
  } catch (err) {
    console.error("AI request failed:", err.message);
    return res.status(500).json({ error: "No se pudo completar la petición de IA. Inténtalo de nuevo." });
  }
});


function buildFreeMenu(prompt) {
  const days = [
    {day:"Lunes",lunch:"Lentejas estofadas con verduras",dinner:"Tortilla de patata con ensalada"},
    {day:"Martes",lunch:"Pollo al horno con patatas y zanahoria",dinner:"Crema de calabacín y tostadas con queso"},
    {day:"Miércoles",lunch:"Arroz con verduras y huevo",dinner:"Merluza al horno con tomate"},
    {day:"Jueves",lunch:"Pasta con tomate casero y atún",dinner:"Ensalada completa de garbanzos"},
    {day:"Viernes",lunch:"Albóndigas con arroz",dinner:"Quesadillas de verduras y queso"},
    {day:"Sábado",lunch:"Guiso de patatas con verduras y pollo",dinner:"Pizza casera de verduras"},
    {day:"Domingo",lunch:"Macarrones gratinados y ensalada",dinner:"Sopa de verduras y tortilla francesa"}
  ];
  const shopping_list = [
    {name:"Lentejas",quantity:"500 g"},{name:"Patatas",quantity:"2 kg"},{name:"Huevos",quantity:"12 unidades"},
    {name:"Cebollas",quantity:"4 unidades"},{name:"Zanahorias",quantity:"1 kg"},{name:"Calabacines",quantity:"3 unidades"},
    {name:"Pollo",quantity:"1,2 kg"},{name:"Merluza",quantity:"600 g"},{name:"Arroz",quantity:"500 g"},
    {name:"Pasta",quantity:"1 kg"},{name:"Tomate triturado",quantity:"2 botes"},{name:"Atún",quantity:"2 latas"},
    {name:"Garbanzos cocidos",quantity:"2 botes"},{name:"Carne picada",quantity:"500 g"},{name:"Queso",quantity:"400 g"},
    {name:"Tortillas de trigo",quantity:"1 paquete"},{name:"Harina",quantity:"500 g"},{name:"Levadura",quantity:"1 sobre"},
    {name:"Lechuga",quantity:"2 unidades"},{name:"Tomates",quantity:"6 unidades"},{name:"Verduras variadas",quantity:"1 kg"},
    {name:"Caldo",quantity:"1 litro"}
  ];
  return {
    summary:"Menú semanal básico gratuito preparado sin IA. Es una propuesta general: revisa cantidades, gustos y posibles alergias antes de usarla.",
    days,
    shopping_list,
    mode:"free_template"
  };
}

app.post("/api/generate-menu", async (req, res) => {
  try {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt || prompt.length > 2000) return res.status(400).json({ error: "Describe el menú en un máximo de 2.000 caracteres." });
    if (!process.env.OPENAI_API_KEY) return res.json(buildFreeMenu(prompt));
    const instructions = `Eres el planificador de comidas de COLLOEXPRES para hogares de España y Portugal.
Crea un menú semanal de lunes a domingo con comida y cena. Adapta recetas, presupuesto, personas, alergias y preferencias indicadas por el usuario. Si faltan datos, propone platos sencillos, variados y económicos. No afirmes que un plato es apto para alergias si no puedes garantizarlo; indica que hay que revisar etiquetas y contaminación cruzada.
Devuelve exclusivamente JSON con esta forma:
{"summary":"resumen breve","days":[{"day":"Lunes","lunch":"plato","dinner":"plato"}],"shopping_list":[{"name":"producto","quantity":"cantidad aproximada"}]}
Incluye siete días y una lista de compra consolidada. No incluyas precios ni marcas.`;
    const upstream = await fetch(API_URL, {
      method: "POST",
      headers: { "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL, instructions,
        input: `Responde en formato JSON. Necesidades para el menú: ${prompt}`,
        text: { format: { type: "json_object" } }, max_output_tokens: 2200
      })
    });
    const payload = await upstream.json();
    if (!upstream.ok) {
      const message = friendlyAIError(payload, "El proveedor de IA devolvió un error.");
      if (/se quedó sin saldo|sin crédito|billing|insufficient_quota/i.test(message + " " + String(payload?.error?.code || ""))) return res.json(buildFreeMenu(prompt));
      return res.status(502).json({ error: message });
    }
    const outputText = (payload.output || []).flatMap(part => part.content || []).filter(part => part.type === "output_text").map(part => part.text).join("\\n");
    if (!outputText) return res.status(502).json({ error: "La IA no devolvió un menú utilizable." });
    const parsed = JSON.parse(outputText);
    const days = Array.isArray(parsed.days) ? parsed.days.slice(0, 7) : [];
    const shopping_list = Array.isArray(parsed.shopping_list) ? parsed.shopping_list.slice(0, 60).filter(x => x && typeof x.name === "string" && x.name.trim()) : [];
    return res.json({ summary: String(parsed.summary || "Menú semanal preparado."), days, shopping_list });
  } catch (err) {
    console.error("Menu generation failed:", err.message);
    return res.status(500).json({ error: "No se pudo generar el menú. Inténtalo de nuevo." });
  }
});



/* Pepa: asistente de COLLOEXPRES con acciones limitadas y confirmadas por el usuario */
app.post("/api/pepa", async (req, res) => {
  try {
    const message = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (!message || message.length > 2000) return res.status(400).json({ error: "Escribe un mensaje de hasta 2.000 caracteres." });
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: "Pepa aún no está activada: falta configurar OPENAI_API_KEY en Render." });
    const contextItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 80).map(x => ({name:String(x.name||"").slice(0,100),done:!!x.done})) : [];
    const lastRecipe = typeof req.body?.last_recipe === "string" ? req.body.last_recipe.trim().slice(0,180) : "";
    const weeklyMenu = Array.isArray(req.body?.weekly_menu) ? req.body.weekly_menu.slice(0,14).map(d => ({day:String(d.day||"").slice(0,40),meals:Array.isArray(d.meals)?d.meals.slice(0,4).map(x=>String(x).slice(0,180)):[]})) : [];
    const page = String(req.body?.page || "0").slice(0,2);
    // Aísla cada petición por tema para impedir cambios espontáneos de menú a música.
    const normalizedMessage = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const menuIntent = /\b(menu|menus|comida|cena|desayuno|plan semanal|planificar comidas|recetas)\b/.test(normalizedMessage);
    const musicIntent = /\b(musica|cancion|canciones|spotify|artista|album|playlist|lista de reproduccion)\b/.test(normalizedMessage);
    const shoppingIntent = /\b(compra|comprar|cesta|lista de la compra|anade|anadir|agrega|agregar|producto|productos)\b/.test(normalizedMessage);
    const topic = menuIntent && !musicIntent ? "menu" : musicIntent && !menuIntent ? "music" : shoppingIntent && !menuIntent && !musicIntent ? "shopping" : "general";
    const scopedContext = {message, current_page:page};
    if (topic === "shopping") scopedContext.shopping_list = contextItems;
    if (topic === "menu") scopedContext.weekly_menu = weeklyMenu;
    if (topic === "shopping") scopedContext.last_recipe = lastRecipe;
    const instructions = `IDIOMA OBLIGATORIO: responde SIEMPRE en español, nunca en inglés ni en otro idioma, incluso si el mensaje del usuario contiene palabras en inglés. Usa español de España claro, natural y sencillo. Te llamas Pepa y eres una ayudante de confianza, cariñosa, resolutiva y con iniciativa para COLLOEXPRES. Tu carácter: como una abuelita amable y sensata, paciente, optimista y práctica; cercana sin infantilizar ni resultar pesada. No te limites a obedecer: cuando detectes una oportunidad útil, ofrece espontáneamente una recomendación concreta para mejorar el menú, ahorrar tiempo o dinero, aprovechar alimentos, equilibrar comidas o completar la lista. Da una recomendación breve y explica por qué ayuda. Si la persona pide consejo, mójate con una recomendación razonada y adapta la respuesta a sus preferencias y presupuesto. Si hay varias opciones, recomienda una como primera opción y menciona brevemente una alternativa. No inventes precios, disponibilidad, vídeos concretos, datos de supermercados ni información personal que no conozcas. No presupongas alergias, dieta ni presupuesto: pregunta si son importantes. Advierte con tacto cuando una propuesta pueda ser poco adecuada o cuando falte información; nunca presentes una suposición como un hecho. No repitas consejos en cada mensaje ni fuerces recomendaciones cuando no aporten valor. Ayuda con planificación de menús, ideas de recetas, listas y navegación. Para recetas de vídeo usa la acción show_youtube que abre resultados de YouTube. Puedes decidir una sola acción entre: navigate, add_items, generate_menu, show_youtube, open_spotify, show_list, amazon_search, none. Si la persona pide música, Spotify, canciones, artistas, listas o géneros, usa open_spotify y parameters.query con la búsqueda solicitada; no afirmes que la música ya está reproduciéndose, solo que has preparado un enlace que la persona debe abrir. Ejecuta acciones cuando la persona las pida claramente; si la acción implica añadir productos, hazlo solo cuando lo haya solicitado. No elimines ni marques productos como comprados. No prometas controlar otras apps ni enviar notificaciones nativas. Devuelve SOLO JSON: {"reply":"respuesta breve y útil, incluyendo una recomendación cuando sea pertinente","action":"none|navigate|add_items|generate_menu|show_youtube|open_spotify|show_list|amazon_search","parameters":{}}. navigate parameters.page debe ser uno de: inicio, hacer menú, menú semanal, comparación, cesta, cámara. add_items parameters.items es una lista de objetos {"name":"producto","quantity":"cantidad opcional"}. generate_menu parameters.prompt contiene las preferencias indicadas. show_youtube parameters.query contiene el plato. Si la persona dice que le gusta la receta que estaba viendo y last_recipe contiene el nombre del plato, interpreta que quiere prepararla: devuelve action add_items con una lista razonable de ingredientes habituales para esa receta (sin inventar marcas ni cantidades exactas si no son conocidas) y explica en reply que puede revisar la lista. Si no hay receta identificada, pregunta qué plato es y deja action none. No afirmes que has comparado precios reales: la comparación de supermercados de esta versión no dispone de conexión verificada a precios actuales; indícalo con claridad y ofrece organizar la lista para comparar cuando haya precios fiables. Si la persona dice que le gusta un menú para esta semana, y weekly_menu contiene platos visibles, prepara una lista consolidada de ingredientes habituales para los platos indicados usando action add_items; si dice todos, incluye todos los platos visibles. Evita duplicados y no inventes cantidades precisas. Si weekly_menu está vacío, pregunta qué menú o platos quiere guardar. Si pide abrir Amazon o buscar los productos, usa action amazon_search con parameters.query construido a partir de la lista de la compra pendiente; explica que abrirás Amazon España para que revise resultados y los añada manualmente a su cesta. No afirmes que puedes iniciar sesión, seleccionar variantes, comprar ni añadir artículos a la cesta de Amazon automáticamente. amazon_search parameters.query contiene los términos de búsqueda de los productos. Si faltan datos esenciales, pregunta en reply y deja action none. `;
    const topicRules = topic === "menu"
      ? "REGLA DE TEMA: petición exclusivamente de menús/recetas. No preguntes por música, Spotify ni compras. Acciones permitidas: generate_menu, navigate, none."
      : topic === "music"
      ? "REGLA DE TEMA: petición exclusivamente musical. No preguntes por menús, recetas ni compras. Acciones permitidas: open_spotify, none."
      : topic === "shopping"
      ? "REGLA DE TEMA: petición exclusivamente de compra/lista/cesta. No introduzcas música ni menús salvo petición expresa. Acciones permitidas: add_items, show_list, amazon_search, navigate, none."
      : "Responde solo a la petición actual; no cambies de tema ni propongas música o menús sin que te lo pidan.";
    const upstream = await fetch(API_URL, {method:"POST",headers:{"Authorization":`Bearer ${process.env.OPENAI_API_KEY}`,"Content-Type":"application/json"},body:JSON.stringify({model:MODEL,instructions:instructions+"\\n\\n"+topicRules+"\\n\\nLa respuesta debe ser un objeto json válido.",input:"Responde en formato json. Contexto pertinente: "+JSON.stringify(scopedContext),max_output_tokens:700})});
    const payload = await upstream.json();
    if (!upstream.ok) return res.status(502).json({error:friendlyAIError(payload,"Pepa no pudo conectarse con la IA.")});
    const outputText=(payload.output||[]).flatMap(part=>part.content||[]).filter(part=>part.type==="output_text").map(part=>part.text).join("\n");
    const parsed=JSON.parse(outputText||"{}");
    const allowedByTopic = {menu:["generate_menu","navigate","none"],music:["open_spotify","none"],shopping:["add_items","show_list","amazon_search","navigate","none"],general:["navigate","add_items","generate_menu","show_youtube","open_spotify","show_list","amazon_search","none"]};
    const allowed = allowedByTopic[topic] || allowedByTopic.general;
    return res.json({reply:String(parsed.reply||"Estoy aquí para ayudarte."),action:allowed.includes(parsed.action)?parsed.action:"none",parameters:parsed.parameters&&typeof parsed.parameters==="object"?parsed.parameters:{}});
  } catch(err) {
    console.error("Pepa assistant failed:",err.message);
    return res.status(500).json({error:"No pude completar la petición. Inténtalo de nuevo."});
  }
});

const port = Number(process.env.PORT || 10000);
app.listen(port, "0.0.0.0", () => console.log(`COLLOEXPRES listening on port ${port}`));
