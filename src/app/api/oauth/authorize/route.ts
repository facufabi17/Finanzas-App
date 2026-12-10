import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  OAUTH_CODE_TTL_SECONDS,
  generateOpaqueToken,
  getAppOrigin,
  isAllowedRedirectUri,
  resolveGrantedScopes,
} from "@/lib/oauth/helpers";

// GET /api/oauth/authorize
// Valida parámetros OAuth 2.0 y redirige a /login (si no hay sesión) o a la pantalla de aprobación /oauth/authorize
export async function GET(request: NextRequest) {
  const admin = createSupabaseAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "server_error", error_description: "Supabase admin no está configurado." },
      { status: 503 }
    );
  }

  const origin = getAppOrigin(request);
  const sp = request.nextUrl.searchParams;
  const responseType = sp.get("response_type") || "";
  const clientId = sp.get("client_id")?.trim() || "";
  const redirectUri = sp.get("redirect_uri")?.trim() || "";
  const state = sp.get("state") || "";
  const scope = sp.get("scope") || "";
  const codeChallenge = sp.get("code_challenge") || "";
  const codeChallengeMethod = sp.get("code_challenge_method") || "";

  if (!clientId || !redirectUri) {
    return NextResponse.json(
      { error: "invalid_request", error_description: "Faltan client_id o redirect_uri." },
      { status: 400 }
    );
  }

  const { data: client, error: clientErr } = await admin
    .from("oauth_clients")
    .select("id, user_id, name, client_id, allowed_redirect_uris, scopes, is_active")
    .eq("client_id", clientId)
    .eq("is_active", true)
    .maybeSingle();

  if (clientErr || !client) {
    return NextResponse.json(
      { error: "unauthorized_client", error_description: "client_id inválido o revocado." },
      { status: 400 }
    );
  }

  if (!isAllowedRedirectUri(redirectUri, client.allowed_redirect_uris)) {
    return NextResponse.json(
      { error: "invalid_request", error_description: "redirect_uri no permitido o inválido." },
      { status: 400 }
    );
  }

  if (responseType !== "code") {
    const errUrl = new URL(redirectUri);
    errUrl.searchParams.set("error", "unsupported_response_type");
    if (state) errUrl.searchParams.set("state", state);
    return NextResponse.redirect(errUrl);
  }

  // Reconstruye query limpia para la pantalla de consentimiento
  const consentParams = new URLSearchParams();
  consentParams.set("response_type", "code");
  consentParams.set("client_id", clientId);
  consentParams.set("redirect_uri", redirectUri);
  if (state) consentParams.set("state", state);
  if (scope) consentParams.set("scope", scope);
  if (codeChallenge) consentParams.set("code_challenge", codeChallenge);
  if (codeChallengeMethod) consentParams.set("code_challenge_method", codeChallengeMethod);

  const consentPath = `/oauth/authorize?${consentParams.toString()}`;

  // Verifica si el usuario ya tiene sesión activa en Supabase Auth
  const supabase = await createSupabaseServerClient();
  const { data: userData } = supabase ? await supabase.auth.getUser() : { data: { user: null } };

  if (!userData.user) {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("next", consentPath);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.redirect(new URL(consentPath, origin));
}

// POST /api/oauth/authorize
// Ejecutado desde la pantalla de consentimiento (/oauth/authorize) para aprobar o denegar y emitir el authorization_code
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ error: "SUPABASE_NOT_CONFIGURED" }, { status: 503 });
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return NextResponse.json({ error: "UNAUTHORIZED", message: "Iniciá sesión primero." }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON" }, { status: 400 });
  }

  const decision = body.decision === "approve" ? "approve" : "deny";
  const clientId = typeof body.client_id === "string" ? body.client_id.trim() : "";
  const redirectUri = typeof body.redirect_uri === "string" ? body.redirect_uri.trim() : "";
  const state = typeof body.state === "string" ? body.state : "";
  const scope = typeof body.scope === "string" ? body.scope : "";
  const codeChallenge = typeof body.code_challenge === "string" ? body.code_challenge.trim() : "";
  const codeChallengeMethod =
    typeof body.code_challenge_method === "string" ? body.code_challenge_method.trim() : "";

  if (!clientId || !redirectUri) {
    return NextResponse.json({ error: "Faltan client_id o redirect_uri." }, { status: 400 });
  }

  const { data: client, error: clientErr } = await admin
    .from("oauth_clients")
    .select("id, user_id, name, client_id, allowed_redirect_uris, scopes, is_active")
    .eq("client_id", clientId)
    .eq("is_active", true)
    .maybeSingle();

  if (clientErr || !client) {
    return NextResponse.json({ error: "Cliente OAuth inválido o revocado." }, { status: 400 });
  }

  if (!isAllowedRedirectUri(redirectUri, client.allowed_redirect_uris)) {
    return NextResponse.json({ error: "redirect_uri no permitido." }, { status: 400 });
  }

  // Por seguridad, solo el dueño del cliente OAuth puede autorizarlo para acceder a sus finanzas
  if (client.user_id !== userData.user.id) {
    return NextResponse.json(
      {
        error:
          "Este cliente OAuth pertenece a otra cuenta de FinanzasPro. Iniciá sesión con la cuenta que generó estas credenciales.",
      },
      { status: 403 }
    );
  }

  const callbackUrl = new URL(redirectUri);

  if (decision !== "approve") {
    callbackUrl.searchParams.set("error", "access_denied");
    callbackUrl.searchParams.set("error_description", "El usuario rechazó la solicitud de acceso.");
    if (state) callbackUrl.searchParams.set("state", state);
    return NextResponse.json({ redirect_to: callbackUrl.toString() });
  }

  // Emite un authorization_code de un solo uso (expira en 5 minutos)
  const codeToken = generateOpaqueToken("fp_code_", 24);
  const grantedScopes = resolveGrantedScopes(scope, client.scopes || []);
  const expiresAt = new Date(Date.now() + OAUTH_CODE_TTL_SECONDS * 1000).toISOString();

  const { error: insertErr } = await admin.from("oauth_codes").insert({
    user_id: userData.user.id,
    oauth_client_id: client.id,
    code_hash: codeToken.hash,
    redirect_uri: redirectUri,
    scopes: grantedScopes,
    code_challenge: codeChallenge || null,
    code_challenge_method: codeChallenge ? codeChallengeMethod || "S256" : null,
    expires_at: expiresAt,
  });

  if (insertErr) {
    return NextResponse.json(
      { error: insertErr.message || "No se pudo generar el código de autorización." },
      { status: 500 }
    );
  }

  callbackUrl.searchParams.set("code", codeToken.raw);
  if (state) callbackUrl.searchParams.set("state", state);

  return NextResponse.json({ redirect_to: callbackUrl.toString() });
}
