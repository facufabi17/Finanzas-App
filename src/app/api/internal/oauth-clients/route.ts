import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  DEFAULT_OAUTH_SCOPES,
  generateOAuthClientCredentials,
} from "@/lib/oauth/helpers";

// GET /api/internal/oauth-clients - Lista clientes OAuth del usuario autenticado (sin exponer hashes)
export async function GET() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "SUPABASE_NOT_CONFIGURED" }, { status: 503 });
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { data, error } = await supabase
    .from("oauth_clients")
    .select(
      "id, user_id, name, client_id, client_secret_prefix, scopes, is_active, last_used_at, created_at"
    )
    .eq("user_id", userData.user.id)
    .order("created_at", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ clients: data || [] });
}

// POST /api/internal/oauth-clients - Genera un nuevo par client_id / client_secret para MCP remoto
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "SUPABASE_NOT_CONFIGURED" }, { status: 503 });
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const name =
    typeof body.name === "string" && body.name.trim()
      ? body.name.trim()
      : "Gemini Web (MCP Remoto)";

  const { clientId, clientSecret, secretPrefix, secretHash } =
    generateOAuthClientCredentials();

  const { data, error } = await supabase
    .from("oauth_clients")
    .insert({
      user_id: userData.user.id,
      name,
      client_id: clientId,
      client_secret_prefix: secretPrefix,
      client_secret_hash: secretHash,
      scopes: DEFAULT_OAUTH_SCOPES,
      is_active: true,
    })
    .select(
      "id, user_id, name, client_id, client_secret_prefix, scopes, is_active, last_used_at, created_at"
    )
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: error?.message || "No se pudo crear el cliente OAuth." },
      { status: 500 }
    );
  }

  // client_secret en texto plano se devuelve UNA única vez
  return NextResponse.json(
    {
      client: data,
      client_id: clientId,
      client_secret: clientSecret,
    },
    { status: 201 }
  );
}

// DELETE /api/internal/oauth-clients?id=... - Revoca un cliente OAuth y todos sus tokens activos
export async function DELETE(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "SUPABASE_NOT_CONFIGURED" }, { status: 503 });
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const id = request.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "MISSING_ID" }, { status: 400 });
  }

  const { error: clientErr } = await supabase
    .from("oauth_clients")
    .update({ is_active: false })
    .eq("id", id)
    .eq("user_id", userData.user.id);

  if (clientErr) {
    return NextResponse.json({ error: clientErr.message }, { status: 500 });
  }

  // Revoca tokens asociados a ese cliente
  await supabase
    .from("oauth_tokens")
    .update({ is_revoked: true })
    .eq("oauth_client_id", id)
    .eq("user_id", userData.user.id);

  return NextResponse.json({ ok: true });
}
