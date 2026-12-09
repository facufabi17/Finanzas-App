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

export interface ParseNaturalLanguageOptions {
  defaultAccountHint?: string;
  forceAccountId?: string;
  forceAccount?: boolean;
}

interface SemanticRule {
  keywords: string[];
  categoryHints: string[];
  subHints: string[];
  flow?: "expense" | "income";
  priorityBoost?: number;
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
    keywords: [
      "vep",
      "arca",
      "afip",
      "monotributo",
      "ingresos brutos",
      "iibb",
      "percepcion",
      "percepciones",
      "impuesto pais",
      "impuesto a los sellos",
      "impuesto",
      "impuestos",
      "retencion",
      "retenciones",
      "patente",
    ],
    categoryHints: ["gastos financieros", "financieros"],
    subHints: ["impuestos"],
    priorityBoost: 25,
  },
  {
    flow: "expense",
    keywords: ["cuota prestamo", "prestamo", "intereses tarjeta", "interes tarjeta", "financiacion"],
    categoryHints: ["gastos financieros", "financieros"],
    subHints: ["prestamos, intereses", "prestamos"],
    priorityBoost: 15,
  },
  {
    flow: "expense",
    keywords: ["comision", "mantenimiento cuenta", "mantenimiento tarjeta", "cargo bancario", "sellos"],
    categoryHints: ["gastos financieros", "financieros"],
    subHints: ["cargos, comisiones", "cargos"],
    priorityBoost: 20,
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

// Escapa caracteres especiales de RegExp
function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Busca una frase/palabra respetando límites de palabra estrictos (y excluyendo tokens de comercio con '*', ej. MERPAGO*...)
function findAllWordBoundaryMatches(
  haystack: string,
  needle: string
): Array<{ index: number; end: number }> {
  const clean = needle.trim();
  if (!clean) return [];
  // Considera '*' parte de la palabra para no matchear "mercado", "pago" o "mp" dentro de "MERPAGO*..." o "MP*..."
  const re = new RegExp(`(?:^|[^a-z0-9*])(${escapeRegex(clean)})(?=$|[^a-z0-9*])`, "gi");
  const results: Array<{ index: number; end: number }> = [];
  for (const m of haystack.matchAll(re)) {
    if (m.index === undefined || !m[1]) continue;
    const prefixLen = m[0].length - m[1].length;
    const start = m.index + prefixLen;
    results.push({ index: start, end: start + m[1].length });
  }
  return results;
}

// Determina si una posición del texto está dentro de paréntesis (ej. "(Spotify)" o "(comp. 946622)")
function isInsideParentheses(text: string, pos: number): boolean {
  let depth = 0;
  for (let i = 0; i < pos && i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")" && depth > 0) depth--;
  }
  return depth > 0;
}

// Remueve el contenido entre paréntesis para evaluar contexto principal
function stripParentheticals(text: string): string {
  return text.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
}

// Elimina las directivas finales de "Categoría ..., subcategoría ..." para evitar contaminar detección de cuentas o comercio
function stripCategoryDirectives(text: string): string {
  return text
    .replace(
      /(?:[.,;]\s*|\s+)(?:categoria|categoría|subcategoria|subcategoría)\s*[:\-]?\s*.*$/i,
      ""
    )
    .trim();
}

// Palabras demasiado genéricas que NO deben identificar una cuenta por sí solas
const GENERIC_ACCOUNT_TOKENS = new Set([
  "banco",
  "tarjeta",
  "cuenta",
  "caja",
  "billetera",
  "virtual",
  "efectivo",
  "pago",
  "pagos",
  "mercado",
  "credito",
  "debito",
  "ahorro",
  "corriente",
  "pesos",
  "dolares",
  "mastercard",
  "masterdcard",
  "visa",
  "amex",
  "personal",
  "principal",
  "cobrar",
  "tercero",
  "terceros",
  "reembolso",
  "reembolsos",
  "deuda",
  "deudas",
]);

