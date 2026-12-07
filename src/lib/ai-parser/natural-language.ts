import type {
  Account,
  Category,
  Subcategory,
  Tag,
  TransactionType,
} from "@/types/finance";
import { normalizeText } from "@/lib/utils/format";

export interface ParserCatalog {
  accounts: Account[];
  categories: Category[];
  subcategories: Subcategory[];
  tags: Tag[];
  baseCurrency: string;
  timezone: string;
}

export interface ParsedAiMovement {
  type: TransactionType;
  amount: number;
  currency: string;
  account_id: string | null;
  account_name: string | null;
  to_account_id: string | null;
  to_account_name: string | null;
  category_id: string | null;
  category_name: string | null;
  subcategory_id: string | null;
  subcategory_name: string | null;
  merchant: string | null;
  description: string;
  notes: string | null;
  transaction_date: string;
  tag_ids: string[];
  tag_names: string[];
  confidence: number;
}

export interface ParsedAiIngestionResult {
  primary: ParsedAiMovement;
  additional_movements: ParsedAiMovement[];
  warnings: string[];
  raw_text: string;
}

interface SemanticRule {
  keywords: string[];
  categoryHints: string[];
  subHints: string[];
  flow?: "expense" | "income";
}

// Diccionario semántico detallado alineado con las 11 categorías Wallet + Argentina/facultad/familia
const CATEGORY_KEYWORDS: SemanticRule[] = [
  // --- INGRESOS ---
  {
    flow: "income",
    keywords: ["beca", "progresar", "anses", "asignacion", "subsidio", "beca universitaria"],
    categoryHints: ["ingreso"],
    subHints: ["becas y asignaciones", "becas"],
  },
  {
    flow: "income",
    keywords: ["reembolso", "devolucion", "me devolvieron", "me transfirieron para", "para comida", "gastos compartidos"],
    categoryHints: ["ingreso"],
    subHints: ["reembolsos y devoluciones", "reembolsos"],
  },
  {
    flow: "income",
    keywords: ["rendimiento", "rendimientos", "interes", "intereses", "dividendo", "dividendos", "capitalizado"],
    categoryHints: ["ingreso"],
    subHints: ["intereses, dividendos", "intereses"],
  },
  {
    flow: "income",
    keywords: ["vendi", "venta de", "ventas"],
    categoryHints: ["ingreso"],
    subHints: ["ventas"],
  },
  {
    flow: "income",
    keywords: ["me regalaron", "regalo recibido"],
    categoryHints: ["ingreso"],
    subHints: ["regalos recibidos"],
  },
  {
    flow: "income",
    keywords: ["sueldo", "salario", "honorarios", "freelance", "factura", "cobre", "cobro", "me pagaron"],
    categoryHints: ["ingreso"],
    subHints: ["salario, facturas", "salario"],
  },

  // --- COMIDA Y BEBIDAS ---
  {
    flow: "expense",
    keywords: ["cafe", "cafeteria", "jugo", "licuado", "medialuna", "medialunas", "desayuno", "merienda", "bar", "birra", "cerveceria", "starbucks", "cafe martinez", "havanna"],
    categoryHints: ["comida y bebidas", "comida"],
    subHints: ["bar, cafeteria", "cafeteria"],
  },
  {
    flow: "expense",
    keywords: ["hamburguesa", "cena", "almuerzo", "pizza", "pizzeria", "empanadas", "sushi", "parrilla", "restaurante", "resto", "delivery", "pedidosya", "rappi", "mcdonalds", "burger", "mostaza", "helado", "heladeria"],
    categoryHints: ["comida y bebidas", "comida"],
    subHints: ["restaurante, comida rapida", "restaurante"],
  },
  {
    flow: "expense",
    keywords: ["supermercado", "super", "coto", "carrefour", "dia", "jumbo", "disco", "vea", "changomas", "walmart", "almacen", "verduleria", "carniceria", "polleria", "panaderia", "fiambreria", "comestibles", "kiosco"],
    categoryHints: ["comida y bebidas", "comida"],
    subHints: ["comestibles"],
  },

  // --- COMPRAS (priorizando mascotas, regalos, farmacia, papelería, ropa) ---
  {
    flow: "expense",
    keywords: ["perro", "gato", "mascota", "mascotas", "veterinaria", "balanceado", "alimento perro", "comida del perro", "comida perro", "petshop"],
    categoryHints: ["compras"],
    subHints: ["mascotas, animales", "mascotas"],
  },
  {
    flow: "expense",
    keywords: ["regalo", "regalos", "cumpleanos", "aniversario"],
    categoryHints: ["compras"],
    subHints: ["regalos, alegrias", "regalos"],
  },
  {
    flow: "expense",
    keywords: ["farmacia", "farmacity", "drogueria", "perfumeria", "remedio", "medicamento", "ibuprofeno", "shampoo"],
    categoryHints: ["compras"],
    subHints: ["drogueria, farmacia", "farmacia"],
  },
  {
    flow: "expense",
    keywords: ["ropa", "calzado", "zapatillas", "zapatos", "remera", "pantalon", "jean", "campera", "buzo", "indumentaria", "mayorista", "locas mayorista"],
    categoryHints: ["compras"],
    subHints: ["ropa y calzado", "ropa"],
  },
  {
    flow: "expense",
    keywords: ["electronica", "auricular", "auriculares", "cargador", "cable", "mouse", "teclado", "monitor", "celular", "notebook", "pendrive"],
    categoryHints: ["compras"],
    subHints: ["electronica, accesorios", "electronica"],
  },
  {
    flow: "expense",
    keywords: ["ferreteria", "bazar", "decoracion", "mueble", "planta", "vivero", "jardin", "hogar"],
    categoryHints: ["compras"],
    subHints: ["hogar, jardin", "hogar"],
  },
  {
    flow: "expense",
    keywords: ["papeleria", "herramienta", "herramientas", "cutter", "pegamento", "cartulina", "cuaderno", "lapicera"],
    categoryHints: ["compras"],
    subHints: ["papeleria, herramientas", "papeleria"],
  },
  {
    flow: "expense",
    keywords: ["joyeria", "reloj", "anillo", "pulsera", "collar"],
    categoryHints: ["compras"],
    subHints: ["joyeria, accesorios", "joyeria"],
  },

  // --- VIDA Y ENTRETENIMIENTO (facultad/maquetas, cultura, deporte, salud, streaming) ---
  {
    flow: "expense",
    keywords: ["maqueta", "maquetas", "facultad", "universidad", "apuntes", "fotocopia", "fotocopias", "impresion", "impresiones", "corte laser", "plotteo", "ploteo", "curso", "cuota facultad", "arancel", "educacion"],
    categoryHints: ["vida y entretenimiento", "vida"],
    subHints: ["educacion, desarrollo personal", "educacion"],
  },
  {
    flow: "expense",
    keywords: ["cine", "recital", "entrada", "entradas", "teatro", "concierto", "show", "museo", "estadio"],
    categoryHints: ["vida y entretenimiento", "vida"],
    subHints: ["cultura, eventos deportivos", "cultura"],
  },
  {
    flow: "expense",
    keywords: ["padel", "futbol", "cancha", "gimnasio", "gym", "natacion", "crossfit", "deporte", "fitness"],
    categoryHints: ["vida y entretenimiento", "vida"],
    subHints: ["deporte activo, fitness", "deporte"],
  },
  {
    flow: "expense",
    keywords: ["doctor", "medico", "clinica", "hospital", "dentista", "odontologo", "psicologo", "prepaga", "obra social", "osde", "swiss", "consulta medica"],
    categoryHints: ["vida y entretenimiento", "vida"],
    subHints: ["cuidado de salud, doctor", "salud"],
  },
  {
    flow: "expense",
    keywords: ["peluqueria", "barberia", "corte de pelo", "estetica", "spa", "manicura", "belleza"],
    categoryHints: ["vida y entretenimiento", "vida"],
    subHints: ["bienestar, belleza", "bienestar"],
  },
  {
    flow: "expense",
    keywords: ["netflix", "spotify", "youtube", "disney", "hbo", "max", "prime video", "star+", "streaming", "flow", "cable"],
    categoryHints: ["vida y entretenimiento", "vida"],
    subHints: ["tv, streaming", "streaming"],
  },
  {
    flow: "expense",
    keywords: ["libro", "libros", "audiolibro", "kindle", "suscripcion"],
    categoryHints: ["vida y entretenimiento", "vida"],
    subHints: ["libros, audio, suscripciones", "libros"],
  },
  {
    flow: "expense",
    keywords: ["hotel", "airbnb", "hostel", "vacaciones", "turismo", "escapada"],
    categoryHints: ["vida y entretenimiento", "vida"],
    subHints: ["vacaciones, viajes, hoteles", "vacaciones"],
  },
  {
    flow: "expense",
    keywords: ["alcohol", "vino", "fernet", "gin", "whisky", "cigarrillo", "cigarrillos", "tabaco"],
    categoryHints: ["vida y entretenimiento", "vida"],
    subHints: ["alcohol, tabaco", "alcohol"],
  },
  {
    flow: "expense",
    keywords: ["loteria", "quiniela", "sorteo", "apuesta", "telekino", "quini"],
    categoryHints: ["vida y entretenimiento", "vida"],
    subHints: ["loteria, apuestas", "loteria"],
  },

  // --- TRANSPORTE ---
  {
    flow: "expense",
    keywords: ["micro", "micros", "omnibus", "pasaje", "pasajes", "vuelo", "avion", "aerolineas", "flybondi", "jetsmart", "terminal", "larga distancia", "flecha bus", "via bariloche"],
    categoryHints: ["transporte"],
    subHints: ["larga distancia"],
  },
  {
    flow: "expense",
    keywords: ["taxi", "remis", "uber", "didi", "cabify"],
    categoryHints: ["transporte"],
    subHints: ["taxi"],
  },
  {
    flow: "expense",
    keywords: ["colectivo", "sube", "carga sube", "tren", "subte", "transporte publico"],
    categoryHints: ["transporte"],
    subHints: ["transporte publico"],
  },

  // --- VEHÍCULO ---
  {
    flow: "expense",
    keywords: ["nafta", "combustible", "gasoil", "ypf", "shell", "axion", "puma energy", "gnc"],
    categoryHints: ["vehiculo"],
    subHints: ["combustible"],
  },
  {
    flow: "expense",
    keywords: ["estacionamiento", "cochera", "garage", "peaje", "telepase"],
    categoryHints: ["vehiculo"],
    subHints: ["estacionamiento"],
  },
  {
    flow: "expense",
    keywords: ["mecanico", "service", "repuesto", "repuestos", "gomeria", "vtv", "cambio de aceite", "lavadero"],
    categoryHints: ["vehiculo"],
    subHints: ["mantenimiento de vehiculos", "mantenimiento"],
  },
  {
    flow: "expense",
    keywords: ["seguro auto", "seguro moto", "seguro vehiculo", "seguro del auto"],
    categoryHints: ["vehiculo"],
    subHints: ["seguro de vehiculo"],
  },

  // --- VIVIENDA ---
  {
    flow: "expense",
    keywords: ["alquiler", "renta"],
    categoryHints: ["vivienda"],
    subHints: ["alquiler"],
  },
  {
    flow: "expense",
    keywords: ["luz", "edesur", "edenor", "epec", "epe", "agua", "aysa", "gas", "metrogas", "camuzzi", "ecogas", "abl", "municipal", "energia"],
    categoryHints: ["vivienda"],
    subHints: ["energia, servicios publicos", "energia"],
  },
  {
    flow: "expense",
    keywords: ["expensas", "limpieza", "portero", "consorcio"],
    categoryHints: ["vivienda"],
    subHints: ["servicios"],
  },
  {
    flow: "expense",
    keywords: ["plomero", "electricista", "albanil", "reparacion", "pintura"],
    categoryHints: ["vivienda"],
    subHints: ["mantenimiento, reparaciones", "mantenimiento"],
  },

  // --- COMUNICACIÓN, PC ---
  {
    flow: "expense",
    keywords: ["internet", "wifi", "fibertel", "telecentro", "movistar fibra", "personal fibra", "starlink"],
    categoryHints: ["comunicacion, pc", "comunicacion"],
    subHints: ["internet"],
  },
  {
    flow: "expense",
    keywords: ["correo", "envio", "cadete", "cadeteria", "mensajeria", "andreani", "oca", "correo argentino"],
    categoryHints: ["comunicacion, pc", "comunicacion"],
    subHints: ["servicios postales", "postales"],
  },
  {
    flow: "expense",
    keywords: ["software", "app", "apps", "juego", "juegos", "steam", "playstation", "xbox", "icloud", "google one", "chatgpt", "openai", "hosting", "dominio"],
    categoryHints: ["comunicacion, pc", "comunicacion"],
    subHints: ["software, apps, juegos", "software"],
  },
  {
    flow: "expense",
    keywords: ["telefono", "movil", "recarga celular", "plan celular", "claro", "personal", "movistar", "tuenti"],
    categoryHints: ["comunicacion, pc", "comunicacion"],
    subHints: ["telefono, movil", "telefono"],
  },

  // --- GASTOS FINANCIEROS ---
  {
    flow: "expense",
    keywords: ["vep", "arca", "afip", "monotributo", "ingresos brutos", "iibb", "impuesto", "impuestos", "retencion", "patente"],
    categoryHints: ["gastos financieros", "financieros"],
    subHints: ["impuestos"],
  },
  {
    flow: "expense",
    keywords: ["cuota prestamo", "prestamo", "intereses tarjeta", "interes tarjeta", "financiacion"],
    categoryHints: ["gastos financieros", "financieros"],
    subHints: ["prestamos, intereses", "prestamos"],
  },
  {
    flow: "expense",
    keywords: ["comision", "mantenimiento cuenta", "mantenimiento tarjeta", "cargo bancario", "sellos"],
    categoryHints: ["gastos financieros", "financieros"],
    subHints: ["cargos, comisiones", "cargos"],
  },
  {
    flow: "expense",
    keywords: ["multa", "infraccion"],
    categoryHints: ["gastos financieros", "financieros"],
    subHints: ["multas"],
  },

  // --- INVERSIONES Y OTROS ---
  {
    keywords: ["cedear", "cedears", "fci", "bono", "bonos", "acciones", "cripto", "btc", "usdt", "plazo fijo", "inversion", "inversiones"],
    categoryHints: ["inversiones"],
    subHints: ["inversiones financieras"],
  },
  {
    keywords: ["ahorro", "ahorros", "compre dolares", "compra dolares"],
    categoryHints: ["inversiones"],
    subHints: ["ahorros"],
  },
  {
    keywords: ["faltante", "diferencia caja", "arqueo"],
    categoryHints: ["otros"],
    subHints: ["faltante"],
  },
  {
    keywords: ["preste", "prestamo a", "a rendir"],
    categoryHints: ["otros"],
    subHints: ["prestamos a terceros / familia", "prestamos a terceros"],
  },
];

