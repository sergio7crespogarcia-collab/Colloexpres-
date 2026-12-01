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


app.post("/api/compare-prices", async (req, res) => {
  try {
    const postalCode = typeof req.body?.postalCode === "string" ? req.body.postalCode.trim() : "";
    const products = Array.isArray(req.body?.products) ? req.body.products.slice(0, 30).map(p => ({ name: String(p?.name || "").trim().slice(0, 160) })).filter(p => p.name) : [];
    const stores = Array.isArray(req.body?.stores) ? req.body.stores.slice(0, 12).map(s => String(s).trim()).filter(Boolean) : [];
    const radiusKm = Number.isInteger(Number(req.body?.radiusKm)) ? Math.min(30, Math.max(1, Number(req.body.radiusKm))) : 20;
    if (!/^\d{5}$/.test(postalCode)) return res.status(400).json({ error: "Introduce un código postal español de 5 cifras." });
    if (!products.length) return res.status(400).json({ error: "Tu cesta no tiene productos pendientes." });
    if (!stores.length) return res.status(400).json({ error: "Selecciona al menos un supermercado." });
    if (!process.env.OPENAI_API_KEY) return res.status(503).json({ error: "Falta configurar OPENAI_API_KEY en Render." });

    const checkedAt = new Date().toISOString();
    const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const emptyStore = (name, reason) => ({
      name, address: "", distance_km: null,
      products: products.map(product => ({
        requested_product: product.name, matched_product: "", brand: "", price: null, currency: "EUR",
        unit: "", status: "not_found", price_scope: "online_reference", offer: false,
        source_url: "", source_title: "", published_at: "", notes: reason
      })),
      total: 0, priced_count: 0, missing_count: products.length
    });

    async function searchOneStore(storeName) {
      const prompt = "Investiga SOLO la cadena " + storeName + " para esta cesta. Código postal de referencia: " + postalCode +
        " (Marín, Pontevedra, si corresponde); radio de tiendas físicas: " + radiusKm + " km. Busca cada producto por separado, priorizando fichas y catálogos oficiales de " + storeName +
        "; si no hay ficha oficial accesible, usa comparadores españoles o folletos oficiales con fuente y fecha. No uses páginas genéricas de resultados como fuente de un precio. Acepta precios online nacionales o regionales si no puedes confirmar el precio en Marín, pero marca price_scope como online_reference y explícalo en notes. Usa price_scope local solo si la fuente confirma el precio para la zona o tienda del código postal. No presentes precios de otra provincia como locales. Prioriza precios de hoy o de los últimos 7 días; precios más antiguos no se suman y deben quedar como uncertain o not_found con la antigüedad explicada. Respeta marca, cantidad y formato; si es una alternativa, indícalo claramente y no la presentes como coincidencia exacta. No inventes precios, marcas, fechas, disponibilidad, direcciones, distancias ni enlaces. Devuelve un único objeto JSON con esta forma: {\"name\":\"" + storeName +
        "\",\"address\":\"dirección local verificada o vacío\",\"distance_km\":null,\"products\":[{\"requested_product\":\"nombre EXACTO de la solicitud\",\"matched_product\":\"producto localizado\",\"brand\":\"marca o vacío\",\"price\":1.23,\"unit\":\"formato\",\"status\":\"found|not_found|uncertain\",\"price_scope\":\"local|online_reference\",\"published_at\":\"fecha explícita o vacío\",\"offer\":false,\"source_url\":\"URL https específica de la ficha\",\"source_title\":\"título de la fuente\",\"notes\":\"coincidencia, región, vigencia y limitaciones\"}]}. Incluye exactamente una fila por producto y conserva requested_product exactamente como aparece abajo. Usa price numérico únicamente si la fuente muestra ese importe y permite identificar producto y formato; en otro caso usa null. Productos: " + JSON.stringify(products);

      const upstream = await fetch(API_URL, {
        method: "POST",
        headers: { "Authorization": "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({
          model: MODEL,
          tools: [{ type: "web_search", search_context_size: "high", user_location: { type: "approximate", country: "ES", timezone: "Europe/Madrid" } }],
          tool_choice: "required", input: prompt, max_output_tokens: 8000
        })
      });
      const payload = await upstream.json();
      if (!upstream.ok) {
        console.error("Price comparison store search error:", storeName, JSON.stringify({
          status: upstream.status, code: payload?.error?.code || null,
          type: payload?.error?.type || null, message: payload?.error?.message || "No error message returned"
        }));
        throw new Error(friendlyAIError(payload, "Falló la búsqueda de " + storeName + "."));
      }
      const outputText = (payload.output || []).flatMap(part => part.content || [])
        .filter(part => part.type === "output_text").map(part => part.text).join("\n");
      if (!outputText) throw new Error("La búsqueda de " + storeName + " no devolvió texto.");

      function parseStoreJson(text) {
        const fence = new RegExp("^" + String.fromCharCode(96) + "{3}(?:json)?\\s*", "i");
        const cleaned = String(text || "").trim().replace(fence, "").replace(new RegExp("\\s*" + String.fromCharCode(96) + "{3}$"), "");
        const first = cleaned.indexOf("{");
        const last = cleaned.lastIndexOf("}");
        if (first < 0 || last <= first) throw new Error("No se encontró un objeto JSON completo.");
        return JSON.parse(cleaned.slice(first, last + 1));
      }

      let parsed;
      try {
        parsed = parseStoreJson(outputText);
      } catch (parseError) {
        console.error("Price comparison store JSON parse error:", storeName, parseError.message);
        const repair = await fetch(API_URL, {
          method: "POST",
          headers: { "Authorization": "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: MODEL,
            instructions: "Convierte el texto en un único objeto JSON válido para una sola cadena de supermercado. Conserva solo datos explícitos. No inventes precios, marcas, fechas, fuentes, productos ni direcciones. Cada producto debe tener requested_product, matched_product, brand, price, unit, status, price_scope, published_at, offer, source_url, source_title y notes. Devuelve solo JSON.",
            input: "Repara únicamente la estructura JSON de esta respuesta, sin completar datos ausentes: " + outputText.slice(0, 50000),
            text: { format: { type: "json_object" } }, max_output_tokens: 8000
          })
        });
        const repairPayload = await repair.json();
        if (!repair.ok) throw new Error(repairPayload?.error?.message || "No se pudo reparar la respuesta de " + storeName + ".");
        const repairedText = (repairPayload.output || []).flatMap(part => part.content || [])
          .filter(part => part.type === "output_text").map(part => part.text).join("\n");
        parsed = parseStoreJson(repairedText);
      }

      const storeData = parsed.store || (Array.isArray(parsed.stores) ? parsed.stores[0] : parsed);
      const rawRows = Array.isArray(storeData.products) ? storeData.products : [];
      const rows = products.map(requested => {
        const wanted = normalize(requested.name);
        const row = rawRows.find(candidate => normalize(candidate?.requested_product) === wanted);
        if (!row) return {
          requested_product: requested.name, matched_product: "", brand: "", price: null, currency: "EUR",
          unit: "", status: "not_found", price_scope: "online_reference", offer: false,
          source_url: "", source_title: "", published_at: "",
          notes: "La búsqueda de esta cadena no devolvió un resultado verificable para este producto."
        };
        const status = ["found", "not_found", "uncertain"].includes(row.status) ? row.status : "uncertain";
        const validSource = typeof row.source_url === "string" && /^https:\/\//i.test(row.source_url);
        const price = typeof row.price === "number" && Number.isFinite(row.price) && row.price >= 0 && status === "found" && validSource
          ? Math.round(row.price * 100) / 100 : null;
        return {
          requested_product: requested.name,
          matched_product: String(row.matched_product || "").slice(0, 180),
          brand: String(row.brand || "").slice(0, 100),
          price, currency: "EUR", unit: String(row.unit || "").slice(0, 100),
          status: price === null ? (status === "found" ? "uncertain" : status) : "found",
          price_scope: row.price_scope === "local" ? "local" : "online_reference",
          offer: Boolean(row.offer), source_url: price === null ? "" : row.source_url.slice(0, 1000),
          source_title: String(row.source_title || "").slice(0, 180),
          published_at: String(row.published_at || "").slice(0, 80),
          notes: String(row.notes || "").slice(0, 300)
        };
      });
      const priced = rows.filter(row => row.price !== null);
      return {
        name: storeName, address: String(storeData.address || "").slice(0, 220),
        distance_km: typeof storeData.distance_km === "number" && Number.isFinite(storeData.distance_km) && storeData.distance_km >= 0 && storeData.distance_km <= radiusKm
          ? Math.round(storeData.distance_km * 10) / 10 : null,
        products: rows, total: Math.round(priced.reduce((sum, row) => sum + row.price, 0) * 100) / 100,
        priced_count: priced.length, missing_count: rows.length - priced.length
      };
    }

    // Limita la concurrencia para no lanzar nueve búsquedas pesadas a la vez.
    const results = new Array(stores.length);
    let nextIndex = 0;
    async function worker() {
      while (true) {
        const index = nextIndex++;
        if (index >= stores.length) return;
        const storeName = stores[index];
        try {
          results[index] = await searchOneStore(storeName);
        } catch (error) {
          console.error("Price comparison isolated store failure:", storeName, error.message);
          results[index] = emptyStore(storeName, "No se pudo verificar esta cadena en esta consulta. Las demás cadenas se muestran por separado.");
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(3, stores.length) }, () => worker()));
    return res.json({
      postalCode, radiusKm, checkedAt, stores: results,
      failedStores: results.filter(store => store.priced_count === 0).map(store => store.name),
      disclaimer: "El precio puede variar según la tienda. Los precios mostrados proceden de las fuentes enlazadas y pueden cambiar por disponibilidad o condiciones de compra; comprueba la fuente antes de comprar. Los precios online de referencia no garantizan el importe en la tienda local. Las distancias son orientativas cuando se han podido verificar."
    });
  } catch (err) {
    console.error("Price comparison failed:", err.message);
    return res.status(500).json({ error: "No se pudo comparar la cesta. Inténtalo de nuevo." });
  }
});