// Extrae los alias del tercero desde el nombre de una cuenta 'receivable' (ej. "Por cobrar - Mamá" -> ["por cobrar mama", "mama"])
function getReceivableAliases(account: Account): string[] {
  const full = normalizeText(account.name).replace(/[-–—:/]+/g, " ").replace(/\s+/g, " ").trim();
  const stripped = full
    .replace(/\b(por\s+cobrar|a\s+cobrar|cobrar|terceros?|reembolsos?|deudas?|cuenta|prestamo|prestamos)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const aliases = new Set<string>();
  if (full) aliases.add(full);
  if (stripped && stripped.length >= 2) aliases.add(stripped);
  return Array.from(aliases);
}

// Detecta si el texto normalizado expresa intención de transferencia entre cuentas
function hasTransferIntent(norm: string): boolean {
  return (
    /\b(transferencia|transferi|pase|movi|envie|traspase|entre\s+cuentas)\b/.test(norm) ||
    /\b(?:de|desde)\s+.+\s+(?:a|hacia)\s+.+/.test(norm)
  );
}

// Puntúa coincidencias de cuentas dentro de un texto normalizado (incluyendo alias de cuentas 'receivable')
function scoreAccountsInNormalizedText(
  normText: string,
  activeAccounts: Account[],
  includeReceivableAliases = false
): ScoredAccountMatch[] {
  // Quita tokens de comercio con asterisco (ej. "MERPAGO*RUBENDARIOMOR", "UNI*LOCAS") para evitar falsos positivos
  const normWithoutAsteriskMerchants = normText.replace(/[a-z0-9]+\*[a-z0-9._-]*/gi, " ");
  const scoredMatches: ScoredAccountMatch[] = [];

  for (const acc of activeAccounts) {
    const accNorm = normalizeText(acc.name);
    if (!accNorm) continue;

    const candidatesForAcc: ScoredAccountMatch[] = [];
    const consider = (
      hits: Array<{ index: number; end: number }>,
      baseScore: number,
      matchKind: ScoredAccountMatch["matchKind"]
    ) => {
      for (const h of hits) {
        const prepBonus = getAccountPrepositionBonus(normWithoutAsteriskMerchants, h.index);
        const parenPenalty = isInsideParentheses(normWithoutAsteriskMerchants, h.index) ? -30 : 0;
        const total = baseScore + prepBonus + parenPenalty;
        candidatesForAcc.push({ account: acc, score: total, index: h.index, matchKind });
      }
    };

    // a) Coincidencia exacta del nombre completo de la cuenta con límites de palabra
    const exactHits = findAllWordBoundaryMatches(normWithoutAsteriskMerchants, accNorm);
    if (exactHits.length > 0) {
      consider(exactHits, 100 + Math.min(25, accNorm.length), "exact_name");
    }

    // b) Alias específicos de cuentas 'receivable' (ej. "por cobrar liliana", "liliana")
    if (includeReceivableAliases && acc.account_type === "receivable") {
      const fullClean = accNorm.replace(/[-–—:/]+/g, " ").replace(/\s+/g, " ").trim();
      for (const alias of getReceivableAliases(acc)) {
        const aliasHits = findAllWordBoundaryMatches(normWithoutAsteriskMerchants, alias);
        if (aliasHits.length > 0) {
          const base = alias === fullClean ? 100 + Math.min(25, alias.length) : 65 + Math.min(15, alias.length);
          consider(aliasHits, base, alias === fullClean ? "exact_name" : "alias");
        }
      }
    }

    // c) Coincidencias de sub-frases de 2+ palabras consecutivas del nombre (ej. "paragonia masterdcard")
    const words = accNorm.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      for (let len = words.length - 1; len >= 2; len--) {
        for (let start = 0; start <= words.length - len; start++) {
          const phrase = words.slice(start, start + len).join(" ");
          const phraseHits = findAllWordBoundaryMatches(normWithoutAsteriskMerchants, phrase);
          if (phraseHits.length > 0) {
            consider(phraseHits, 75 + Math.min(15, phrase.length), "multi_token");
          }
        }
      }
    }

    // d) Alias explícito de billeteras muy comunes (ej. "mp" solo como palabra aislada para "Mercado Pago")
    if (accNorm === "mercado pago") {
      const mpHits = findAllWordBoundaryMatches(normWithoutAsteriskMerchants, "mp");
      if (mpHits.length > 0) {
        consider(mpHits, 60, "alias");
      }
    }

    // e) Tokens distintivos individuales (longitud >= 4, excluyendo palabras genéricas)
    const distinctiveTokens = words.filter(
      (t) => t.length >= 4 && !GENERIC_ACCOUNT_TOKENS.has(t)
    );
    for (const tok of distinctiveTokens) {
      const tokHits = findAllWordBoundaryMatches(normWithoutAsteriskMerchants, tok);
      if (tokHits.length > 0) {
        consider(tokHits, 45 + Math.min(10, tok.length), "distinctive_token");
      }
    }

    if (candidatesForAcc.length > 0) {
      candidatesForAcc.sort((a, b) => b.score - a.score || a.index - b.index);
      if (candidatesForAcc[0].score > 0) {
        scoredMatches.push(candidatesForAcc[0]);
      }
    }
  }

  return scoredMatches;
}

