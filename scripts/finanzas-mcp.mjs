#!/usr/bin/env node
/**
 * Servidor MCP (Model Context Protocol) liviano en Node.js puro (sin dependencias externas)
 * para conectar Google Antigravity globalmente con FinanzasPro (/api/v1/*).
 *
 * Transporte: stdio JSON-RPC 2.0 (estándar MCP).
 * Variables de entorno:
 *   FINANZAS_API_URL=https://finanzas-app-nine-mauve.vercel.app
 *   FINANZAS_API_KEY=fp_live_...
 */

import readline from "readline";

const API_URL = (
  process.env.FINANZAS_API_URL || "https://finanzas-app-nine-mauve.vercel.app"
).replace(/\/+$/, "");
const API_KEY = (process.env.FINANZAS_API_KEY || "").trim();

// Definición de las 3 herramientas MCP expuestas a Google Antigravity
const TOOLS = [
  {
    name: "finanzas_context",
    description:
      "Consulta el catálogo actual del usuario en FinanzasPro (cuentas activas con saldos, categorías, subcategorías, etiquetas, patrimonio neto, tipos de cambio y movimientos recientes). Úsala antes de registrar un movimiento si necesitás confirmar el nombre exacto de una cuenta o categoría, o cuando el usuario pregunte por sus saldos.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_ingest",
    description:
      "Registra (o simula con dry_run=true) gastos, ingresos o transferencias en lenguaje natural en español en FinanzasPro mediante POST /api/v1/ai/ingest. Aplica automáticamente las reglas del usuario y devuelve el resumen legible, el movimiento creado y el nuevo saldo de la cuenta.",
    inputSchema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description:
            "Descripción natural en español del movimiento (ej. 'Hoy gasté 5600 en un café en Mercado Pago' o 'Pasé 50000 de Banco Galicia a Mercado Pago').",
        },
        dry_run: {
          type: "boolean",
          description:
            "Si es true, solo interpreta y simula el movimiento sin guardarlo en la base de datos. Si es false (por defecto), lo registra definitivamente.",
          default: false,
        },
        auto_apply_rules: {
          type: "boolean",
          description:
            "Aplica automáticamente las reglas configuradas del usuario (por defecto true).",
          default: true,
        },
        default_account: {
          type: "string",
          description:
            "Nombre o ID de cuenta opcional por defecto si el texto no menciona ninguna cuenta.",
        },
        account_id: {
          type: "string",
          description:
            "ID o nombre exacto de cuenta para forzar la cuenta origen sin inferir otra desde el texto (recomendado al cargar resúmenes de tarjeta o cuando ya se conoce con certeza la cuenta).",
        },
        to_account_id: {
          type: "string",
          description:
            "ID o nombre exacto de cuenta destino para forzar en transferencias sobre el resultado del parser.",
        },
        type: {
          type: "string",
          enum: ["expense", "income", "transfer"],
          description:
            "Tipo de movimiento explícito ('expense', 'income' o 'transfer') para sobrescribir la clasificación del parser.",
        },
        category_id: {
          type: "string",
          description:
            "ID de categoría opcional para forzar una categoría específica sobre la inferencia del parser.",
        },
        subcategory_id: {
          type: "string",
          description:
            "ID de subcategoría opcional para forzar una subcategoría específica sobre la inferencia del parser.",
        },
        force_account: {
          type: "boolean",
          description:
            "Si es true y se pasa default_account o account_id, fuerza esa cuenta ignorando menciones ambiguas en el texto.",
          default: false,
        },
        external_ref: {
          type: "string",
          description:
            "Identificador único opcional para idempotencia (evita duplicados si se reintenta la misma operación).",
        },
        date: {
          type: "string",
          description:
            "Fecha ISO opcional (ej. '2026-12-07') si se desea forzar una fecha distinta a la inferida del texto.",
        },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_summary",
    description:
      "Consulta el resumen financiero del mes/ciclo actual (o de un rango de fechas) en FinanzasPro: patrimonio neto, ingresos totales, gastos totales, balance neto, saldos por cuenta y desglose por categoría.",
    inputSchema: {
      type: "object",
      properties: {
        from: {
          type: "string",
          description: "Fecha inicio opcional en formato YYYY-MM-DD.",
        },
        to: {
          type: "string",
          description: "Fecha fin opcional en formato YYYY-MM-DD.",
        },
      },
      additionalProperties: false,
    },
  },
];

// Envía una respuesta JSON-RPC 2.0 por stdout (una línea por mensaje, sin logs extra)
function sendJsonRpc(message) {
  process.stdout.write(JSON.stringify(message) + "\n");
}

