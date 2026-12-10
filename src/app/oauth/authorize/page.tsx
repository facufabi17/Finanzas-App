import React from "react";
import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAllowedRedirectUri, resolveGrantedScopes } from "@/lib/oauth/helpers";
import { OAuthConsentCard } from "@/components/oauth/OAuthConsentCard";

interface OAuthAuthorizePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function getParam(sp: Record<string, string | string[] | undefined>, key: string): string {
  const val = sp[key];
  return typeof val === "string" ? val : Array.isArray(val) ? val[0] || "" : "";
}

// Pantalla de consentimiento OAuth 2.0 autenticada con Supabase Auth
export default async function OAuthAuthorizePage({ searchParams }: OAuthAuthorizePageProps) {
  const sp = await searchParams;
  const clientId = getParam(sp, "client_id").trim();
  const redirectUri = getParam(sp, "redirect_uri").trim();
  const state = getParam(sp, "state");
  const scope = getParam(sp, "scope");
  const codeChallenge = getParam(sp, "code_challenge");
  const codeChallengeMethod = getParam(sp, "code_challenge_method");

  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();

  if (!supabase || !admin) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#090d16] text-slate-100">
        <div className="max-w-md rounded-2xl border border-rose-500/30 bg-[#111827] p-6 text-sm text-rose-300">
          Supabase no está configurado en el servidor.
        </div>
      </div>
    );
  }

  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user) {
    const qs = new URLSearchParams();
    if (clientId) qs.set("client_id", clientId);
    if (redirectUri) qs.set("redirect_uri", redirectUri);
    qs.set("response_type", "code");
    if (state) qs.set("state", state);
    if (scope) qs.set("scope", scope);
    if (codeChallenge) qs.set("code_challenge", codeChallenge);
    if (codeChallengeMethod) qs.set("code_challenge_method", codeChallengeMethod);
    redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${qs.toString()}`)}`);
  }

  if (!clientId || !redirectUri) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#090d16] text-slate-100">
        <div className="max-w-md rounded-2xl border border-rose-500/30 bg-[#111827] p-6 text-sm text-rose-300">
          Solicitud OAuth incompleta: faltan <code>client_id</code> o <code>redirect_uri</code>.
        </div>
      </div>
    );
  }

  const { data: client } = await admin
    .from("oauth_clients")
    .select("id, user_id, name, client_id, allowed_redirect_uris, scopes, is_active")
    .eq("client_id", clientId)
    .eq("is_active", true)
    .maybeSingle();

  if (!client || !isAllowedRedirectUri(redirectUri, client.allowed_redirect_uris)) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#090d16] text-slate-100">
        <div className="max-w-md rounded-2xl border border-rose-500/30 bg-[#111827] p-6 text-sm text-rose-300">
          Cliente OAuth inválido, revocado o <code>redirect_uri</code> no permitido.
        </div>
      </div>
    );
  }

  if (client.user_id !== userData.user.id) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4 bg-[#090d16] text-slate-100">
        <div className="max-w-md rounded-2xl border border-amber-500/30 bg-[#111827] p-6 text-sm text-amber-200 space-y-2">
          <p className="font-bold">Cuenta incorrecta</p>
          <p className="text-xs text-slate-400">
            Iniciaste sesión como <strong>{userData.user.email}</strong>, pero este cliente OAuth
            pertenece a otro usuario. Cerrá sesión e iniciá con la cuenta que creó el conector.
          </p>
        </div>
      </div>
    );
  }

  const grantedScopes = resolveGrantedScopes(scope, client.scopes || []);

  return (
    <OAuthConsentCard
      clientName={client.name}
      clientId={client.client_id}
      redirectUri={redirectUri}
      state={state}
      scope={scope}
      codeChallenge={codeChallenge}
      codeChallengeMethod={codeChallengeMethod}
      userEmail={userData.user.email || "tu cuenta"}
      grantedScopes={grantedScopes}
    />
  );
}