// Resuelve expresiones de fecha relativas y explícitas en español
function extractDate(text: string): { iso: string; matched: boolean } {
  const norm = normalizeText(text);
  const now = new Date();

  if (/\banteayer\b/.test(norm)) {
    const d = new Date(now);
    d.setDate(d.getDate() - 2);
    return { iso: d.toISOString(), matched: true };
  }
  if (/\bayer\b/.test(norm)) {
    const d = new Date(now);
    d.setDate(d.getDate() - 1);
    return { iso: d.toISOString(), matched: true };
  }
  if (/\bhoy\b/.test(norm)) {
    return { iso: now.toISOString(), matched: true };
  }

  const agoMatch = norm.match(/hace\s+(\d{1,2})\s+dias?/);
  if (agoMatch) {
    const d = new Date(now);
    d.setDate(d.getDate() - Number(agoMatch[1]));
    return { iso: d.toISOString(), matched: true };
  }

  const explicitMatch = norm.match(/\b(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?\b/);
  if (explicitMatch) {
    const day = Number(explicitMatch[1]);
    const month = Number(explicitMatch[2]) - 1;
    let year = explicitMatch[3] ? Number(explicitMatch[3]) : now.getFullYear();
    if (year < 100) year += 2000;
    const d = new Date(year, month, day, 12, 0, 0);
    if (!Number.isNaN(d.getTime())) {
      return { iso: d.toISOString(), matched: true };
    }
  }

  return { iso: now.toISOString(), matched: false };
}

// Extrae monto y moneda ("19900", "19.900", "$5k", "5 mil", "USD 120")
function extractAmountAndCurrency(
  clause: string,
  defaultCurrency: string
): { amount: number; currency: string } {
  const raw = clause.trim();
  const norm = normalizeText(raw);

  let currency = defaultCurrency;
  if (/\b(usd|us\$|u\$s|dolares|dolar)\b/i.test(norm)) currency = "USD";
  else if (/\b(eur|euros|€)\b/i.test(norm)) currency = "EUR";
  else if (/\b(ars|pesos)\b/i.test(norm)) currency = "ARS";

  const milMatch = norm.match(/(?:\$|usd|ars)?\s*(\d+(?:[.,]\d+)?)\s*(?:mil|k)\b/);
  if (milMatch) {
    const num = Number(milMatch[1].replace(",", "."));
    if (!Number.isNaN(num) && num > 0) {
      return { amount: Math.round(num * 1000 * 100) / 100, currency };
    }
  }

  const cleaned = raw.replace(/\b\d{1,2}[\/\-]\d{1,2}(?:[\/\-]\d{2,4})?\b/g, " ");
  const numberMatches = Array.from(
    cleaned.matchAll(/(?:\$|usd|ars|eur)?\s*(\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/gi)
  );

  for (const m of numberMatches) {
    let token = m[1];
    if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(token)) {
      token = token.replace(/\./g, "").replace(",", ".");
    } else if (/^\d+,\d{1,2}$/.test(token)) {
      token = token.replace(",", ".");
    }
    const val = Number(token);
    if (!Number.isNaN(val) && val > 0) {
      return { amount: val, currency };
    }
  }

  return { amount: 0, currency };
}

function detectAccountsInText(
  clause: string,
  accounts: Account[],
  defaultAccountHint?: string
): { from: Account | null; to: Account | null } {
  const norm = normalizeText(clause);
  const activeAccounts = accounts.filter((a) => !a.is_archived);

  const matches: Array<{ account: Account; index: number }> = [];
  for (const acc of activeAccounts) {
    const accNorm = normalizeText(acc.name);
    const shortTokens = accNorm.split(/\s+/).filter((t) => t.length >= 4);
    let idx = norm.indexOf(accNorm);
    if (idx === -1) {
      for (const tok of shortTokens) {
        const ti = norm.indexOf(tok);
        if (ti !== -1) {
          idx = ti;
          break;
        }
      }
    }
    if (idx !== -1) matches.push({ account: acc, index: idx });
  }

  matches.sort((a, b) => a.index - b.index);
  if (matches.length >= 2) return { from: matches[0].account, to: matches[1].account };
  if (matches.length === 1) return { from: matches[0].account, to: null };

  if (defaultAccountHint) {
    const hintNorm = normalizeText(defaultAccountHint);
    const byHint = activeAccounts.find(
      (a) => a.id === defaultAccountHint || normalizeText(a.name).includes(hintNorm)
    );
    if (byHint) return { from: byHint, to: null };
  }

  return { from: null, to: null };
}

function detectType(clause: string, hasTwoOwnAccounts: boolean): TransactionType {
  const norm = normalizeText(clause);

  if (hasTwoOwnAccounts && /\b(pase|transferi|movi|envie|traspase|de .* a .*)\b/.test(norm)) {
    return "transfer";
  }
  if (
    /\b(me transfirieron|me pagaron|cobre|cobro|ingreso|sueldo|beca|recibi|me depositaron|me devolvieron|reembolso|vendi|me regalaron)\b/.test(
      norm
    )
  ) {
    return "income";
  }
  if (/\b(transferencia propia|debin propio|pase plata|pase dinero)\b/.test(norm)) {
    return "transfer";
  }
  return "expense";
}

function detectCategory(
  clause: string,
  type: TransactionType,
  categories: Category[],
  subcategories: Subcategory[]
): { category: Category | null; subcategory: Subcategory | null } {
  if (type === "transfer") return { category: null, subcategory: null };

  const norm = normalizeText(clause);
  const eligible = categories.filter(
    (c) => !c.is_hidden && (c.flow_type === "both" || c.flow_type === type)
  );

  // 1. Coincidencia semántica priorizada (captura subcategorías específicas como "maqueta", "café", "perro", "VEP", "micro", "beca")
  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.flow && rule.flow !== type) continue;
    const hit = rule.keywords.some((kw) => {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(norm);
    });
    if (!hit) continue;

    const cat = eligible.find((c) =>
      rule.categoryHints.some((hint) => normalizeText(c.name).includes(hint))
    );
    if (cat) {
      const sub =
        subcategories.find(
          (s) =>
            s.category_id === cat.id &&
            !s.is_hidden &&
            rule.subHints.some((sh) => normalizeText(s.name).includes(sh))
        ) || null;
      return { category: cat, subcategory: sub };
    }
  }

  // 2. Coincidencia directa por nombre de subcategoría en el catálogo
  for (const sub of subcategories) {
    if (sub.is_hidden) continue;
    const subNorm = normalizeText(sub.name);
    const parent = eligible.find((c) => c.id === sub.category_id);
    if (!parent) continue;
    const subParts = subNorm.split(/[,/]+/).map((p) => p.trim()).filter((p) => p.length >= 4);
    if (subParts.some((p) => norm.includes(p))) {
      return { category: parent, subcategory: sub };
    }
  }

  // 3. Coincidencia directa por nombre de categoría principal
  for (const cat of eligible) {
    const words = normalizeText(cat.name).split(/[\s,]+/).filter((w) => w.length >= 4);
    if (words.some((w) => norm.includes(w))) return { category: cat, subcategory: null };
  }

  return { category: eligible[0] || null, subcategory: null };
}