// Extrae cuentas origen y destino cuando el texto expresa dirección explícita:
// "(?:desde|de) <cuentaA> (?:hacia|a|para) <cuentaB>"
function extractExplicitDirectionalAccounts(
  norm: string,
  activeAccounts: Account[],
  options: { allowParaAsDestination?: boolean; includeReceivableAliases?: boolean } = {}
): { from: Account; to: Account } | null {
  const patterns: Array<{ regex: RegExp; trimPurpose: boolean }> = [
    { regex: /\bdesde\s+(.+?)\s+(?:hacia|a)\s+(.+)$/i, trimPurpose: true },
    { regex: /\bde\s+(.+?)\s+(?:hacia|a)\s+(.+)$/i, trimPurpose: true },
  ];
  if (options.allowParaAsDestination) {
    patterns.push(
      { regex: /\bdesde\s+(.+?)\s+para\s+(.+)$/i, trimPurpose: false },
      { regex: /\bde\s+(.+?)\s+para\s+(.+)$/i, trimPurpose: false }
    );
  }

  for (const { regex, trimPurpose } of patterns) {
    const match = norm.match(regex);
    if (!match?.[1] || !match?.[2]) continue;

    let fromSeg = match[1].trim();
    let toSeg = match[2].trim();

    // Si en el segmento origen aparece un "desde" más específico (ej. "de 254300 ars desde banco galicia"), tomar lo que sigue
    const innerDesde = fromSeg.match(/\bdesde\s+(.+)$/i);
    if (innerDesde?.[1]) {
      fromSeg = innerDesde[1].trim();
    }

    // Recorta el motivo posterior en el segmento destino (ej. "banco patagonia para pago de tarjeta mastercard" -> "banco patagonia")
    if (trimPurpose) {
      const trimmedTo = toSeg
        .split(/\s+(?:para|por|en\s+concepto\s+de|con\s+motivo\s+de)\b/i)[0]
        .trim();
      if (trimmedTo) {
        toSeg = trimmedTo;
      }
    }

    const fromCandidates = scoreAccountsInNormalizedText(
      fromSeg,
      activeAccounts,
      options.includeReceivableAliases
    );
    const toCandidates = scoreAccountsInNormalizedText(
      toSeg,
      activeAccounts,
      options.includeReceivableAliases
    );

    if (fromCandidates.length === 0 || toCandidates.length === 0) continue;

    // En origen prioriza mayor puntaje; en empate, la más cercana al conector destino
    fromCandidates.sort((a, b) => b.score - a.score || b.index - a.index);
    // En destino prioriza mayor puntaje; en empate, la más cercana al inicio del segmento destino
    toCandidates.sort((a, b) => b.score - a.score || a.index - b.index);

    const fromAcc = fromCandidates[0].account;
    const toAcc = toCandidates.find((c) => c.account.id !== fromAcc.id)?.account || null;

    if (fromAcc && toAcc) {
      return { from: fromAcc, to: toAcc };
    }
  }

  return null;
}