app.post("/api/analyze-product", async (req, res) => {
  try {
    const image = typeof req.body?.image === "string" ? req.body.image.trim() : "";
    const mimeType = typeof req.body?.mimeType === "string" ? req.body.mimeType.trim().toLowerCase() : "";
    const supportedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
    if (!supportedTypes.has(mimeType)) {
      return res.status(400).json({ error: "Formato de imagen no compatible. Usa JPG, PNG o WebP." });
    }
    const base64 = image.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "");
    if (!base64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 === 1) {
      return res.status(400).json({ error: "La imagen no tiene un contenido válido." });
    }
    if (base64.length > 8 * 1024 * 1024) {
      return res.status(413).json({ error: "La imagen es demasiado grande. El máximo son 6 MB." });
    }
    if (!process.env.OPENAI_API_KEY) {
      return res.status(503).json({ error: "El análisis de productos todavía no está activado: falta configurar OPENAI_API_KEY en Render." });
    }

    const upstream = await fetch(API_URL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${process.env.OPENAI_API_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: MODEL,
        instructions: "Analiza la fotografía de un producto de supermercado. Responde en español de España, sin inventar datos que no sean legibles. Identifica el producto, marca y formato solo si se ven con claridad; describe brevemente lo observado y señala cualquier incertidumbre. No afirmes precios ni información nutricional que no aparezcan en la imagen.",
        input: [{
          role: "user",
          content: [
            { type: "input_text", text: "Identifica el producto de esta fotografía y resume la información visible." },
            { type: "input_image", image_url: `data:${mimeType};base64,${base64}` }
          ]
        }],
        max_output_tokens: 500
      })
    });

    const payload = await upstream.json();
    if (!upstream.ok) {
      return res.status(502).json({ error: friendlyAIError(payload, "No se pudo analizar la imagen. Inténtalo de nuevo.") });
    }
    const outputText = (payload.output || [])
      .flatMap(part => part.content || [])
      .filter(part => part.type === "output_text")
      .map(part => part.text)
      .join("\\n").trim();
    if (!outputText) return res.status(502).json({ error: "La IA no devolvió un análisis utilizable." });
    return res.json({ ok: true, analysis: outputText });
  } catch (err) {
    console.error("Product image analysis failed:", err.message);
    return res.status(500).json({ error: "No se pudo analizar el producto. Inténtalo de nuevo." });
  }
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
  if (/thermomix/i.test(String(prompt||""))) return null;
  const normalize = value => String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const text = normalize(prompt);
  const field = label => {
    const match = text.match(new RegExp(normalize(label) + "\\s*:\\s*([^\\.\\n]+)"));
    return match ? match[1].trim() : "";
  };
  const diet = field("Tipo de alimentación");
  const vegetables = field("Verduras");
  const allergyText = field("Alergias o intolerancias declaradas");
  const avoidText = field("Alimentos que no quiere");
  const proteinText = field("Proteínas preferidas");
  const hasRestrictions = (diet && !/omnívora|sin preferencia|no indicada/.test(diet))
    || (vegetables && !/sin preferencia|no indicada/.test(vegetables))
    || (allergyText && !/ninguna indicada|ninguna|no indicada/.test(allergyText))
    || (avoidText && !/ninguno indicado|ninguno|no indicado/.test(avoidText))
    || (proteinText && !/sin preferencia especial|sin preferencia|no indicada/.test(proteinText));

  const recipes = [
    {name:"Pollo al horno con patata y zanahoria",kcal:520,tags:["pollo","carne","verduras"],allergens:[],ingredients:["Pollo","Patatas","Zanahorias","Aceite de oliva"]},
    {name:"Merluza al horno con patata",kcal:390,tags:["pescado","verduras"],allergens:["pescado"],ingredients:["Merluza","Patatas","Limón","Aceite de oliva"]},
    {name:"Tortilla de patata con ensalada",kcal:460,tags:["huevo","verduras"],allergens:["huevo"],ingredients:["Huevos","Patatas","Lechuga","Tomate"]},
    {name:"Arroz con pollo y verduras",kcal:510,tags:["pollo","carne","verduras"],allergens:[],ingredients:["Arroz","Pollo","Pimiento","Zanahoria"]},
    {name:"Salmón a la plancha con arroz",kcal:540,tags:["pescado"],allergens:["pescado"],ingredients:["Salmón","Arroz","Limón"]},
    {name:"Lomo de cerdo con patatas asadas",kcal:560,tags:["carne"],allergens:[],ingredients:["Lomo de cerdo","Patatas","Ajo"]},
    {name:"Garbanzos guisados con espinacas",kcal:430,tags:["legumbres","vegano","vegetariano","verduras"],allergens:[],ingredients:["Garbanzos","Espinacas","Tomate","Cebolla"]},
    {name:"Ensalada templada de quinoa y verduras",kcal:410,tags:["vegano","vegetariano","verduras"],allergens:[],ingredients:["Quinoa","Calabacín","Pimiento","Tomate"]},
    {name:"Bacalao con tomate y arroz",kcal:470,tags:["pescado"],allergens:["pescado"],ingredients:["Bacalao","Tomate","Arroz"]},
    {name:"Ternera guisada con patata",kcal:590,tags:["carne"],allergens:[],ingredients:["Ternera","Patatas","Zanahorias","Cebolla"]},
    {name:"Huevos revueltos con champiñones y patata",kcal:420,tags:["huevo","vegetariano","verduras"],allergens:["huevo"],ingredients:["Huevos","Champiñones","Patatas"]},
    {name:"Pechuga de pollo a la plancha con arroz",kcal:440,tags:["pollo","carne"],allergens:[],ingredients:["Pechuga de pollo","Arroz","Limón"]},
    {name:"Lentejas estofadas con verduras",kcal:450,tags:["legumbres","vegano","vegetariano","verduras"],allergens:[],ingredients:["Lentejas","Zanahorias","Cebolla","Tomate"]},
    {name:"Pisto casero con huevo",kcal:390,tags:["huevo","vegetariano","verduras"],allergens:["huevo"],ingredients:["Huevos","Calabacín","Berenjena","Pimiento","Tomate"]},
    {name:"Dorada al horno con limón",kcal:430,tags:["pescado"],allergens:["pescado"],ingredients:["Dorada","Limón","Patatas"]},
    {name:"Tofu salteado con arroz",kcal:460,tags:["vegano","vegetariano"],allergens:["soja"],ingredients:["Tofu","Arroz","Zanahoria"]},
    {name:"Ensalada de alubias con tomate",kcal:380,tags:["legumbres","vegano","vegetariano","verduras"],allergens:[],ingredients:["Alubias","Tomate","Cebolla","Aceite de oliva"]},
    {name:"Pavo al horno con boniato",kcal:490,tags:["carne"],allergens:[],ingredients:["Pavo","Boniato","Aceite de oliva"]},
    {name:"Crema de calabacín y huevo cocido",kcal:350,tags:["huevo","vegetariano","verduras"],allergens:["huevo"],ingredients:["Calabacín","Patata","Huevo"]},
    {name:"Arroz con verduras y garbanzos",kcal:470,tags:["legumbres","vegano","vegetariano","verduras"],allergens:[],ingredients:["Arroz","Garbanzos","Pimiento","Zanahoria"]}
  ];
  const allergenRules = [
    ["gluten",["gluten","trigo","cebada","centeno","avena"]],
    ["lactosa",["lactosa","leche","lacteos"]],
    ["leche",["leche","lacteos","lactosa"]],
    ["huevo",["huevo"]],
    ["pescado",["pescado"]],
    ["marisco",["marisco","crustaceos","moluscos"]],
    ["frutos secos",["frutos secos","nueces","almendras","avellanas","cacahuetes"]],
    ["cacahuete",["cacahuete","mani"]],
    ["soja",["soja"]],
    ["sesamo",["sesamo"]]
  ];
  const excludedAllergens = new Set();
  for (const [key, values] of allergenRules) if (values.some(v => allergyText.includes(v))) excludedAllergens.add(key);
  const excludedWords = avoidText.split(/[,;]+/).map(x => x.trim()).filter(x => x.length >= 3);
  const isVegetarian = /vegetariana/.test(diet) && !/vegana/.test(diet);
  const isVegan = /vegana/.test(diet);
  const isPescetarian = /pescetariana/.test(diet);
  const preferred = [];
  if (proteinText.includes("pollo")) preferred.push("pollo");
  if (proteinText.includes("otras carnes")) preferred.push("carne");
  if (proteinText.includes("pescado")) preferred.push("pescado");
  if (proteinText.includes("huevos")) preferred.push("huevo");
  if (proteinText.includes("legumbres")) preferred.push("legumbres");
  const allowVegetables = !/ninguna|no quiero verduras/.test(vegetables);
  const filtered = recipes.filter(recipe => {
    if (recipe.allergens.some(a => excludedAllergens.has(a))) return false;
    const recipeText = normalize(recipe.name + " " + recipe.ingredients.join(" "));
    if (excludedWords.some(word => recipeText.includes(word))) return false;
    if (isVegan && !recipe.tags.includes("vegano")) return false;
    if (isVegetarian && !recipe.tags.includes("vegetariano")) return false;
    if (isPescetarian && (recipe.tags.includes("carne") || recipe.tags.includes("pollo"))) return false;
    if (!allowVegetables && recipe.tags.includes("verduras")) return false;
    if (preferred.length && !preferred.some(tag => recipe.tags.includes(tag)) && !recipe.tags.includes("vegano") && !recipe.tags.includes("vegetariano")) return false;
    return true;
  });
  if (hasRestrictions && filtered.length < 4) return null;
  const shuffled = [...(filtered.length ? filtered : recipes)];
  for (let i=shuffled.length-1;i>0;i--) { const j=Math.floor(Math.random()*(i+1)); [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]]; }
  const selected = Array.from({length:14},(_,i)=>shuffled[i % shuffled.length]);
  const days = Array.from({length:7},(_,i)=>{
    const lunch=selected[i*2], dinner=selected[i*2+1];
    return {day:["Lunes","Martes","Miércoles","Jueves","Viernes","Sábado","Domingo"][i],
      lunch:lunch.name,lunch_kcal:lunch.kcal,dinner:dinner.name,dinner_kcal:dinner.kcal,daily_kcal:lunch.kcal+dinner.kcal};
  });
  const ingredientMap = new Map();
  selected.forEach(recipe=>recipe.ingredients.forEach(name=>ingredientMap.set(normalize(name),name)));
  const shopping_list=[...ingredientMap.values()].map(name=>({name,quantity:"Cantidad según raciones y receta"}));
  return {
    summary:"Menú semanal de respaldo sin IA, creado a partir de recetas predefinidas y filtrado según las preferencias indicadas. Las calorías son aproximadas por ración. Revisa siempre etiquetas, trazas y contaminación cruzada: este filtro no garantiza seguridad frente a alérgenos.",
    days,shopping_list,mode:"filtered_template",
    nutrition_note:"Calorías aproximadas por persona y ración; el subtotal incluye comida y cena."
  };
}

