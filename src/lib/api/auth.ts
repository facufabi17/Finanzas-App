import crypto from "crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { ApiKeyScope } from "@/types/finance";

export interface AuthenticatedApiContext {
  userId: string;
  apiKeyId: string;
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

// Valida la API Key contra Supabase (SHA-256), verifica estado activo y scope requerido
export async function authenticateApiKey(
  request: NextRequest,
  requiredScope?: ApiKeyScope
): Promise<
  | { ok: true; ctx: AuthenticatedApiContext }
  | { ok: false; response: NextResponse }
> {
  const supabase = createSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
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

  if (error || !keyRow) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: "INVALID_API_KEY",
          message: "API Key inválida, inexistente o revocada.",
        },
        { status: 401 }
      ),
    };
  }

  const scopes = (keyRow.scopes || []) as ApiKeyScope[];
  if (requiredScope && !scopes.includes(requiredScope)) {
    return {
      ok: false,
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
      scopes,
      supabase,
    },
  };
}