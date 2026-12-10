"use client";

import React, { useState } from "react";
import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";

interface OAuthConsentCardProps {
  clientName: string;
  clientId: string;
  redirectUri: string;
  state: string;
  scope: string;
  codeChallenge: string;
  codeChallengeMethod: string;
  userEmail: string;
  grantedScopes: string[];
}

const SCOPE_LABELS: Record<string, string> = {
  "read:context": "Leer catálogo de cuentas, saldos, categorías y etiquetas",
  "read:summary": "Consultar resumen financiero y patrimonio neto",
  "read:transactions": "Leer historial de movimientos",
  "write:transactions": "Registrar movimientos financieros",
  "ai:ingest": "Ingerir gastos, ingresos y transferencias en lenguaje natural",
};

export function OAuthConsentCard({
  clientName,
  clientId,
  redirectUri,
  state,
  scope,
  codeChallenge,
  codeChallengeMethod,
  userEmail,
  grantedScopes,
}: OAuthConsentCardProps) {
  const [submitting, setSubmitting] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState<string | null>(null);

  let redirectHost = redirectUri;
  try {
    redirectHost = new URL(redirectUri).origin;
  } catch {
    // Mantiene el valor original si no parsea
  }

  const handleDecision = async (decision: "approve" | "deny") => {
    setSubmitting(decision);
    setError(null);
    try {
      const res = await fetch("/api/oauth/authorize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          client_id: clientId,
          redirect_uri: redirectUri,
          state,
          scope,
          code_challenge: codeChallenge,
          code_challenge_method: codeChallengeMethod,
        }),
      });
      const data = (await res.json()) as { redirect_to?: string; error?: string };
      if (!res.ok || !data.redirect_to) {
        throw new Error(data.error || "No se pudo completar la autorización OAuth.");
      }
      window.location.href = data.redirect_to;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error inesperado al autorizar.");
      setSubmitting(null);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#090d16] text-slate-100">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-[#111827] p-7 shadow-2xl space-y-5">
        <div className="text-center space-y-2">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/15 border border-emerald-500/30">
            <ShieldCheck className="h-6 w-6 text-emerald-400" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">Autorizar Conector MCP</h1>
          <p className="text-xs text-slate-400">
            <strong className="text-slate-200">{clientName}</strong> solicita acceso a tu cuenta de
            FinanzasPro ({userEmail}).
          </p>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-2 text-xs">
          <p className="font-semibold text-slate-300">Permisos solicitados:</p>
          <ul className="space-y-1.5 text-slate-400">
            {grantedScopes.map((sc) => (
              <li key={sc} className="flex items-start gap-2">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>{SCOPE_LABELS[sc] || sc}</span>
              </li>
            ))}
          </ul>
          <p className="pt-2 border-t border-slate-800 text-[11px] text-slate-500 break-all">
            Redirección tras aprobar: <code className="text-slate-300">{redirectHost}</code>
          </p>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => void handleDecision("deny")}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-50"
          >
            <XCircle className="h-4 w-4" />
            {submitting === "deny" ? "Cancelando..." : "Cancelar"}
          </button>
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => void handleDecision("approve")}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            <CheckCircle2 className="h-4 w-4" />
            {submitting === "approve" ? "Autorizando..." : "Autorizar acceso"}
          </button>
        </div>
      </div>
    </div>
  );
}
