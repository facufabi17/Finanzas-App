import crypto from "crypto";
import type { NextRequest } from "next/server";
import type { ApiKeyScope } from "@/types/finance";

export const DEFAULT_APP_URL = "https://finanzas-app-nine-mauve.vercel.app";

export const DEFAULT_OAUTH_SCOPES: ApiKeyScope[] = [
  "read:context",
  "read:summary",
  "read:transactions",
  "write:transactions",
  "ai:ingest",
];

// Duraciones de credenciales temporales OAuth 2.0 optimizadas para conectores MCP remotos
export const OAUTH_CODE_TTL_SECONDS = 300; // 5 minutos
export const OAUTH_ACCESS_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 días
export const OAUTH_REFRESH_TOKEN_TTL_SECONDS = 60 * 60 * 24 * 180; // 180 días (con renovación deslizante)

// Obtiene el origen público de la aplicación priorizando el host HTTPS real del request en producción
// (evita que un NEXT_PUBLIC_APP_URL=http://localhost:3000 heredado rompa el descubrimiento OAuth en Vercel)
export function getAppOrigin(request?: NextRequest): string {
  const isLocal = (val: string) =>
    val.includes("localhost") || val.includes("127.0.0.1") || val.includes("0.0.0.0");

  if (request) {
    const forwardedHost = (
      request.headers.get("x-forwarded-host") ||
      request.headers.get("host") ||
      ""
    )
      .split(",")[0]
      .trim();
    if (forwardedHost && !isLocal(forwardedHost)) {
      const forwardedProto = (request.headers.get("x-forwarded-proto") || "https")
        .split(",")[0]
        .trim();
      const proto = forwardedProto === "http" ? "https" : forwardedProto || "https";
      return `${proto}://${forwardedHost}`.replace(/\/+$/, "");
    }
    try {
      const url = new URL(request.url);
      if (url.origin && !isLocal(url.origin)) {
        return url.origin.replace(/^http:\/\//i, "https://").replace(/\/+$/, "");
      }
    } catch {
      // Continúa al siguiente fallback
    }
  }

  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured && !isLocal(configured)) {
    return configured.replace(/\/+$/, "");
  }

  return DEFAULT_APP_URL;
}

// Hash SHA-256 en hexadecimal para guardar secretos, códigos y tokens sin texto plano
export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value.trim()).digest("hex");
}

// Comparación en tiempo constante para hashes o secretos
export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Genera un token aleatorio URL-safe con prefijo identificable
export function generateOpaqueToken(prefix: string, bytes = 24): {
  raw: string;
  prefix: string;
  hash: string;
} {
  const raw = `${prefix}${crypto.randomBytes(bytes).toString("base64url")}`;
  return {
    raw,
    prefix: raw.slice(0, Math.min(14, raw.length)),
    hash: sha256Hex(raw),
  };
}

// Genera par client_id / client_secret para un nuevo conector OAuth
export function generateOAuthClientCredentials(): {
  clientId: string;
  clientSecret: string;
  secretPrefix: string;
  secretHash: string;
} {
  const clientId = `fp_cli_${crypto.randomBytes(12).toString("hex")}`;
  const secret = generateOpaqueToken("fp_sec_", 24);
  return {
    clientId,
    clientSecret: secret.raw,
    secretPrefix: secret.prefix,
    secretHash: secret.hash,
  };
}

// Valida PKCE (RFC 7636) soportando S256 (estándar MCP) y plain
export function verifyPkceChallenge(
  codeVerifier: string | null | undefined,
  codeChallenge: string | null | undefined,
  codeChallengeMethod: string | null | undefined
): boolean {
  if (!codeChallenge) return true;
  if (!codeVerifier) return false;

  const method = (codeChallengeMethod || "S256").toUpperCase();
  if (method === "S256") {
    const computed = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
    return timingSafeEqualStr(computed, codeChallenge);
  }
  if (method === "PLAIN") {
    return timingSafeEqualStr(codeVerifier, codeChallenge);
  }
  return false;
}

// Valida que redirect_uri sea HTTPS (o localhost para desarrollo) y coincida con la whitelist si existe
export function isAllowedRedirectUri(redirectUri: string, allowedList?: string[] | null): boolean {
  let parsed: URL;
  try {
    parsed = new URL(redirectUri);
  } catch {
    return false;
  }

  const isLocalhost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalhost)) {
    return false;
  }

  if (allowedList && allowedList.length > 0) {
    return allowedList.includes(redirectUri);
  }
  return true;
}

// Normaliza una cadena de scopes OAuth ("read:context ai:ingest") contra los scopes permitidos del cliente
export function resolveGrantedScopes(
  requestedScopeStr: string | null | undefined,
  clientScopes: string[]
): ApiKeyScope[] {
  const allowed = (clientScopes.length > 0 ? clientScopes : DEFAULT_OAUTH_SCOPES) as ApiKeyScope[];
  if (!requestedScopeStr || !requestedScopeStr.trim()) {
    return allowed;
  }
  const requested = requestedScopeStr
    .trim()
    .split(/\s+/)
    .filter((s): s is ApiKeyScope => allowed.includes(s as ApiKeyScope));
  // Si el cliente pidió scopes genéricos (ej. "mcp" o "openid"), otorgamos los scopes configurados del cliente
  return requested.length > 0 ? requested : allowed;
}

// Header WWW-Authenticate conforme a RFC 9728 y RFC 6750 para descubrimiento y refresh automático en MCP
export function buildMcpWwwAuthenticateHeader(
  origin: string,
  options?: { error?: string; errorDescription?: string }
): string {
  const parts = [`resource_metadata="${origin}/.well-known/oauth-protected-resource"`];
  if (options?.error) {
    parts.push(`error="${options.error.replace(/"/g, "")}"`);
  }
  if (options?.errorDescription) {
    parts.push(`error_description="${options.errorDescription.replace(/"/g, "")}"`);
  }
  return `Bearer ${parts.join(", ")}`;
}

// Metadatos RFC 9728: OAuth 2.0 Protected Resource Metadata
export function buildProtectedResourceMetadata(origin: string) {
  return {
    resource: `${origin}/api/mcp`,
    authorization_servers: [origin],
    bearer_methods_supported: ["header"],
    scopes_supported: DEFAULT_OAUTH_SCOPES,
    resource_documentation: `${origin}/automations`,
  };
}

// Metadatos RFC 8414: OAuth 2.0 Authorization Server Metadata
export function buildAuthorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/api/oauth/authorize`,
    token_endpoint: `${origin}/api/oauth/token`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    token_endpoint_auth_methods_supported: ["client_secret_basic", "client_secret_post"],
    code_challenge_methods_supported: ["S256"],
    scopes_supported: DEFAULT_OAUTH_SCOPES,
  };
}

// Headers CORS estándar para endpoints públicos de descubrimiento, OAuth y MCP remoto
export function buildPublicCorsHeaders(methods = "GET, POST, DELETE, OPTIONS"): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": methods,
    "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Mcp-Session-Id, Mcp-Protocol-Version, x-api-key",
    "Access-Control-Expose-Headers": "WWW-Authenticate, Mcp-Session-Id",
  };
}