// Detecta si la frase describe un gasto por cuenta de un tercero o un reembolso contra una cuenta 'receivable'
function detectReceivableTransfer(
  clause: string,
  activeAccounts: Account[],
  options: ParseNaturalLanguageOptions = {}
): { from: Account; to: Account; direction: "paid_for_third_party" | "reimbursement" } | null {
  const receivableAccounts = activeAccounts.filter((a) => a.account_type === "receivable");
  if (receivableAccounts.length === 0) return null;

  const cleaned = stripCategoryDirectives(clause);
  const norm = normalizeText(cleaned);

  // 0) Dirección explícita "(?:desde|de) <cuentaA> (?:hacia|a|para) <cuentaB>" tiene prioridad absoluta
  const explicitDir = extractExplicitDirectionalAccounts(norm, activeAccounts, {
    allowParaAsDestination: true,
    includeReceivableAliases: true,
  });
  if (explicitDir) {
    if (
      explicitDir.from.account_type === "receivable" &&
      explicitDir.to.account_type !== "receivable"
    ) {
      return {
        from: explicitDir.from,
        to: explicitDir.to,
        direction: "reimbursement",
      };
    }
    if (
      explicitDir.from.account_type !== "receivable" &&
      explicitDir.to.account_type === "receivable"
    ) {
      return {
        from: explicitDir.from,
        to: explicitDir.to,
        direction: "paid_for_third_party",
      };
    }
  }

  // Un regalo explícito ("regalo para Edu") es gasto propio, no una cuenta por cobrar
  const isGift = /\b(regalo|regalos|cumpleanos|aniversario)\b/.test(norm);

  // Busca qué cuenta 'receivable' coincide en el texto
  let matchedReceivable: { account: Account; alias: string; score: number } | null = null;
  for (const rAcc of receivableAccounts) {
    const aliases = getReceivableAliases(rAcc);
    for (const alias of aliases) {
      const hits = findAllWordBoundaryMatches(norm, alias);
      if (hits.length === 0) continue;
      const score = alias === normalizeText(rAcc.name).replace(/[-–—:/]+/g, " ").replace(/\s+/g, " ").trim()
        ? 100 + alias.length
        : 60 + alias.length;
      if (!matchedReceivable || score > matchedReceivable.score) {
        matchedReceivable = { account: rAcc, alias, score };
      }
    }
  }
  if (!matchedReceivable) return null;

  const ownAccounts = activeAccounts.filter((a) => a.account_type !== "receivable");
  if (ownAccounts.length === 0) return null;

  // Resuelve la contraparte propia (cuenta desde la que se pagó o hacia la que entró la devolución)
  const resolveOwnAccount = (): Account | null => {
    if (options.forceAccountId) {
      const f = findAccountByReference(ownAccounts, options.forceAccountId);
      if (f) return f;
    }
    if (options.forceAccount && options.defaultAccountHint) {
      const f = findAccountByReference(ownAccounts, options.defaultAccountHint);
      if (f) return f;
    }

    const detected = detectAccountsInText(clause, ownAccounts, {
      defaultAccountHint: options.defaultAccountHint,
    });
    if (detected.from) return detected.from;

    // Si dice "con la tarjeta" / "con tarjeta" y hay una única tarjeta de crédito activa
    if (/\b(con\s+(?:la\s+|mi\s+)?tarjeta|en\s+(?:la\s+|mi\s+)?tarjeta|por\s+tarjeta)\b/.test(norm)) {
      const cards = ownAccounts.filter((a) => a.account_type === "credit_card");
      if (cards.length === 1) return cards[0];
    }
    // Si dice "en efectivo" y hay una única cuenta de efectivo activa
    if (/\b(en\s+efectivo|con\s+efectivo|cash)\b/.test(norm)) {
      const cashAccs = ownAccounts.filter((a) => a.account_type === "cash");
      if (cashAccs.length === 1) return cashAccs[0];
    }

    return ownAccounts[0] || null;
  };

  // 1) Reembolso / devolución del tercero hacia una cuenta propia (Por cobrar -> Cuenta propia)
  const isReimbursement =
    /\b(me\s+devolvio|me\s+reembolso|me\s+transfirio|me\s+pago|me\s+paso|me\s+deposito|me\s+dio|me\s+envio|devolvio|reembolso\s+de|reembolso\s+por|me\s+saldo|para\s+saldar|saldar|saldo)\b/.test(
      norm
    );
  if (isReimbursement) {
    const ownAcc = resolveOwnAccount();
    if (!ownAcc) return null;
    return {
      from: matchedReceivable.account,
      to: ownAcc,
      direction: "reimbursement",
    };
  }

  // 2) Gasto pagado por cuenta del tercero (Cuenta propia -> Por cobrar)
  // Quita el nombre completo de la cuenta 'receivable' antes de buscar "por cobrar" para evitar falsos positivos
  const fullReceivableName = normalizeText(matchedReceivable.account.name)
    .replace(/[-–—:/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const normWithoutReceivableName = fullReceivableName
    ? norm.replace(
        new RegExp(`(?:^|[^a-z0-9])${escapeRegex(fullReceivableName)}(?=$|[^a-z0-9])`, "g"),
        " "
      )
    : norm;
  const hasPorCobrarTrigger =
    /\bpor\s+cobrar\b/.test(normWithoutReceivableName) &&
    !/\b(?:desde|de)\s+(?:la\s+|el\s+|mi\s+)?por\s+cobrar\b/.test(norm);

  const escapedAlias = escapeRegex(matchedReceivable.alias);
  const mentionsPaidForThirdParty =
    !isGift &&
    (new RegExp(
      `(?:^|\\s)(?:por|para|a\\s+nombre\\s+de|de\\s+parte\\s+de|a\\s+cuenta\\s+de|a)\\s+(?:mi\\s+|el\\s+|la\\s+)?${escapedAlias}(?=$|[^a-z0-9])`,
      "i"
    ).test(norm) ||
      hasPorCobrarTrigger ||
      /\b(cuenta\s+de\s+terceros|preste|adelante|pague\s+por|compre\s+para)\b/.test(
        normWithoutReceivableName
      ));

  if (mentionsPaidForThirdParty) {
    const ownAcc = resolveOwnAccount();
    if (!ownAcc) return null;
    return {
      from: ownAcc,
      to: matchedReceivable.account,
      direction: "paid_for_third_party",
    };
  }

  return null;
}

// Busca una cuenta por ID exacto, nombre exacto normalizado o coincidencia parcial
export function findAccountByReference(
  accounts: Account[],
  ref?: string | null
): Account | null {
  if (!ref || !ref.trim()) return null;
  const activeAccounts = accounts.filter((a) => !a.is_archived);
  const trimmed = ref.trim();
  const byId = activeAccounts.find((a) => a.id === trimmed);
  if (byId) return byId;

  const refNorm = normalizeText(trimmed);
  const byExact = activeAccounts.find((a) => normalizeText(a.name) === refNorm);
  if (byExact) return byExact;

  const byContains = activeAccounts.find((a) => {
    const accNorm = normalizeText(a.name);
    return accNorm.includes(refNorm) || refNorm.includes(accNorm);
  });
  return byContains || null;
}

// Evalúa preposiciones inmediatamente anteriores a una coincidencia de cuenta para dar mayor puntaje a medios de pago
function getAccountPrepositionBonus(normText: string, matchStart: number): number {
  const before = normText.slice(Math.max(0, matchStart - 24), matchStart);
  if (/(?:^|\s)(?:con|usando|desde|mediante|via|en\s+cuenta|en\s+tarjeta|con\s+tarjeta|de\s+cuenta|a\s+cuenta)\s+(?:la\s+|el\s+|mi\s+)?$/i.test(before)) {
    return 35;
  }
  if (/(?:^|\s)(?:en|de|a|hacia|por)\s+(?:la\s+|el\s+|mi\s+)?$/i.test(before)) {
    return 15;
  }
  return 0;
}

interface ScoredAccountMatch {
  account: Account;
  score: number;
  index: number;
  matchKind: "exact_name" | "multi_token" | "distinctive_token" | "alias";
}

function detectAccountsInText(
  clause: string,
  accounts: Account[],
  options: ParseNaturalLanguageOptions = {}
): { from: Account | null; to: Account | null; forced: boolean } {
  const activeAccounts = accounts.filter((a) => !a.is_archived);

  // 1. Cuenta forzada explícitamente por el caller (account_id o force_account=true + default_account)
  if (options.forceAccountId) {
    const forcedAcc = findAccountByReference(activeAccounts, options.forceAccountId);
    if (forcedAcc) return { from: forcedAcc, to: null, forced: true };
  }
  if (options.forceAccount && options.defaultAccountHint) {
    const forcedAcc = findAccountByReference(activeAccounts, options.defaultAccountHint);
    if (forcedAcc) return { from: forcedAcc, to: null, forced: true };
  }

  // Limpia posibles sufijos de categoría ("Categoría ...") para no confundir cuentas con categorías
  const cleanedClause = stripCategoryDirectives(clause);
  const norm = normalizeText(cleanedClause);

  // Detecta si la oración describe explícitamente una transferencia entre 2 cuentas propias
  const transferIntent = hasTransferIntent(norm);

  if (transferIntent) {
    // Prioriza extracción direccional explícita ("desde/de <origen> hacia/a <destino>")
    // para evitar confusiones si el motivo posterior menciona otra cuenta (ej. "... para pago de tarjeta MasterCard")
    const explicitDir = extractExplicitDirectionalAccounts(norm, activeAccounts, {
      allowParaAsDestination: false,
      includeReceivableAliases: false,
    });
    if (explicitDir) {
      return { from: explicitDir.from, to: explicitDir.to, forced: false };
    }
  }

  const scoredMatches = scoreAccountsInNormalizedText(norm, activeAccounts, false);

  if (scoredMatches.length >= 2 && transferIntent) {
    // Toma las 2 cuentas mejor puntuadas y las ordena por posición de aparición (origen -> destino)
    const topTwo = [...scoredMatches]
      .sort((a, b) => b.score - a.score)
      .slice(0, 2)
      .sort((a, b) => a.index - b.index);
    return { from: topTwo[0].account, to: topTwo[1].account, forced: false };
  }

  if (scoredMatches.length >= 1) {
    scoredMatches.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    });
    const best = scoredMatches[0];
    // Si hay empate o el match fue muy débil (<= 30) y existe defaultAccountHint válido, priorizar defaultAccountHint
    if (best.score <= 30 && options.defaultAccountHint) {
      const byHint = findAccountByReference(activeAccounts, options.defaultAccountHint);
      if (byHint) return { from: byHint, to: null, forced: false };
    }
    return { from: best.account, to: null, forced: false };
  }

  if (options.defaultAccountHint) {
    const byHint = findAccountByReference(activeAccounts, options.defaultAccountHint);
    if (byHint) return { from: byHint, to: null, forced: false };
  }

  // Fallback por tipo mencionado explícitamente cuando existe una única cuenta de ese tipo
  if (/\b(con\s+(?:la\s+|mi\s+)?tarjeta|en\s+(?:la\s+|mi\s+)?tarjeta)\b/.test(norm)) {
    const cards = activeAccounts.filter((a) => a.account_type === "credit_card");
    if (cards.length === 1) return { from: cards[0], to: null, forced: false };
  }
  if (/\b(en\s+efectivo|con\s+efectivo)\b/.test(norm)) {
    const cashAccs = activeAccounts.filter((a) => a.account_type === "cash");
    if (cashAccs.length === 1) return { from: cashAccs[0], to: null, forced: false };
  }

  return { from: null, to: null, forced: false };
}