app.post("/api/generate-menu", async (req, res) => {
  try {
    const prompt = typeof req.body?.prompt === "string" ? req.body.prompt.trim() : "";
    if (!prompt || prompt.length > 2000) return res.status(400).json({ error: "Describe el menú en un máximo de 2.000 caracteres." });
    if (!process.env.OPENAI_API_KEY) {
      const fallback = buildFreeMenu(prompt);
      if (!fallback) return res.status(503).json({ error: /thermomix/i.test(prompt) ? "La generación de menús Thermomix necesita la IA activa. Configura OPENAI_API_KEY en el servidor para crear recetas compatibles con tu modelo; no mostraremos un menú genérico." : "No tenemos suficientes recetas de respaldo que encajen con todas esas restricciones. No vamos a mostrarte un menú que pueda incumplirlas. Prueba a flexibilizar alguna preferencia no relacionada con alergias o intolerancias." });
      return res.json(fallback);
    }
    const varietyStyles = [
      "Prioriza cocina mediterránea y platos caseros tradicionales, con recetas de temporada.",
      "Da protagonismo a verduras, legumbres y pescado, con preparaciones sencillas.",
      "Combina recetas españolas y portuguesas con algunas ideas internacionales fáciles.",
      "Prioriza variedad de técnicas: horno, plancha, guisos, salteados, ensaladas y platos de cuchara.",
      "Propón una semana creativa y económica, aprovechando ingredientes comunes sin repetir platos."
    ];
    const varietyStyle = varietyStyles[Math.floor(Math.random() * varietyStyles.length)];
    const variationId = Math.random().toString(36).slice(2, 10);
    const instructions = [
      "Eres el planificador de comidas de COLLOEXPRES para hogares de España y Portugal.",
      "VARIEDAD OBLIGATORIA: no reutilices una plantilla fija ni repitas siempre el mismo menú. Cada solicitud debe producir una semana realmente distinta. Cambia los platos concretos, las proteínas principales, las guarniciones, las verduras y las técnicas de cocción. No repitas ningún plato dentro de la misma semana ni uses combinaciones genéricas idénticas. Si el usuario no exige lo contrario, evita que comida y cena sean del mismo ingrediente principal.",
      "Enfoque culinario para esta generación: " + varietyStyle + " Código de variación: " + variationId + ".",
      "Crea un menú semanal de lunes a domingo con comida y cena. Cuando el usuario pida Thermomix, todas las comidas y cenas deben ser recetas que puedan cocinarse con Thermomix; añade dentro del texto de cada plato ingredientes principales y parámetros orientativos de tiempo, temperatura y velocidad/modo. No inventes compatibilidad con accesorios o modelos concretos; si no se indica modelo, ofrece parámetros generales que el usuario debe comprobar. La lista de compra debe incluir los ingredientes necesarios. RESPETA ESTRICTAMENTE las preferencias dietéticas, ingredientes excluidos y alergias/intolerancias declaradas. Si se indica vegetariana, no incluyas carne ni pescado; si vegana, no incluyas ningún producto animal; si pescetariana, no incluyas carne. Ajusta la presencia de verduras y proteínas a lo solicitado. Excluye de todos los platos los ingredientes señalados como alergias o intolerancias, incluidos ingredientes ocultos evidentes en salsas y preparados. Nunca afirmes que un plato es seguro o libre de trazas: advierte siempre que hay que revisar etiquetas, trazas y contaminación cruzada con el fabricante. Si una petición es contradictoria, pide aclaración en vez de improvisar. Adapta también presupuesto, personas y demás preferencias. Si faltan datos, propone platos sencillos, variados y económicos.",
      "ESTIMACIÓN NUTRICIONAL OBLIGATORIA: para cada comida y cena incluye lunch_kcal y dinner_kcal, respectivamente, como número entero de kilocalorías aproximadas POR RACIÓN (por persona), calculadas según una ración razonable y los ingredientes descritos. No presentes la cifra como exacta ni como consejo médico. daily_kcal debe ser la suma de comida y cena por persona; el servidor la recalculará. No incluyas desayuno ni tentempiés en ese total.",
      "Devuelve exclusivamente JSON con esta forma: {\"summary\":\"resumen breve que aclare que las calorías son estimadas por ración\",\"days\":[{\"day\":\"Lunes\",\"lunch\":\"plato\",\"lunch_kcal\":450,\"dinner\":\"plato\",\"dinner_kcal\":350,\"daily_kcal\":800}],\"shopping_list\":[{\"name\":\"producto\",\"quantity\":\"cantidad aproximada\"}]}. Incluye siete días y una lista de compra consolidada. No incluyas precios ni marcas."
    ].join("\n");
    const upstream = await fetch(API_URL, {
      method: "POST",
      headers: { "Authorization": "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL, instructions,
        input: "Responde en formato JSON. Necesidades para el menú: " + prompt,
        text: { format: { type: "json_object" } }, max_output_tokens: 2600
      })
    });
    const payload = await upstream.json();
    if (!upstream.ok) {
      const message = friendlyAIError(payload, "El proveedor de IA devolvió un error.");
      if (/se quedó sin saldo|sin crédito|billing|insufficient_quota/i.test(message + " " + String(payload?.error?.code || ""))) {
        const fallback = buildFreeMenu(prompt);
        if (!fallback) return res.status(503).json({ error: /thermomix/i.test(prompt) ? "La IA no está disponible para crear un menú Thermomix ahora. No mostraremos recetas genéricas que puedan no ser compatibles con tu máquina." : "La IA no tiene saldo y no hay suficientes recetas de respaldo compatibles con todas tus restricciones. No vamos a mostrarte un menú que pueda incumplirlas." });
        return res.json(fallback);
      }
      return res.status(502).json({ error: message });
    }
    const outputText = (payload.output || []).flatMap(part => part.content || []).filter(part => part.type === "output_text").map(part => part.text).join("\n");
    if (!outputText) return res.status(502).json({ error: "La IA no devolvió un menú utilizable." });
    const parsed = JSON.parse(outputText);
    const validKcal = value => Number.isInteger(value) && value >= 30 && value <= 2500 ? value : null;
    const days = (Array.isArray(parsed.days) ? parsed.days.slice(0, 7) : []).map(day => {
      const lunch_kcal = validKcal(day?.lunch_kcal);
      const dinner_kcal = validKcal(day?.dinner_kcal);
      return {
        day: String(day?.day || "").slice(0, 30),
        lunch: String(day?.lunch || "").slice(0, 180), lunch_kcal,
        dinner: String(day?.dinner || "").slice(0, 180), dinner_kcal,
        daily_kcal: lunch_kcal !== null && dinner_kcal !== null ? lunch_kcal + dinner_kcal : null
      };
    });
    const shopping_list = Array.isArray(parsed.shopping_list) ? parsed.shopping_list.slice(0, 60).filter(x => x && typeof x.name === "string" && x.name.trim()) : [];
    return res.json({
      summary: String(parsed.summary || "Menú semanal preparado. Las calorías son estimaciones por ración."),
      days, shopping_list,
      nutrition_note: "Calorías aproximadas por persona y ración. El subtotal diario incluye únicamente comida y cena, no desayuno ni tentempiés."
    });
  } catch (err) {
    console.error("Menu generation failed:", err.message);
    return res.status(500).json({ error: "No se pudo generar el menú. Inténtalo de nuevo." });
  }
});


