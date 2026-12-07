"use client";

import React, { useState } from "react";
import { Check, Copy, Sparkles } from "lucide-react";

// Tarjeta dedicada con configuración MCP Global, variables y scripts listos para conectar Google Antigravity a /api/v1
export function AntigravityGuideCard({
  baseUrl,
  sampleKey,
}: {
  baseUrl: string;
  sampleKey: string;
}) {
  const [scriptTab, setScriptTab] = useState<"mcp" | "node" | "python" | "prompt">("mcp");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const effectiveUrl =
    baseUrl.includes("localhost") ? "https://finanzas-app-nine-mauve.vercel.app" : baseUrl;

  const copy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        "finanzas-pro": {
          command: "node",
          args: ["C:/Users/facuf/.antigravity-tools/finanzas-mcp.mjs"],
          env: {
            FINANZAS_API_URL: effectiveUrl,
            FINANZAS_API_KEY: sampleKey,
          },
        },
      },
    },
    null,
    2
  );

  const envSnippet = `FINANZAS_API_URL=${effectiveUrl}
FINANZAS_API_KEY=${sampleKey}`;

  const nodeSnippet = `# CLI local incluido en el proyecto: scripts/finanzas-cli.mjs
node scripts/finanzas-cli.mjs context
node scripts/finanzas-cli.mjs ingest "Hoy gasté 5600 en un café en Mercado Pago" --dry-run
node scripts/finanzas-cli.mjs ingest "Hoy gasté 5600 en un café en Mercado Pago" --ref "agy-001"`;

  const pythonSnippet = `import os, requests

API_URL = os.environ["FINANZAS_API_URL"].rstrip("/")
API_KEY = os.environ["FINANZAS_API_KEY"]
HEADERS = {"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"}

def registrar_movimiento(texto: str, dry_run: bool = False, ref: str | None = None):
    payload = {"text": texto, "auto_apply_rules": True, "dry_run": dry_run}
    if ref:
        payload["external_ref"] = ref
    r = requests.post(f"{API_URL}/api/v1/ai/ingest", headers=HEADERS, json=payload, timeout=15)
    r.raise_for_status()
    return r.json()`;

  const promptSnippet = `Cuando te pida registrar un gasto, ingreso, transferencia o consultar mis saldos:
1. Usá la herramienta MCP "finanzas_context" si necesitás confirmar el nombre exacto de una cuenta, categoría o saldo actual.
2. Usá "finanzas_ingest" con { text, dry_run: false, auto_apply_rules: true } para registrar el movimiento en lenguaje natural.
3. Usá "finanzas_summary" para consultar el resumen del mes y devolveme el resumen + nuevo saldo.`;

  const activeSnippet =
    scriptTab === "mcp"
      ? mcpConfigSnippet
      : scriptTab === "node"
        ? nodeSnippet
        : scriptTab === "python"
          ? pythonSnippet
          : promptSnippet;

  return (
    <div className="fp-card p-5 space-y-4 border-emerald-500/25 bg-gradient-to-br from-emerald-500/10 via-transparent to-transparent">
      <div className="space-y-1">
        <h2 className="font-bold text-base flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-emerald-400" />
          Conexión global desde Google Antigravity (vía MCP)
        </h2>
        <p className="text-xs text-slate-400">
          Hablale a Google Antigravity desde <strong>cualquier chat o workspace</strong> (sin abrir este proyecto) usando el servidor MCP <code>finanzas-pro</code> con las herramientas <code>finanzas_context</code>, <code>finanzas_ingest</code> y <code>finanzas_summary</code>.
        </p>
      </div>

      {/* Variables de entorno */}
      <div className="space-y-1.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-slate-200">1. Variables de entorno del servidor MCP</span>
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

      {/* Bloque MCP JSON / Scripts */}
      <div className="space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-slate-200">2. Configuración MCP global y alternativas</span>
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                ["mcp", "MCP Global JSON"],
                ["node", "Node CLI"],
                ["python", "Python"],
                ["prompt", "Instrucción"],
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
        <li>Generá tu API Key arriba con permisos <code>read:context</code>, <code>read:summary</code>, <code>write:transactions</code> y <code>ai:ingest</code>.</li>
        <li>Pegá el bloque <strong>MCP Global JSON</strong> en <code>~/.gemini/config/mcp_config.json</code> (o desde Antigravity → <strong>… → MCP Servers → Manage MCP Servers → View raw config</strong>) reemplazando <code>FINANZAS_API_KEY</code>.</li>
        <li>Reiniciá o recargá los MCP Servers y ya podés hablarle desde cualquier conversación para registrar gastos, ingresos, transferencias o ver saldos.</li>
      </ol>
    </div>
  );
}
