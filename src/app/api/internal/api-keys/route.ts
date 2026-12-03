import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { generateRawApiKey } from "@/lib/api/auth";
import type { ApiKeyScope } from "@/types/finance";

const VALID_SCOPES: ApiKeyScope[] = [
  "read:context",
  "read:summary",
  "read:transactions",
  "write:transactions",
  "ai:ingest",
];

// Crea una API Key real (guardando solo el hash SHA-256 en Supabase) para el usuario con sesión activa
export async function POST(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "SUPABASE_NOT_CONFIGURED" }, { status: 503 });
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const body = await request.json();
  const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : "Integración IA";
  const requestedScopes = Array.isArray(body.scopes)
    ? body.scopes.filter((s: unknown): s is ApiKeyScope => VALID_SCOPES.includes(s as ApiKeyScope))
    : VALID_SCOPES;

  const { rawKey, prefix, hash } = generateRawApiKey();

  const { data, error } = await supabase
    .from("api_keys")
    .insert({
      user_id: userData.user.id,
      name,
      key_prefix: prefix,
      key_hash: hash,
      scopes: requestedScopes.length > 0 ? requestedScopes : VALID_SCOPES,
      is_active: true,
    })
    .select("id, user_id, name, key_prefix, scopes, last_used_at, is_active, created_at")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: error?.message || "No se pudo crear la API Key" }, { status: 500 });
  }

  // La clave en texto plano se devuelve UNA única vez al crearla
  return NextResponse.json({ apiKey: data, rawKey }, { status: 201 });
}

// Revoca una API Key existente del usuario autenticado
export async function DELETE(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "SUPABASE_NOT_CONFIGURED" }, { status: 503 });
  }
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "MISSING_ID" }, { status: 400 });
  }

  const { error } = await supabase
    .from("api_keys")
    .update({ is_active: false })
    .eq("id", id)
    .eq("user_id", userData.user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}