function sendResult(id, result) {
  sendJsonRpc({ jsonrpc: "2.0", id, result });
}

function sendError(id, code, message, data) {
  sendJsonRpc({
    jsonrpc: "2.0",
    id,
    error: { code, message, ...(data !== undefined ? { data } : {}) },
  });
}

// Helper HTTP hacia la API v1 desplegada en Vercel
async function callFinanzasApi(endpoint, options = {}) {
  if (!API_KEY) {
    throw new Error(
      "Falta configurar FINANZAS_API_KEY en el bloque 'env' de mcp_config.json."
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25000);

  try {
    const res = await fetch(`${API_URL}${endpoint}`, {
      ...options,
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(options.headers || {}),
      },
    });

    const raw = await res.text();
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = { raw_response: raw };
    }

    if (!res.ok) {
      const errMsg =
        parsed?.message || parsed?.error || `Error HTTP ${res.status}`;
      throw new Error(`HTTP ${res.status}: ${errMsg}`);
    }

    return parsed;
  } finally {
    clearTimeout(timeout);
  }
}

// Ejecuta una herramienta MCP solicitada por el agente
async function handleToolCall(name, args = {}) {
  try {
    if (name === "finanzas_context") {
      const data = await callFinanzasApi("/api/v1/context", { method: "GET" });
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        isError: false,
      };
    }

    if (name === "finanzas_ingest") {
      const text = typeof args.text === "string" ? args.text.trim() : "";
      if (!text) {
        return {
          content: [{ type: "text", text: "Error: el parámetro 'text' es obligatorio." }],
          isError: true,
        };
      }

      const payload = {
        text,
        dry_run: Boolean(args.dry_run),
        auto_apply_rules: args.auto_apply_rules !== false,
        ...(args.default_account ? { default_account: String(args.default_account) } : {}),
        ...(args.account_id ? { account_id: String(args.account_id) } : {}),
        ...(args.to_account_id ? { to_account_id: String(args.to_account_id) } : {}),
        ...(args.type ? { type: String(args.type) } : {}),
        ...(args.category_id ? { category_id: String(args.category_id) } : {}),
        ...(args.subcategory_id ? { subcategory_id: String(args.subcategory_id) } : {}),
        ...(args.force_account === true ? { force_account: true } : {}),
        ...(args.external_ref ? { external_ref: String(args.external_ref) } : {}),
        ...(args.date ? { date: String(args.date) } : {}),
      };

      const data = await callFinanzasApi("/api/v1/ai/ingest", {
        method: "POST",
        body: JSON.stringify(payload),
      });

      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        isError: false,
      };
    }

    if (name === "finanzas_summary") {
      const params = new URLSearchParams();
      if (args.from) params.set("from", String(args.from));
      if (args.to) params.set("to", String(args.to));
      const qs = params.toString() ? `?${params.toString()}` : "";
      const data = await callFinanzasApi(`/api/v1/summary${qs}`, { method: "GET" });
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
        isError: false,
      };
    }

    return {
      content: [{ type: "text", text: `Herramienta desconocida: ${name}` }],
      isError: true,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text", text: `Error al comunicarse con FinanzasPro (${API_URL}): ${msg}` }],
      isError: true,
    };
  }
}

// Procesador de mensajes JSON-RPC entrantes por stdin
async function handleMessage(msg) {
  if (!msg || typeof msg !== "object") return;

  const { id, method, params } = msg;
  const isNotification = id === undefined || id === null;

  if (method === "initialize") {
    const protocolVersion =
      (params && typeof params.protocolVersion === "string" && params.protocolVersion) ||
      "2025-03-26";
    sendResult(id, {
      protocolVersion,
      capabilities: {
        tools: { listChanged: false },
      },
      serverInfo: {
        name: "finanzas-pro-mcp",
        version: "1.0.0",
      },
    });
    return;
  }

  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return;
  }

  if (method === "ping") {
    if (!isNotification) sendResult(id, {});
    return;
  }

  if (method === "tools/list") {
    sendResult(id, { tools: TOOLS });
    return;
  }

  if (method === "tools/call") {
    const toolName = params?.name;
    const toolArgs = params?.arguments || {};
    const result = await handleToolCall(toolName, toolArgs);
    sendResult(id, result);
    return;
  }

  if (!isNotification) {
    sendError(id, -32601, `Método no soportado: ${method}`);
  }
}

// Lectura línea por línea de mensajes MCP sobre stdio
const rl = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed);
    void handleMessage(parsed);
  } catch (err) {
    process.stderr.write(`[finanzas-mcp] JSON inválido: ${err}\n`);
  }
});

rl.on("close", () => {
  process.exit(0);
});
