import { NextRequest, NextResponse } from "next/server";
import {
  authenticateApiKey,
  extractApiKeyFromRequest,
  type ApiAuthErrorCode,
  type AuthenticatedApiContext,
} from "@/lib/api/auth";
import {
  buildMcpWwwAuthenticateHeader,
  buildPublicCorsHeaders,
  getAppOrigin,
} from "@/lib/oauth/helpers";
import { MCP_TOOLS } from "@/lib/mcp/tools-schema";
import { executeMcpTool } from "@/lib/mcp/executor";

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function mcpHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    ...buildPublicCorsHeaders("GET, POST, DELETE, OPTIONS"),
    ...extra,
  };
}

// Construye respuesta de error de autenticación conforme a RFC 9728 y RFC 6750 para clientes MCP OAuth
function unauthorizedMcpResponse(
  origin: string,
  originalRes?: NextResponse,
  authError?: ApiAuthErrorCode
) {
  const status = originalRes?.status || 401;

  // Si es un fallo temporal del backend (503), no enviamos WWW-Authenticate para que el cliente reintente sin desconectar
  if (status >= 500) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: {
          code: -32000,
          message: "Error temporal en el servidor de autenticación. Reintentá en unos segundos.",
        },
      },
      { status, headers: mcpHeaders() }
    );
  }

  let wwwAuthenticate: string | undefined;
  if (status === 401) {
    if (authError === "expired_token") {
      wwwAuthenticate = buildMcpWwwAuthenticateHeader(origin, {
        error: "invalid_token",
        errorDescription: "The access token expired",
      });
    } else if (authError === "invalid_token") {
      wwwAuthenticate = buildMcpWwwAuthenticateHeader(origin, {
        error: "invalid_token",
        errorDescription: "The access token is invalid or revoked",
      });
    } else {
      wwwAuthenticate = buildMcpWwwAuthenticateHeader(origin);
    }
  } else if (status === 403 && authError === "insufficient_scope") {
    wwwAuthenticate = buildMcpWwwAuthenticateHeader(origin, {
      error: "insufficient_scope",
      errorDescription: "Insufficient scope for this MCP resource",
    });
  }

  const headers: Record<string, string> = {
    ...buildPublicCorsHeaders("GET, POST, DELETE, OPTIONS"),
    ...(wwwAuthenticate ? { "WWW-Authenticate": wwwAuthenticate } : {}),
  };

  return NextResponse.json(
    {
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32001,
        message:
          authError === "expired_token"
            ? "El access_token expiró. Renovalo con tu refresh_token."
            : status === 401
              ? "Autenticación requerida. Enviá un Bearer token OAuth 2.0 o API Key válida."
              : "Error de autenticación o permisos insuficientes.",
      },
    },
    { status, headers }
  );
}

// Procesa un mensaje JSON-RPC 2.0 individual y devuelve la respuesta (o null si es notificación)
async function processJsonRpcMessage(
  msg: JsonRpcRequest,
  ctx: AuthenticatedApiContext,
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
          version: "2.0.0",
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
    const result = await executeMcpTool(ctx, origin, bearerToken, toolName, toolArgs);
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

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: mcpHeaders(),
  });
}

// GET /api/mcp - Según especificación MCP Streamable HTTP, servidores stateless pueden responder 405
export async function GET(request: NextRequest) {
  const origin = getAppOrigin(request);
  const auth = await authenticateApiKey(request);
  if (!auth.ok) {
    return unauthorizedMcpResponse(origin, auth.response, auth.authError);
  }

  return NextResponse.json(
    {
      error: "METHOD_NOT_ALLOWED",
      message:
        "Este servidor MCP opera en modo Streamable HTTP stateless sobre POST /api/mcp y no mantiene streams SSE salientes.",
    },
    {
      status: 405,
      headers: mcpHeaders({ Allow: "POST, DELETE, OPTIONS" }),
    }
  );
}

// DELETE /api/mcp - Cierre de sesión MCP Streamable HTTP (no-op en modo stateless)
export async function DELETE(request: NextRequest) {
  const origin = getAppOrigin(request);
  const auth = await authenticateApiKey(request);
  if (!auth.ok) {
    return unauthorizedMcpResponse(origin, auth.response, auth.authError);
  }

  return new NextResponse(null, {
    status: 204,
    headers: mcpHeaders(),
  });
}

// POST /api/mcp - Transporte MCP Streamable HTTP JSON-RPC 2.0 (20 herramientas CRUD completas)
export async function POST(request: NextRequest) {
  const origin = getAppOrigin(request);
  const auth = await authenticateApiKey(request);
  if (!auth.ok) {
    return unauthorizedMcpResponse(origin, auth.response, auth.authError);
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
      { status: 400, headers: mcpHeaders() }
    );
  }

  // Soporta tanto mensajes individuales como batches JSON-RPC 2.0
  if (Array.isArray(body)) {
    const responses = (
      await Promise.all(
        body.map((item) =>
          item && typeof item === "object"
            ? processJsonRpcMessage(item as JsonRpcRequest, auth.ctx, origin, bearerToken)
            : Promise.resolve({
                jsonrpc: "2.0",
                id: null,
                error: { code: -32600, message: "Solicitud JSON-RPC inválida." },
              })
        )
      )
    ).filter((r): r is Record<string, unknown> => r !== null);

    if (responses.length === 0) {
      return new NextResponse(null, { status: 202, headers: mcpHeaders() });
    }
    return NextResponse.json(responses, { status: 200, headers: mcpHeaders() });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32600, message: "Solicitud JSON-RPC inválida." },
      },
      { status: 400, headers: mcpHeaders() }
    );
  }

  const result = await processJsonRpcMessage(
    body as JsonRpcRequest,
    auth.ctx,
    origin,
    bearerToken
  );
  if (!result) {
    return new NextResponse(null, { status: 202, headers: mcpHeaders() });
  }

  return NextResponse.json(result, { status: 200, headers: mcpHeaders() });
}