function extractMerchant(clause: string, accountNames: string[]): string | null {
  const genericWords = /^(un|una|unos|unas|el|la|los|las|mi|mis|su|sus|este|esta)\b/i;
  const patterns = [
    /\ben\s+([A-Za-z0-9*._\-áéíóúñÁÉÍÓÚÑ]+(?:\s+[A-Za-z0-9*._\-áéíóúñÁÉÍÓÚÑ]+){0,3})/gi,
    /\ba\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)/g,
    /\bde\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)/g,
  ];
  const accNorms = accountNames.map(normalizeText);

  for (const pattern of patterns) {
    for (const match of clause.matchAll(pattern)) {
      if (!match?.[1]) continue;
      const candidate = match[1]
        .replace(/\b(con|por|para|en|el|la|los|las|ayer|hoy|pesos|dolares)\b.*$/i, "")
        .trim();
      const candNorm = normalizeText(candidate);
      if (!candidate || candidate.length < 2) continue;
      if (genericWords.test(candNorm)) continue;
      if (accNorms.some((an) => an.includes(candNorm) || candNorm.includes(an))) continue;
      return candidate;
    }
  }

  return null;
}

function detectTags(clause: string, tags: Tag[]): Tag[] {
  const norm = normalizeText(clause);
  return tags.filter((tag) => {
    const tn = normalizeText(tag.name);
    return tn && norm.includes(tn);
  });
}

