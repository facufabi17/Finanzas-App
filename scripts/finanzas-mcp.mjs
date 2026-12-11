#!/usr/bin/env node
/**
 * Servidor MCP (Model Context Protocol) liviano en Node.js puro (sin dependencias externas)
 * que conecta clientes stdio (Google Antigravity, Claude Desktop, etc.) con el servidor MCP
 * remoto completo de FinanzasPro (POST /api/mcp).
 *
 * Al delegar tools/list y tools/call directamente a /api/mcp, expone automáticamente las
 * 20 herramientas CRUD completas sin duplicar lógica ni esquemas.
 *
 * Variables de entorno:
 *   FINANZAS_API_URL=https://finanzas-app-nine-mauve.vercel.app
 *   FINANZAS_API_KEY=fp_live_...
 */

import readline from "readline";

const API_URL = (
  process.env.FINANZAS_API_URL || "https://finanzas-app-nine-mauve.vercel.app"
).replace(/\/+$/, "");
const API_KEY = (process.env.FINANZAS_API_KEY || "").trim();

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

// Reenvía una solicitud JSON-RPC 2.0 al endpoint MCP remoto de FinanzasPro (/api/mcp)
async function forwardToRemoteMcp(payload) {
  if (!API_KEY) {
    throw new Error(
      "Falta configurar FINANZAS_API_KEY en el bloque 'env' de mcp_config.json."
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);

  try {
    const res = await fetch(`${API_URL}/api/mcp`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (res.status === 202 || res.status === 204) {
      return null;
    }

    const raw = await res.text();
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      const errMsg =
        parsed?.error?.message || parsed?.message || `Error HTTP ${res.status}`;
      throw new Error(`HTTP ${res.status}: ${errMsg}`);
    }

    return parsed;
  } finally {
    clearTimeout(timeout);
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
        version: "2.0.0",
      },
    });
    return;
  }

  if (
    method === "notifications/initialized" ||
    method === "notifications/cancelled" ||
    (typeof method === "string" && method.startsWith("notifications/"))
  ) {
    return;
  }

  if (method === "ping") {
    if (!isNotification) sendResult(id, {});
    return;
  }

  if (method === "tools/list" || method === "tools/call") {
    try {
      const remoteResp = await forwardToRemoteMcp(msg);
      if (!isNotification && remoteResp) {
        sendJsonRpc(remoteResp);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (method === "tools/call" && !isNotification) {
        sendResult(id, {
          content: [
            {
              type: "text",
              text: `Error al comunicarse con FinanzasPro (${API_URL}/api/mcp): ${message}`,
            },
          ],
          isError: true,
        });
      } else if (!isNotification) {
        sendError(id, -32000, `Error al conectar con ${API_URL}/api/mcp: ${message}`);
      }
    }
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
