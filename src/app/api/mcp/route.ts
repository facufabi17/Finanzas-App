import { NextRequest, NextResponse } from "next/server";
import { authenticateApiKey, extractApiKeyFromRequest } from "@/lib/api/auth";
import {
  buildMcpWwwAuthenticateHeader,
  buildPublicCorsHeaders,
  getAppOrigin,
} from "@/lib/oauth/helpers";
import { GET as handleV1Context } from "@/app/api/v1/context/route";
import { POST as handleV1AiIngest } from "@/app/api/v1/ai/ingest/route";
import { GET as handleV1Summary } from "@/app/api/v1/summary/route";

// Definición de las 3 herramientas MCP expuestas a clientes remotos (Gemini Web, etc.)
const MCP_TOOLS = [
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
            "Descripción natural en español del movimiento (ej. 'Hoy gasté 5600 en un café en Mercado Pago' o 'Transferencia de 50000 ARS desde Banco Galicia hacia Mercado Pago').",
        },
        dry_run: {
          type: "boolean",
          description:
            "Si es true, solo interpreta y simula el movimiento sin guardarlo. Si es false (por defecto), lo registra definitivamente.",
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
            "ID o nombre exacto de cuenta para forzar la cuenta origen sin inferir otra desde el texto.",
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
            "Fecha ISO opcional (ej. '2026-12-10') si se desea forzar una fecha distinta a la inferida del texto.",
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

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function mcpHeaders(origin: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    ...buildPublicCorsHeaders("GET, POST, DELETE, OPTIONS"),
    ...extra,
    ...(extra["WWW-Authenticate"]
      ? {}
      : {}),
  };
}

// Construye respuesta 401 con header WWW-Authenticate conforme a RFC 9728 para clientes MCP OAuth
function unauthorizedMcpResponse(origin: string, originalRes?: NextResponse) {
  const status = originalRes?.status || 401;
  const headers: Record<string, string> = {
    ...buildPublicCorsHeaders("GET, POST, DELETE, OPTIONS"),
    ...(status === 401 ? { "WWW-Authenticate": buildMcpWwwAuthenticateHeader(origin) } : {}),
  };
  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32001,
        message:
          status === 401
            ? "Autenticación requerida. Enviá un Bearer token OAuth 2.0 o API Key válida."
            : "Error de autenticación o permisos insuficientes.",
      },
    },
    { status, headers }
  );
}