function parseSingleClause(
  clause: string,
  catalog: ParserCatalog,
  inherited: {
    amount?: number;
    currency?: string;
    dateIso?: string;
    account?: Account | null;
    defaultAccountHint?: string;
    fullContext?: string;
  } = {}
): ParsedAiMovement {
  const dateInfo = extractDate(clause);
  const dateIso = dateInfo.matched
    ? dateInfo.iso
    : inherited.dateIso || new Date().toISOString();

  const amtInfo = extractAmountAndCurrency(clause, inherited.currency || catalog.baseCurrency);
  const amount = amtInfo.amount > 0 ? amtInfo.amount : inherited.amount || 0;
  const currency = amtInfo.amount > 0 ? amtInfo.currency : inherited.currency || catalog.baseCurrency;

  const accInfo = detectAccountsInText(clause, catalog.accounts, inherited.defaultAccountHint);
  const fromAccount = accInfo.from || inherited.account || catalog.accounts[0] || null;
  const toAccount = accInfo.to;

  const type = detectType(clause, Boolean(fromAccount && toAccount));
  const { category, subcategory } = detectCategory(
    inherited.fullContext ? `${clause} ${inherited.fullContext}` : clause,
    type,
    catalog.categories,
    catalog.subcategories
  );

  const merchant = extractMerchant(clause, catalog.accounts.map((a) => a.name));
  const matchedTags = detectTags(clause, catalog.tags);

  let confidence = 0.6;
  if (amount > 0) confidence += 0.15;
  if (fromAccount) confidence += 0.1;
  if (category || type === "transfer") confidence += 0.1;
  if (subcategory) confidence += 0.03;
  if (merchant) confidence += 0.01;

  return {
    type,
    amount,
    currency,
    account_id: fromAccount?.id || null,
    account_name: fromAccount?.name || null,
    to_account_id: type === "transfer" ? toAccount?.id || null : null,
    to_account_name: type === "transfer" ? toAccount?.name || null : null,
    category_id: category?.id || null,
    category_name: category?.name || null,
    subcategory_id: subcategory?.id || null,
    subcategory_name: subcategory?.name || null,
    merchant,
    description: clause.trim().replace(/\s+/g, " "),
    notes: null,
    transaction_date: dateIso,
    tag_ids: matchedTags.map((t) => t.id),
    tag_names: matchedTags.map((t) => t.name),
    confidence: Math.min(0.99, Number(confidence.toFixed(2))),
  };
}

