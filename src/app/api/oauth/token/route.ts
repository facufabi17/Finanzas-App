import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  OAUTH_ACCESS_TOKEN_TTL_SECONDS,
  OAUTH_REFRESH_TOKEN_TTL_SECONDS,
  buildPublicCorsHeaders,
  generateOpaqueToken,
  sha256Hex,
  timingSafeEqualStr,
  verifyPkceChallenge,
} from "@/lib/oauth/helpers";

const TOKEN_HEADERS = {
  ...buildPublicCorsHeaders("POST, OPTIONS"),
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

function oauthError(error: string, description: string, status = 400) {
  return NextResponse.json(
    { error, error_description: description },
    { status, headers: TOKEN_HEADERS }
  );
}

// Lee parámetros tanto de application/x-www-form-urlencoded (estándar OAuth) como de application/json
async function parseTokenBody(request: NextRequest): Promise<Record<string, string>> {
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  const raw = await request.text();
  if (!raw.trim()) return {};

  if (contentType.includes("application/json")) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "string") out[k] = v;
      }
      return out;
    } catch {
      return {};
    }
  }

  const params = new URLSearchParams(raw);
  const out: Record<string, string> = {};
  params.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

// Extrae client_id y client_secret soportando client_secret_basic (Authorization: Basic) y client_secret_post
function extractClientCredentials(
  request: NextRequest,
  params: Record<string, string>
): { clientId: string; clientSecret: string } | null {
  const authHeader = request.headers.get("authorization") || "";
  if (authHeader.toLowerCase().startsWith("basic ")) {
    try {
      const decoded = Buffer.from(authHeader.slice(6).trim(), "base64").toString("utf8");
      const sepIdx = decoded.indexOf(":");
      if (sepIdx > 0) {
        const rawId = decoded.slice(0, sepIdx);
        const rawSecret = decoded.slice(sepIdx + 1);
        // Según RFC 6749, los valores en Basic pueden venir URL-encoded
        const clientId = decodeURIComponent(rawId);
        const clientSecret = decodeURIComponent(rawSecret);
        if (clientId && clientSecret) return { clientId, clientSecret };
      }
    } catch {
      return null;
    }
  }

  const clientId = params.client_id?.trim() || "";
  const clientSecret = params.client_secret?.trim() || "";
  if (clientId && clientSecret) {
    return { clientId, clientSecret };
  }
  return null;
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: TOKEN_HEADERS });
}