// Invoca un Route Handler interno de /api/v1/* reutilizando el token Bearer ya validado
async function invokeInternalTool(
  origin: string,
  bearerToken: string,
  name: string,
  args: Record<string, unknown>
): Promise<{ content: Array<{ type: "text"; text: string }>; isError: boolean }> {
  const authHeaders = {
    Authorization: `Bearer ${bearerToken}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  try {
    let response: Response;

    if (name === "finanzas_context") {
      const req = new NextRequest(`${origin}/api/v1/context`, {
        method: "GET",
        headers: authHeaders,
      });
      response = await handleV1Context(req);
    } else if (name === "finanzas_ingest") {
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

      const req = new NextRequest(`${origin}/api/v1/ai/ingest`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify(payload),
      });
      response = await handleV1AiIngest(req);
    } else if (name === "finanzas_summary") {
      const params = new URLSearchParams();
      if (args.from) params.set("from", String(args.from));
      if (args.to) params.set("to", String(args.to));
      const qs = params.toString() ? `?${params.toString()}` : "";
      const req = new NextRequest(`${origin}/api/v1/summary${qs}`, {
        method: "GET",
        headers: authHeaders,
      });
      response = await handleV1Summary(req);
    } else {
      return {
        content: [{ type: "text", text: `Herramienta desconocida: ${name}` }],
        isError: true,
      };
    }

    const rawText = await response.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = { raw_response: rawText };
    }

    return {
      content: [{ type: "text", text: JSON.stringify(parsed, null, 2) }],
      isError: !response.ok,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      content: [{ type: "text", text: `Error ejecutando ${name}: ${message}` }],
      isError: true,
    };
  }
}

// Procesa un mensaje JSON-RPC 2.0 individual y devuelve la respuesta (o null si es notificación)
async function processJsonRpcMessage(
  msg: JsonRpcRequest,
  origin: string,
  bearerToken: string
): Promise<Record<string, unknown> | null> {
  const id = msg.id;
  const method = msg.method || "";
  const params = (msg.params || {}) as Record<string, unknown>;
  const isNotification = id === undefined || id === null;

  if (method === "initialize") {
    const protocolVersion =
      typeof params.protocolVersion === "string" && params.protocolVersion
        ? params.protocolVersion
        : "2025-03-26";
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      result: {
        protocolVersion,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: "finanzas-pro-mcp",
          version: "1.1.0",
        },
      },
    };
  }

  if (
    method === "notifications/initialized" ||
    method === "notifications/cancelled" ||
    method.startsWith("notifications/")
  ) {
    return null;
  }

  if (method === "ping") {
    if (isNotification) return null;
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      result: { tools: MCP_TOOLS },
    };
  }

  if (method === "tools/call") {
    const toolName = typeof params.name === "string" ? params.name : "";
    const toolArgs =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {};
    const result = await invokeInternalTool(origin, bearerToken, toolName, toolArgs);
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      result,
    };
  }

  if (isNotification) return null;

  return {
    jsonrpc: "2.0",
    id,
    error: {
      code: -32601,
      message: `Método MCP no soportado: ${method}`,
    },
  };
}

export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: mcpHeaders(getAppOrigin(request)),
  });
}

// GET /api/mcp - Según especificación MCP Streamable HTTP, servidores stateless pueden responder 405
export async function GET(request: NextRequest) {
  const origin = getAppOrigin(request);
  const auth = await authenticateApiKey(request);
  if (!auth.ok) {
    return unauthorizedMcpResponse(origin, auth.response);
  }

  return NextResponse.json(
    {
      error: "METHOD_NOT_ALLOWED",
      message:
        "Este servidor MCP opera en modo Streamable HTTP stateless sobre POST /api/mcp y no mantiene streams SSE salientes.",
    },
    {
      status: 405,
      headers: mcpHeaders(origin, { Allow: "POST, DELETE, OPTIONS" }),
    }
  );
}

// DELETE /api/mcp - Cierre de sesión MCP Streamable HTTP (no-op en modo stateless)
export async function DELETE(request: NextRequest) {
  const origin = getAppOrigin(request);
  const auth = await authenticateApiKey(request);
  if (!auth.ok) {
    return unauthorizedMcpResponse(origin, auth.response);
  }

  return new NextResponse(null, {
    status: 204,
    headers: mcpHeaders(origin),
  });
}

// POST /api/mcp - Transporte MCP Streamable HTTP JSON-RPC 2.0
export async function POST(request: NextRequest) {
  const origin = getAppOrigin(request);
  const auth = await authenticateApiKey(request);
  if (!auth.ok) {
    return unauthorizedMcpResponse(origin, auth.response);
  }

  const bearerToken = extractApiKeyFromRequest(request);
  if (!bearerToken) {
    return unauthorizedMcpResponse(origin);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "JSON inválido en el cuerpo de la solicitud." },
      },
      { status: 400, headers: mcpHeaders(origin) }
    );
  }

  // Soporta tanto mensajes individuales como batches JSON-RPC 2.0
  if (Array.isArray(body)) {
    const responses = (
      await Promise.all(
        body.map((item) =>
          item && typeof item === "object"
            ? processJsonRpcMessage(item as JsonRpcRequest, origin, bearerToken)
            : Promise.resolve({
                jsonrpc: "2.0",
                id: null,
                error: { code: -32600, message: "Solicitud JSON-RPC inválida." },
              })
        )
      )
    ).filter((r): r is Record<string, unknown> => r !== null);

    if (responses.length === 0) {
      return new NextResponse(null, { status: 202, headers: mcpHeaders(origin) });
    }
    return NextResponse.json(responses, { status: 200, headers: mcpHeaders(origin) });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Solicitud JSON-RPC inválida." },
      },
      { status: 400, headers: mcpHeaders(origin) }
    );
  }

  const result = await processJsonRpcMessage(body as JsonRpcRequest, origin, bearerToken);
  if (!result) {
    // Notificaciones JSON-RPC responden 202 Accepted según spec Streamable HTTP
    return new NextResponse(null, { status: 202, headers: mcpHeaders(origin) });
  }

  return NextResponse.json(result, { status: 200, headers: mcpHeaders(origin) });
}