// Punto de entrada principal del parser de lenguaje natural para /api/v1/ai/ingest
export function parseNaturalLanguageTransaction(
  text: string,
  catalog: ParserCatalog,
  defaultAccountHint?: string
): ParsedAiIngestionResult {
  const warnings: string[] = [];
  const raw = text.trim();

  // Detecta frases compuestas ("Me transfirieron 5000 en MP para comida del perro y se los pagué a Rodolfo")
  const compoundSplit = raw.split(
    /\s+y\s+(?=(?:se los |le |les |lo |la )?(?:pague|pagué|gaste|gasté|transferi|transferí|compre|compré|devolvi|devolví|envie|envié|mande|mandé|cobre|cobré))/i
  );

  if (compoundSplit.length > 1) {
    const first = parseSingleClause(compoundSplit[0], catalog, { defaultAccountHint });
    const firstAccount = catalog.accounts.find((a) => a.id === first.account_id) || null;
    const additional = compoundSplit.slice(1).map((part) =>
      parseSingleClause(part, catalog, {
        amount: first.amount,
        currency: first.currency,
        dateIso: first.transaction_date,
        account: firstAccount,
        defaultAccountHint,
        fullContext: compoundSplit[0],
      })
    );

    if (first.amount <= 0) warnings.push("No se detectó un monto claro en el mensaje.");
    return { primary: first, additional_movements: additional, warnings, raw_text: raw };
  }

  const primary = parseSingleClause(raw, catalog, { defaultAccountHint });
  if (primary.amount <= 0) warnings.push("No se pudo extraer un monto numérico válido del texto.");
  if (!primary.account_id) warnings.push("No se encontró una cuenta activa para asociar el movimiento.");

  return { primary, additional_movements: [], warnings, raw_text: raw };
}