/* Pepa: asistente de COLLOEXPRES con acciones limitadas y confirmadas por el usuario */
/* Pepa gratuita: respuestas locales y acciones limitadas, sin llamadas a proveedores de IA ni claves API. */
app.post("/api/pepa", (req, res) => {
  try {
    const message = typeof req.body?.message === "string" ? req.body.message.trim().slice(0, 2000) : "";
    if (!message) return res.status(400).json({ error: "Escribe un mensaje para Pepa." });
    const normalized = message.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const page = String(req.body?.page || "0").slice(0, 2);
    const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 80) : [];
    const reply = (text, action = "none", parameters = {}) => res.json({ reply: text, action, parameters });
    const pageAliases = [
      { terms: ["inicio", "portada", "home"], page: "inicio", label: "Inicio" },
      { terms: ["hacer menu", "crear menu", "planificar menu"], page: "hacer menú", label: "Hacer menú" },
      { terms: ["menu semanal", "planificador", "semana"], page: "menú semanal", label: "Menú semanal" },
      { terms: ["comparacion", "comparar precios", "supermercados", "precios"], page: "comparación", label: "Comparación de supermercados" },
      { terms: ["cesta", "lista", "lista de compra", "lista de la compra"], page: "cesta", label: "Cesta de la compra" },
      { terms: ["folletos", "ofertas"], page: "folletos", label: "Folletos y ofertas" },
      { terms: ["recetas", "mis recetas", "recetas guardadas"], page: "mis recetas", label: "Mis recetas" },
      { terms: ["compras online", "comprar online"], page: "compras online", label: "Compras online" }
    ];
    const requestedPage = pageAliases.find(entry => entry.terms.some(term => normalized.includes(term)));
    if (/\b(que puedes hacer|que sabes hacer|ayuda|como funciona|para que sirves)\b/.test(normalized)) {
      return reply("Puedo orientarte por COLLOEXPRES: ayudarte a crear menús, organizar la cesta, encontrar recetas y abrir sus secciones. También puedo añadir productos cuando me lo pidas. Dime qué necesitas o qué página quieres abrir. No necesito una cuenta ni una clave de IA para estas ayudas.");
    }
    if (/\b(hola|buenos dias|buenas tardes|buenas noches|hey)\b/.test(normalized)) {
      return reply("¡Hola, cariño! Soy Pepa, la ayudante de COLLOEXPRES. Puedo ayudarte con los menús, la cesta, las recetas y la navegación. ¿Qué hacemos hoy?");
    }
    if (/\b(gracias|muchas gracias)\b/.test(normalized)) {
      return reply("¡De nada! Aquí estoy para ayudarte con COLLOEXPRES.");
    }
    if (requestedPage && (/\b(abre|abrir|ve a|ir a|ensename|muestrame|lleva|entra)\b/.test(normalized) || /^(inicio|portada|cesta|folletos|recetas|comparacion|menu semanal)$/.test(normalized.trim()))) {
      return reply("Claro, te llevo a " + requestedPage.label + ".", "navigate", { page: requestedPage.page });
    }
    if (/\b(cuantos|cuantas|que tengo|muestrame|mostrar|ver)\b/.test(normalized) && /\b(productos|cesta|lista)\b/.test(normalized)) {
      const pending = items.filter(item => !item.done);
      return reply(pending.length ? "Tienes " + pending.length + " productos pendientes en la cesta. Te la abro para que puedas revisarlos." : "Tu cesta no tiene productos pendientes ahora mismo. Si quieres, dime qué necesitas comprar.", "show_list");
    }
    if (/\b(anade|agrega|mete|incluye|pon)\b/.test(normalized) && /\b(cesta|lista|compra|productos)\b/.test(normalized)) {
      const cleaned = message.replace(/^(por favor[, ]*)?/i, "").replace(/^(pepa[, ]*)?/i, "");
      const afterVerb = cleaned.match(/(?:añade|anade|agrega|mete|incluye|pon)\s+(.+?)(?:\s+(?:a|en)\s+(?:la\s+)?(?:cesta|lista|compra))?[.!?]*$/i);
      const raw = afterVerb?.[1] || "";
      const products = raw.split(/[,;\n]|\s+y\s+/i).map(value => value.trim().replace(/^(un|una|unos|unas|el|la|los|las)\s+/i, "")).filter(value => value && value.length < 100).slice(0, 20);
      if (products.length) return reply("He preparado " + products.length + " producto(s) para añadir a tu cesta.", "add_items", { items: products.map(name => ({ name })) });
      return reply("Dime qué productos quieres añadir y los incorporaré a la cesta.");
    }
    if (/\b(menu|menus|comida|cena|plan semanal)\b/.test(normalized) && /\b(crea|crear|prepara|preparar|haz|hacer|genera|generar|planifica)\b/.test(normalized)) {
      return reply("¡Vamos a preparar tu menú! Abro el planificador para que puedas indicar personas y preferencias.", "generate_menu", { prompt: message });
    }
    if (/\b(receta|recetas|video|youtube)\b/.test(normalized)) {
      const query = message.replace(/^(busca|buscar|quiero ver|ensename|muéstrame)\s+/i, "").replace(/\b(en\s+)?(youtube|video)\b/ig, "").trim();
      if (query.length > 1) return reply("Te preparo una búsqueda de recetas en YouTube para que elijas el vídeo que más te guste.", "show_youtube", { query });
      return reply("¿Qué receta te gustaría buscar?");
    }
    if (/\b(spotify|musica|cancion|playlist|escuchar)\b/.test(normalized)) {
      const query = message.replace(/\b(spotify|pon|ponme|busca|quiero escuchar|musica)\b/ig, "").trim() || "música para cocinar";
      return reply("Te preparo la búsqueda en Spotify. Tendrás que abrir el enlace para escucharla.", "open_spotify", { query });
    }
    if (/\b(comparar precios|comparacion|precios de supermercados|supermercados)\b/.test(normalized)) {
      return reply("La sección de comparación está en COLLOEXPRES. Ten en cuenta que los precios pueden no estar disponibles o no estar verificados en tiempo real; comprueba siempre la fuente y la tienda antes de decidir.");
    }
    const currentPageNames = { "0":"Inicio", "1":"Hacer menú", "2":"Menú semanal", "3":"Comparación", "4":"Cesta", "6":"Folletos", "9":"Mis recetas" };
    const current = currentPageNames[page] || "COLLOEXPRES";
    return reply("Estoy aquí para ayudarte con " + current + ". Puedo abrir Inicio, Hacer menú, Menú semanal, Comparación, Cesta, Folletos o Mis recetas; también puedo ayudarte a añadir productos, preparar un menú o buscar recetas. Dime la acción concreta y te acompaño paso a paso.");
  } catch (err) {
    console.error("Pepa free assistant failed:", err.message);
    return res.status(500).json({ error: "Pepa no pudo completar la petición. Inténtalo de nuevo." });
  }
});

const port = Number(process.env.PORT || 10000);
app.listen(port, "0.0.0.0", () => console.log(`COLLOEXPRES listening on port ${port}`));
