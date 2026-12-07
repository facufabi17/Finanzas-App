"use client";

import React, { useState } from "react";
import { Check, Copy, Sparkles } from "lucide-react";

// Tarjeta dedicada con variables, script CLI/Python e instrucciones listas para conectar Google Antigravity a /api/v1
export function AntigravityGuideCard({
  baseUrl,
  sampleKey,
}: {
  baseUrl: string;
  sampleKey: string;
}) {
  const [scriptTab, setScriptTab] = useState<"node" | "python" | "prompt">("node");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const envSnippet = `FINANZAS_API_URL=${baseUrl}
FINANZAS_API_KEY=${sampleKey}`;

  const nodeSnippet = `# Ya incluido en el proyecto: scripts/finanzas-cli.mjs (sin dependencias extra)

# 1) Consultar cuentas, categorías y saldos actuales:
node scripts/finanzas-cli.mjs context

# 2) Simular antes de guardar (dry_run: true):
node scripts/finanzas-cli.mjs ingest "Hoy gasté 5600 en un café en Mercado Pago" --dry-run

# 3) Registrar definitivamente con external_ref idempotente:
node scripts/finanzas-cli.mjs ingest "Hoy gasté 5600 en un café en Mercado Pago" --ref "agy-2026-12-07-01"`;

  const pythonSnippet = `import os, requests

API_URL = os.environ["FINANZAS_API_URL"].rstrip("/")
API_KEY = os.environ["FINANZAS_API_KEY"]
HEADERS = {"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"}

def registrar_movimiento(texto: str, dry_run: bool = False, ref: str | None = None):
    # Opcional: consultar catálogo del usuario si hace falta confirmar nombres de cuenta
    # ctx = requests.get(f"{API_URL}/api/v1/context", headers=HEADERS, timeout=15).json()
    payload = {"text": texto, "auto_apply_rules": True, "dry_run": dry_run}
    if ref:
        payload["external_ref"] = ref
    r = requests.post(f"{API_URL}/api/v1/ai/ingest", headers=HEADERS, json=payload, timeout=15)
    r.raise_for_status()
    return r.json()

print(registrar_movimiento("Hoy gasté 5600 en un café en Mercado Pago", dry_run=False, ref="agy-cafe-01"))`;

  const promptSnippet = `Cuando te pida registrar un gasto, ingreso o transferencia en mis finanzas personales:
1. Si tenés dudas sobre el nombre exacto de una cuenta o categoría, ejecutá primero:
   node scripts/finanzas-cli.mjs context
2. Registrá el movimiento enviando el texto en español a /api/v1/ai/ingest mediante:
   node scripts/finanzas-cli.mjs ingest "<descripción natural>" --ref "agy-<timestamp>"
   (usá --dry-run si te pido simular primero antes de confirmar).
3. Respondeme con el campo "summary" devuelto por la API (movimiento registrado y nuevo saldo).`;

  const activeSnippet =
    scriptTab === "node" ? nodeSnippet : scriptTab === "python" ? pythonSnippet : promptSnippet;

  return (
    <div className="fp-card p-5 space-y-4 border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-transparent to-transparent">
      <div className="space-y-1">
        <h2 className="font-bold text-base flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-emerald-400" />
          Conexión directa desde Google Antigravity
        </h2>
        <p className="text-xs text-slate-400">
          Hablale a Antigravity por chat (ej. <em>“Registrá que hoy gasté 5600 en un café en Mercado Pago”</em>) para que consulte tu catálogo y cargue el movimiento automáticamente en tu cuenta.
        </p>
      </div>

      {/* Variables de entorno recomendadas */}
      <div className="space-y-1.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200">1. Variables de entorno recomendadas (en tu sistema o en <code>.env.local</code>)</span>
          <button
            type="button"
            onClick={() => void copy("env-vars", envSnippet)}
            className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] hover:bg-slate-700"
          >
            {copiedId === "env-vars" ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            Copiar
          </button>
        </div>
        <pre className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-[11px] text-emerald-300 overflow-x-auto">
          {envSnippet}
        </pre>
      </div>

      {/* Script listo para usar y guía de uso */}
      <div className="space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-200">2. Script CLI / Python y regla de uso para Antigravity</span>
          <div className="flex items-center gap-1">
            {(
              [
                ["node", "Node CLI (listo)"],
                ["python", "Python"],
                ["prompt", "Instrucción Antigravity"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setScriptTab(id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                  scriptTab === id ? "bg-emerald-500 text-slate-950" : "bg-slate-800 text-slate-300"
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => void copy("agy-code", activeSnippet)}
              className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:text-white"
              title="Copiar bloque"
            >
              {copiedId === "agy-code" ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
        <pre className="rounded-xl bg-slate-950 border border-slate-800 p-3.5 text-[11px] text-slate-200 overflow-x-auto">
          {activeSnippet}
        </pre>
      </div>

      <ol className="list-decimal list-inside text-xs text-slate-400 space-y-1">
        <li>Generá una API Key arriba con permisos <code>read:context</code>, <code>read:summary</code>, <code>write:transactions</code> y <code>ai:ingest</code>.</li>
        <li>Guardá <code>FINANZAS_API_URL</code> (URL de Vercel o <code>http://localhost:3000</code>) y <code>FINANZAS_API_KEY</code> en tus variables de entorno o <code>.env.local</code>.</li>
        <li>Pedile directamente a Google Antigravity que registre tu movimiento: el agente consultará <code>/api/v1/context</code> si hace falta y enviará el <code>POST /api/v1/ai/ingest</code> con <code>external_ref</code> para evitar duplicados.</li>
      </ol>
    </div>
  );
}