// POST /api/oauth/token
// Intercambia authorization_code (+ PKCE S256) o refresh_token por access_token + refresh_token
export async function POST(request: NextRequest) {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return oauthError("server_error", "Supabase admin no está configurado.", 503);
  }

  const params = await parseTokenBody(request);
  const grantType = params.grant_type?.trim() || "";

  const creds = extractClientCredentials(request, params);
  if (!creds) {
    return oauthError(
      "invalid_client",
      "Faltan credenciales de cliente (client_id y client_secret vía Basic Auth o body).",
      401
    );
  }

  // Verifica cliente OAuth activo y compara hash SHA-256 en tiempo constante
  const { data: client, error: clientErr } = await admin
    .from("oauth_clients")
    .select("id, user_id, client_id, client_secret_hash, scopes, is_active")
    .eq("client_id", creds.clientId)
    .eq("is_active", true)
    .maybeSingle();

  if (clientErr) {
    return oauthError(
      "server_error",
      "Error temporal verificando el cliente OAuth. Reintentá en unos segundos.",
      503
    );
  }

  if (!client) {
    return oauthError("invalid_client", "Cliente OAuth inválido o revocado.", 401);
  }

  const providedSecretHash = sha256Hex(creds.clientSecret);
  if (!timingSafeEqualStr(providedSecretHash, client.client_secret_hash)) {
    return oauthError("invalid_client", "Secreto del cliente incorrecto.", 401);
  }

  // 1) Flujo authorization_code
  if (grantType === "authorization_code") {
    const code = params.code?.trim() || "";
    const redirectUri = params.redirect_uri?.trim() || "";
    const codeVerifier = params.code_verifier?.trim() || "";

    if (!code) {
      return oauthError("invalid_request", "El parámetro 'code' es obligatorio.");
    }

    const codeHash = sha256Hex(code);
    const { data: codeRow, error: codeErr } = await admin
      .from("oauth_codes")
      .select("*")
      .eq("code_hash", codeHash)
      .maybeSingle();

    if (codeErr) {
      return oauthError(
        "server_error",
        "Error temporal verificando el código de autorización. Reintentá en unos segundos.",
        503
      );
    }

    if (!codeRow) {
      return oauthError("invalid_grant", "Código de autorización inválido o inexistente.");
    }

    if (codeRow.oauth_client_id !== client.id) {
      return oauthError("invalid_grant", "El código no pertenece a este cliente OAuth.");
    }

    if (codeRow.used_at) {
      return oauthError("invalid_grant", "El código de autorización ya fue utilizado.");
    }

    if (new Date(codeRow.expires_at).getTime() <= Date.now()) {
      return oauthError("invalid_grant", "El código de autorización ha expirado.");
    }

    if (redirectUri && codeRow.redirect_uri !== redirectUri) {
      return oauthError("invalid_grant", "El parámetro redirect_uri no coincide con el original.");
    }

    if (
      !verifyPkceChallenge(
        codeVerifier,
        codeRow.code_challenge,
        codeRow.code_challenge_method
      )
    ) {
      return oauthError("invalid_grant", "La verificación PKCE (code_verifier) falló.");
    }

    // Marca el código como usado (un solo uso)
    const nowIso = new Date().toISOString();
    const { error: markErr } = await admin
      .from("oauth_codes")
      .update({ used_at: nowIso })
      .eq("id", codeRow.id)
      .is("used_at", null);

    if (markErr) {
      return oauthError("invalid_grant", "No se pudo consumir el código de autorización.");
    }

    // Emite par access_token + refresh_token
    const accessToken = generateOpaqueToken("fp_oat_", 32);
    const refreshToken = generateOpaqueToken("fp_ort_", 32);
    const accessExpiresAt = new Date(
      Date.now() + OAUTH_ACCESS_TOKEN_TTL_SECONDS * 1000
    ).toISOString();
    const refreshExpiresAt = new Date(
      Date.now() + OAUTH_REFRESH_TOKEN_TTL_SECONDS * 1000
    ).toISOString();

    const grantedScopes = (codeRow.scopes || client.scopes || []) as string[];

    const { error: tokenInsertErr } = await admin.from("oauth_tokens").insert({
      user_id: codeRow.user_id,
      oauth_client_id: client.id,
      access_token_hash: accessToken.hash,
      refresh_token_hash: refreshToken.hash,
      scopes: grantedScopes,
      expires_at: accessExpiresAt,
      refresh_expires_at: refreshExpiresAt,
      is_revoked: false,
    });

    if (tokenInsertErr) {
      return oauthError("server_error", "No se pudo emitir el token de acceso.", 500);
    }

    void admin.from("oauth_clients").update({ last_used_at: nowIso }).eq("id", client.id);

    return NextResponse.json(
      {
        access_token: accessToken.raw,
        token_type: "Bearer",
        expires_in: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: refreshToken.raw,
        scope: grantedScopes.join(" "),
      },
      { status: 200, headers: TOKEN_HEADERS }
    );
  }

  // 2) Flujo refresh_token (estable y seguro ante concurrencia para clientes confidenciales)
  if (grantType === "refresh_token") {
    const refreshRaw = params.refresh_token?.trim() || "";
    if (!refreshRaw) {
      return oauthError("invalid_request", "El parámetro 'refresh_token' es obligatorio.");
    }

    const refreshHash = sha256Hex(refreshRaw);
    const { data: tokenRow, error: tokenErr } = await admin
      .from("oauth_tokens")
      .select("*")
      .eq("refresh_token_hash", refreshHash)
      .eq("is_revoked", false)
      .maybeSingle();

    // Si Supabase devuelve un error temporal, respondemos 503 para que el cliente reintente sin desconectar
    if (tokenErr) {
      return oauthError(
        "server_error",
        "Error temporal verificando el refresh_token. Reintentá en unos segundos.",
        503
      );
    }

    if (!tokenRow || tokenRow.oauth_client_id !== client.id) {
      return oauthError("invalid_grant", "refresh_token inválido o revocado.");
    }

    if (
      tokenRow.refresh_expires_at &&
      new Date(tokenRow.refresh_expires_at).getTime() <= Date.now()
    ) {
      return oauthError("invalid_grant", "El refresh_token ha expirado.");
    }

    const newAccess = generateOpaqueToken("fp_oat_", 32);
    const accessExpiresAt = new Date(
      Date.now() + OAUTH_ACCESS_TOKEN_TTL_SECONDS * 1000
    ).toISOString();
    const refreshExpiresAt = new Date(
      Date.now() + OAUTH_REFRESH_TOKEN_TTL_SECONDS * 1000
    ).toISOString();
    const nowIso = new Date().toISOString();
    const grantedScopes = (tokenRow.scopes || client.scopes || []) as string[];

    // Emitimos un nuevo access_token como fila independiente sin sobrescribir tokens en vuelo ni el refresh_token.
    // Esto evita condiciones de carrera (race conditions) cuando Gemini dispara refreshes concurrentes o retries.
    const { error: insertAccessErr } = await admin.from("oauth_tokens").insert({
      user_id: tokenRow.user_id,
      oauth_client_id: client.id,
      access_token_hash: newAccess.hash,
      refresh_token_hash: null,
      scopes: grantedScopes,
      expires_at: accessExpiresAt,
      refresh_expires_at: null,
      is_revoked: false,
      last_used_at: nowIso,
    });

    if (insertAccessErr) {
      return oauthError("server_error", "No se pudo renovar el token de acceso.", 500);
    }

    // Renovación deslizante del vencimiento del refresh_token maestro (sin rotarlo destructivamente)
    const { error: extendErr } = await admin
      .from("oauth_tokens")
      .update({
        refresh_expires_at: refreshExpiresAt,
        last_used_at: nowIso,
      })
      .eq("id", tokenRow.id);

    if (extendErr) {
      // No fallamos el refresh si solo falló la extensión de fecha, ya que el access_token fue emitido
      console.error("[oauth/token] No se pudo extender refresh_expires_at:", extendErr.message);
    }

    // Limpieza oportunista de access_tokens secundarios ya expirados de este cliente
    void admin
      .from("oauth_tokens")
      .delete()
      .eq("oauth_client_id", client.id)
      .is("refresh_token_hash", null)
      .lt("expires_at", nowIso);

    void admin.from("oauth_clients").update({ last_used_at: nowIso }).eq("id", client.id);

    return NextResponse.json(
      {
        access_token: newAccess.raw,
        token_type: "Bearer",
        expires_in: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: refreshRaw,
        scope: grantedScopes.join(" "),
      },
      { status: 200, headers: TOKEN_HEADERS }
    );
  }

  return oauthError(
    "unsupported_grant_type",
    "grant_type no soportado. Usá 'authorization_code' o 'refresh_token'."
  );
}
