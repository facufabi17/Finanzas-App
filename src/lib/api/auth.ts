import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { ApiKeyScope } from "@/types/finance";

export interface AuthenticatedApiContext {
  userId: string;
  apiKeyId: string | null;
  oauthTokenId?: string | null;
  authMethod: "api_key" | "oauth";
  scopes: ApiKeyScope[];
  supabase: NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
}

// Calcula hash SHA-256 en hexadecimal para comparar contra api_keys.key_hash
export function hashApiKey(rawKey: string): string {
  return crypto.createHash("sha256").update(rawKey.trim()).digest("hex");
}

// Genera una nueva API Key segura con prefijo identificable
export function generateRawApiKey(): { rawKey: string; prefix: string; hash: string } {
  const randomBytes = crypto.randomBytes(24).toString("hex");
  const rawKey = `fp_live_${randomBytes}`;
  const prefix = rawKey.slice(0, 12);
  const hash = hashApiKey(rawKey);
  return { rawKey, prefix, hash };
}

// Extrae la API Key del header Authorization: Bearer <key> o x-api-key
export function extractApiKeyFromRequest(request: NextRequest): string | null {
  const authHeader = request.headers.get("authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  const customHeader = request.headers.get("x-api-key");
  if (customHeader && customHeader.trim()) {
    return customHeader.trim();
  }
  return null;
}

export type ApiAuthErrorCode =
  | "missing_token"
  | "invalid_token"
  | "expired_token"
  | "insufficient_scope"
  | "backend_error";

// Valida la API Key contra Supabase (SHA-256), verifica estado activo y scope requerido
export async function authenticateApiKey(
  request: NextRequest,
  requiredScope?: ApiKeyScope
): Promise<
  | { ok: true; ctx: AuthenticatedApiContext }
  | { ok: false; response: NextResponse; authError: ApiAuthErrorCode }
> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      authError: "backend_error",
      response: NextResponse.json(
        {
          error: "SUPABASE_NOT_CONFIGURED",
          message:
            "Configura NEXT_PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en el servidor para habilitar la API v1.",
        },
        { status: 503 }
      ),
    };
  }

  const rawKey = extractApiKeyFromRequest(request);
  if (!rawKey) {
    return {
      ok: false,
      authError: "missing_token",
      response: NextResponse.json(
        {
          error: "MISSING_API_KEY",
          message: "Envía tu API Key en 'Authorization: Bearer <api_key>' o header 'x-api-key'.",
        },
        { status: 401 }
      ),
    };
  }

  const keyHash = hashApiKey(rawKey);
  const { data: keyRow, error } = await supabase
    .from("api_keys")
    .select("id, user_id, scopes, is_active")
    .eq("key_hash", keyHash)
    .eq("is_active", true)
    .maybeSingle();

  if (!error && keyRow) {
    const scopes = (keyRow.scopes || []) as ApiKeyScope[];
    if (requiredScope && !scopes.includes(requiredScope)) {
      return {
        ok: false,
        authError: "insufficient_scope",
        response: NextResponse.json(
          {
            error: "INSUFFICIENT_SCOPE",
            message: `Esta API Key no cuenta con el permiso requerido: '${requiredScope}'.`,
            required_scope: requiredScope,
            granted_scopes: scopes,
          },
          { status: 403 }
        ),
      };
    }

    // Actualiza marca de último uso en segundo plano
    void supabase
      .from("api_keys")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", keyRow.id);

    return {
      ok: true,
      ctx: {
        userId: keyRow.user_id,
        apiKeyId: keyRow.id,
        oauthTokenId: null,
        authMethod: "api_key",
        scopes,
        supabase,
      },
    };
  }

  // Fallback: valida si el Bearer token corresponde a un access_token emitido por nuestro OAuth 2.0
  const { data: tokenRow, error: tokenErr } = await supabase
    .from("oauth_tokens")
    .select("id, user_id, oauth_client_id, scopes, expires_at, is_revoked")
    .eq("access_token_hash", keyHash)
    .eq("is_revoked", false)
    .maybeSingle();

  // Si falló la consulta a Supabase (timeout, red o cold start), responder 503 para evitar desconexiones OAuth falsas
  if (tokenErr) {
    return {
      ok: false,
      authError: "backend_error",
      response: NextResponse.json(
        {
          error: "AUTH_BACKEND_UNAVAILABLE",
          message: "Error temporal verificando credenciales en el servidor. Reintentá en unos segundos.",
        },
        { status: 503 }
      ),
    };
  }

  if (!tokenRow) {
    // Si también falló la consulta previa de api_keys, tratarlo como error temporal del backend
    if (error) {
      return {
        ok: false,
        authError: "backend_error",
        response: NextResponse.json(
          {
            error: "AUTH_BACKEND_UNAVAILABLE",
            message: "Error temporal verificando credenciales en el servidor. Reintentá en unos segundos.",
          },
          { status: 503 }
        ),
      };
    }

    return {
      ok: false,
      authError: "invalid_token",
      response: NextResponse.json(
        {
          error: "INVALID_API_KEY",
          message: "Token o API Key inválida, inexistente o revocada.",
        },
        { status: 401 }
      ),
    };
  }

  if (new Date(tokenRow.expires_at).getTime() <= Date.now()) {
    return {
      ok: false,
      authError: "expired_token",
      response: NextResponse.json(
        {
          error: "TOKEN_EXPIRED",
          message: "El access_token de OAuth ha expirado. Utilizá el refresh_token para renovarlo.",
        },
        { status: 401 }
      ),
    };
  }

  const oauthScopes = (tokenRow.scopes || []) as ApiKeyScope[];
  if (requiredScope && !oauthScopes.includes(requiredScope)) {
    return {
      ok: false,
      authError: "insufficient_scope",
      response: NextResponse.json(
        {
          error: "INSUFFICIENT_SCOPE",
          message: `Este token OAuth no cuenta con el permiso requerido: '${requiredScope}'.`,
          required_scope: requiredScope,
          granted_scopes: oauthScopes,
        },
        { status: 403 }
      ),
    };
  }

  // Actualiza último uso del token y del cliente OAuth en segundo plano
  const nowIso = new Date().toISOString();
  void supabase.from("oauth_tokens").update({ last_used_at: nowIso }).eq("id", tokenRow.id);
  void supabase
    .from("oauth_clients")
    .update({ last_used_at: nowIso })
    .eq("id", tokenRow.oauth_client_id);

  return {
    ok: true,
    ctx: {
      userId: tokenRow.user_id,
      apiKeyId: null,
      oauthTokenId: tokenRow.id,
      authMethod: "oauth",
      scopes: oauthScopes,
      supabase,
    },
  };
}