function detectType(clause: string, hasTwoOwnAccounts: boolean): TransactionType {
  const norm = normalizeText(stripCategoryDirectives(clause));

  if (hasTwoOwnAccounts && hasTransferIntent(norm)) {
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

// Busca la mejor categoría/subcategoría cuando el texto las nombra explícitamente
// (ej. "Categoría Gastos financieros, subcategoría Impuestos" o "Categoría: Comida y bebidas > Comestibles")
function matchCategoryName(fragment: string, eligible: Category[]): Category | null {
  const fragNorm = normalizeText(fragment).replace(/[.,;:]+$/g, "").trim();
  if (!fragNorm) return null;

  // 1) Coincidencia exacta
  const exact = eligible.find((c) => normalizeText(c.name) === fragNorm);
  if (exact) return exact;

  // 2) Coincidencia donde el fragmento contiene el nombre completo de la categoría (prioriza la más larga)
  const contained = eligible
    .filter((c) => {
      const cn = normalizeText(c.name);
      return cn.length >= 3 && findAllWordBoundaryMatches(fragNorm, cn).length > 0;
    })
    .sort((a, b) => b.name.length - a.name.length);
  if (contained.length > 0) return contained[0];

  // 3) Coincidencia parcial (ej. "Comida" -> "Comida y bebidas")
  const partial = eligible.find((c) => normalizeText(c.name).includes(fragNorm));
  return partial || null;
}

function matchSubcategoryName(
  fragment: string,
  subcategories: Subcategory[],
  eligibleCategoryIds: Set<string>,
  preferredCategoryId?: string | null
): Subcategory | null {
  const fragNorm = normalizeText(fragment).replace(/[.,;:]+$/g, "").trim();
  if (!fragNorm) return null;

  const pool = subcategories.filter(
    (s) => !s.is_hidden && eligibleCategoryIds.has(s.category_id)
  );
  const preferredPool = preferredCategoryId
    ? pool.filter((s) => s.category_id === preferredCategoryId)
    : pool;

  const searchIn = (list: Subcategory[]): Subcategory | null => {
    // 1) Exacta
    const exact = list.find((s) => normalizeText(s.name) === fragNorm);
    if (exact) return exact;

    // 2) Alguna parte separada por coma o barra coincide exactamente o con límite de palabra
    const byPart = list.find((s) => {
      const sn = normalizeText(s.name);
      const parts = sn.split(/[,/]+/).map((p) => p.trim()).filter(Boolean);
      return (
        parts.some((p) => p === fragNorm) ||
        findAllWordBoundaryMatches(fragNorm, sn).length > 0 ||
        findAllWordBoundaryMatches(sn, fragNorm).length > 0
      );
    });
    if (byPart) return byPart;

    // 3) Inclusión
    const inc = list.find((s) => normalizeText(s.name).includes(fragNorm));
    return inc || null;
  };

  return searchIn(preferredPool) || (preferredCategoryId ? searchIn(pool) : null);
}

function extractExplicitCategoryDirective(
  clause: string,
  eligible: Category[],
  subcategories: Subcategory[]
): { category: Category; subcategory: Subcategory | null } | null {
  const norm = normalizeText(clause);
  const eligibleIds = new Set(eligible.map((c) => c.id));

  // Extrae el bloque tras "categoria[: ]" (deteniéndose ante "subcategoria", punto o fin)
  const catMatch = norm.match(
    /(?:^|[^a-z0-9])(?:categoria|cat)\s*[:\-]?\s*([^.;\n]+?)(?=(?:\s*[,;/›>-]\s*|\s+)subcategoria\b|[.;\n]|$)/i
  );
  // Extrae el bloque tras "subcategoria[: ]" (deteniéndose ante punto o fin)
  const subMatch = norm.match(
    /(?:^|[^a-z0-9])(?:subcategoria|subcat)\s*[:\-]?\s*([^.;\n]+)/i
  );

  // También soporta formato "Categoría Comida y bebidas › Comestibles" o "Categoría Comida y bebidas > Comestibles"
  let catText = catMatch?.[1]?.trim() || "";
  let subText = subMatch?.[1]?.trim() || "";

  if (catText && !subText && /[›>\/]/.test(catText)) {
    const parts = catText.split(/[›>\/]/).map((p) => p.trim()).filter(Boolean);
    if (parts.length >= 2) {
      catText = parts[0];
      subText = parts[1];
    }
  }

  let matchedCat = catText ? matchCategoryName(catText, eligible) : null;
  let matchedSub = subText
    ? matchSubcategoryName(subText, subcategories, eligibleIds, matchedCat?.id || null)
    : null;

  // Si solo se indicó subcategoría explícita, deducir la categoría padre
  if (!matchedCat && matchedSub) {
    matchedCat = eligible.find((c) => c.id === matchedSub!.category_id) || null;
  }

  if (matchedCat) {
    return { category: matchedCat, subcategory: matchedSub };
  }
  return null;
}

function detectCategory(
  clause: string,
  type: TransactionType,
  categories: Category[],
  subcategories: Subcategory[]
): { category: Category | null; subcategory: Subcategory | null; fallbackUsed?: boolean } {
  if (type === "transfer") return { category: null, subcategory: null };

  const eligible = categories.filter(
    (c) => !c.is_hidden && (c.flow_type === "both" || c.flow_type === type)
  );
  if (eligible.length === 0) return { category: null, subcategory: null };

  // 1. PRIORIDAD MÁXIMA: Categoría y/o subcategoría declarada explícitamente en el texto
  const explicit = extractExplicitCategoryDirective(clause, eligible, subcategories);
  if (explicit) return explicit;

  const norm = normalizeText(clause);
  const normOutsideParens = normalizeText(stripParentheticals(clause));

  // 2. Coincidencia semántica con scoring (prioriza matches fuera de paréntesis y reglas de impuestos/cargos financieros)
  let bestSemantic: {
    category: Category;
    subcategory: Subcategory | null;
    score: number;
    position: number;
  } | null = null;

  for (const rule of CATEGORY_KEYWORDS) {
    if (rule.flow && rule.flow !== type) continue;

    let bestKwScore = 0;
    let bestKwPos = Number.MAX_SAFE_INTEGER;

    for (const kw of rule.keywords) {
      const outsideHits = findAllWordBoundaryMatches(normOutsideParens, kw);
      if (outsideHits.length > 0) {
        const score = 50 + (rule.priorityBoost || 0) + Math.min(15, kw.length);
        if (score > bestKwScore) {
          bestKwScore = score;
          bestKwPos = outsideHits[0].index;
        }
        continue;
      }

      const insideHits = findAllWordBoundaryMatches(norm, kw);
      if (insideHits.length > 0) {
        // Menor peso cuando solo aparece dentro de paréntesis (ej. "(Spotify)" en una percepción de IIBB)
        const score = 20 + Math.min(10, kw.length);
        if (score > bestKwScore) {
          bestKwScore = score;
          bestKwPos = insideHits[0].index;
        }
      }
    }

    if (bestKwScore <= 0) continue;

    const cat = eligible.find((c) =>
      rule.categoryHints.some((hint) => normalizeText(c.name).includes(hint))
    );
    if (!cat) continue;

    const sub =
      subcategories.find(
        (s) =>
          s.category_id === cat.id &&
          !s.is_hidden &&
          rule.subHints.some((sh) => normalizeText(s.name).includes(sh))
      ) || null;

    if (
      !bestSemantic ||
      bestKwScore > bestSemantic.score ||
      (bestKwScore === bestSemantic.score && bestKwPos < bestSemantic.position)
    ) {
      bestSemantic = {
        category: cat,
        subcategory: sub,
        score: bestKwScore,
        position: bestKwPos,
      };
    }
  }

  if (bestSemantic) {
    return { category: bestSemantic.category, subcategory: bestSemantic.subcategory };
  }

  // 3. Coincidencia directa por nombre de subcategoría en el catálogo (con límites de palabra)
  for (const sub of subcategories) {
    if (sub.is_hidden) continue;
    const subNorm = normalizeText(sub.name);
    const parent = eligible.find((c) => c.id === sub.category_id);
    if (!parent) continue;
    const subParts = subNorm.split(/[,/]+/).map((p) => p.trim()).filter((p) => p.length >= 4);
    if (subParts.some((p) => findAllWordBoundaryMatches(norm, p).length > 0)) {
      return { category: parent, subcategory: sub };
    }
  }

  // 4. Coincidencia directa por nombre de categoría principal (con límites de palabra)
  for (const cat of eligible) {
    const words = normalizeText(cat.name).split(/[\s,]+/).filter((w) => w.length >= 4);
    if (words.some((w) => findAllWordBoundaryMatches(norm, w).length > 0)) {
      return { category: cat, subcategory: null };
    }
  }

  // 5. Fallback sin coincidencia: priorizar categoría "Otros" en lugar de eligible[0]
  const fallbackOtros =
    eligible.find((c) => {
      const cn = normalizeText(c.name);
      return cn === "otros" || cn === "otro";
    }) ||
    eligible.find((c) => normalizeText(c.name).includes("otros")) ||
    eligible[0] ||
    null;

  return { category: fallbackOtros, subcategory: null, fallbackUsed: true };
}

function extractMerchant(clause: string, accountNames: string[]): string | null {
  const cleanedClause = stripCategoryDirectives(clause);
  const genericWords = /^(un|una|unos|unas|el|la|los|las|mi|mis|su|sus|este|esta)\b/i;
  const patterns = [
    /\ben\s+([A-Za-z0-9*._\-áéíóúñÁÉÍÓÚÑ]+(?:\s+[A-Za-z0-9*._\-áéíóúñÁÉÍÓÚÑ]+){0,3})/gi,
    /\ba\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)/g,
    /\bde\s+([A-ZÁÉÍÓÚÑ][a-záéíóúñ]+(?:\s+[A-ZÁÉÍÓÚÑ][a-záéíóúñ]+)?)/g,
  ];
  const accNorms = accountNames.map(normalizeText);

  for (const pattern of patterns) {
    for (const match of cleanedClause.matchAll(pattern)) {
      if (!match?.[1]) continue;
      const candidate = match[1]
        .replace(/\b(con|por|para|en|el|la|los|las|ayer|hoy|pesos|dolares|ars|usd)\b.*$/i, "")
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
    return tn && findAllWordBoundaryMatches(norm, tn).length > 0;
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
    forceAccountId?: string;
    forceAccount?: boolean;
    fullContext?: string;
    warnings?: string[];
  } = {}
): ParsedAiMovement {
  const dateInfo = extractDate(clause);
  const dateIso = dateInfo.matched
    ? dateInfo.iso
    : inherited.dateIso || new Date().toISOString();

  const amtInfo = extractAmountAndCurrency(clause, inherited.currency || catalog.baseCurrency);
  const amount = amtInfo.amount > 0 ? amtInfo.amount : inherited.amount || 0;
  const currency = amtInfo.amount > 0 ? amtInfo.currency : inherited.currency || catalog.baseCurrency;

  const activeAccounts = catalog.accounts.filter((a) => !a.is_archived);
  const receivableTransfer = detectReceivableTransfer(clause, activeAccounts, {
    defaultAccountHint: inherited.defaultAccountHint,
    forceAccountId: inherited.forceAccountId,
    forceAccount: inherited.forceAccount,
  });

  let fromAccount: Account | null = null;
  let toAccount: Account | null = null;
  let type: TransactionType;

  if (receivableTransfer) {
    fromAccount = receivableTransfer.from;
    toAccount = receivableTransfer.to;
    type = "transfer";
  } else {
    const accInfo = detectAccountsInText(clause, catalog.accounts, {
      defaultAccountHint: inherited.defaultAccountHint,
      forceAccountId: inherited.forceAccountId,
      forceAccount: inherited.forceAccount,
    });
    const nonReceivableFallback =
      activeAccounts.find((a) => a.account_type !== "receivable") || activeAccounts[0] || null;
    fromAccount = accInfo.from || inherited.account || nonReceivableFallback;
    toAccount = accInfo.to;
    type = detectType(clause, Boolean(fromAccount && toAccount));
  }

  const { category, subcategory, fallbackUsed } = detectCategory(
    inherited.fullContext ? `${clause} ${inherited.fullContext}` : clause,
    type,
    catalog.categories,
    catalog.subcategories
  );

  if (fallbackUsed && type !== "transfer" && inherited.warnings) {
    inherited.warnings.push(
      category
        ? `No se pudo inferir la categoría con certeza; se asignó "${category.name}" por defecto.`
        : "No se pudo inferir la categoría con certeza."
    );
  }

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
  defaultAccountOrOptions?: string | ParseNaturalLanguageOptions
): ParsedAiIngestionResult {
  const options: ParseNaturalLanguageOptions =
    typeof defaultAccountOrOptions === "string"
      ? { defaultAccountHint: defaultAccountOrOptions }
      : defaultAccountOrOptions || {};

  const warnings: string[] = [];
  const raw = text.trim();

  // Detecta frases compuestas ("Me transfirieron 5000 en MP para comida del perro y se los pagué a Rodolfo")
  const compoundSplit = raw.split(
    /\s+y\s+(?=(?:se los |le |les |lo |la )?(?:pague|pagué|gaste|gasté|transferi|transferí|compre|compré|devolvi|devolví|envie|envié|mande|mandé|cobre|cobré))/i
  );

  if (compoundSplit.length > 1) {
    const first = parseSingleClause(compoundSplit[0], catalog, { ...options, warnings });
    const firstAccount = catalog.accounts.find((a) => a.id === first.account_id) || null;
    const additional = compoundSplit.slice(1).map((part) =>
      parseSingleClause(part, catalog, {
        amount: first.amount,
        currency: first.currency,
        dateIso: first.transaction_date,
        account: firstAccount,
        defaultAccountHint: options.defaultAccountHint,
        forceAccountId: options.forceAccountId,
        forceAccount: options.forceAccount,
        fullContext: compoundSplit[0],
        warnings,
      })
    );

    if (first.amount <= 0) warnings.push("No se detectó un monto claro en el mensaje.");
    return { primary: first, additional_movements: additional, warnings, raw_text: raw };
  }

  const primary = parseSingleClause(raw, catalog, { ...options, warnings });
  if (primary.amount <= 0) warnings.push("No se pudo extraer un monto numérico válido del texto.");
  if (!primary.account_id) warnings.push("No se encontró una cuenta activa para asociar el movimiento.");

  return { primary, additional_movements: [], warnings, raw_text: raw };
}