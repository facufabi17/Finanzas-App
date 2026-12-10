"use client";

import React, { useState } from "react";
import { Bot, Check, Code2, Copy, KeyRound, Play, ShieldAlert, Terminal, Trash2 } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { formatShortDate } from "@/lib/utils/format";
import { AntigravityGuideCard } from "@/components/automations/AntigravityGuideCard";
import { RemoteMcpCard } from "@/components/automations/RemoteMcpCard";
import type { ApiKeyScope } from "@/types/finance";

const ALL_SCOPES: Array<{ id: ApiKeyScope; label: string }> = [
  { id: "read:context", label: "read:context (Catálogo)" },
  { id: "read:summary", label: "read:summary (Resumen)" },
  { id: "read:transactions", label: "read:transactions" },
  { id: "write:transactions", label: "write:transactions" },
  { id: "ai:ingest", label: "ai:ingest (Lenguaje natural)" },
];

const AI_EXAMPLES = [
  "Hoy gasté 5600 en un café en Mercado Pago",
  "Ayer gasté 19900 en Uni*locas mayorista con Galicia por un regalo de ropa para Edu",
  "Me transfirieron 5000 en Mercado Pago para comida del perro y se los pagué a Rodolfo",
  "Hoy pagué 64500 de supermercado Coto con Visa Galicia",
  "Pasé 80 mil de Banco Galicia a Mercado Pago",
];

export function ApiAndAiPanel() {
  const { data, createApiKey, revokeApiKey, testAiIngest } = useFinance();

  // API Keys
  const [keyName, setKeyName] = useState("");
  const [selectedScopes, setSelectedScopes] = useState<ApiKeyScope[]>([
    "read:context",
    "read:summary",
    "read:transactions",
    "write:transactions",
    "ai:ingest",
  ]);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Probador en vivo de /api/v1/ai/ingest
  const [promptText, setPromptText] = useState(AI_EXAMPLES[0]);
  const [defaultAccount, setDefaultAccount] = useState("");
  const [autoRules, setAutoRules] = useState(true);
  const [dryRun, setDryRun] = useState(true);
  const [testing, setTesting] = useState(false);
  const [aiResult, setAiResult] = useState<Record<string, unknown> | null>(null);

  // Ejemplos de código
  const [snippetTab, setSnippetTab] = useState<"curl" | "python" | "n8n">("curl");

  const baseUrl =
    typeof window !== "undefined" ? window.location.origin : "https://tu-app.vercel.app";
  const sampleKey = newlyCreatedKey || "fp_live_TU_API_KEY";

  const copyText = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const toggleScope = (scope: ApiKeyScope) => {
    setSelectedScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim()) return;
    const { rawKey } = await createApiKey(keyName.trim(), selectedScopes);
    setNewlyCreatedKey(rawKey);
    setKeyName("");
  };

  const handleRunAiTest = async (saveMode: boolean) => {
    if (!promptText.trim()) return;
    setTesting(true);
    try {
      const res = await testAiIngest({
        text: promptText.trim(),
        default_account: defaultAccount || undefined,
        auto_apply_rules: autoRules,
        dry_run: !saveMode,
      });
      setAiResult(res);
    } finally {
      setTesting(false);
    }
  };

  const snippets = {
    curl: `# 1. Consultar catálogo (cuentas, categorías y saldos)
curl -H "Authorization: Bearer ${sampleKey}" \\
  "${baseUrl}/api/v1/context"

# 2. Ingesta por lenguaje natural (IA / Bot)
curl -X POST "${baseUrl}/api/v1/ai/ingest" \\
  -H "Authorization: Bearer ${sampleKey}" \\
  -H "Content-Type: application/json" \\
  -d '{
    "text": "Ayer gasté 19900 en Uni*locas mayorista con Galicia por un regalo de ropa para Edu",
    "auto_apply_rules": true,
    "dry_run": false
  }'`,
    python: `import requests

API_KEY = "${sampleKey}"
BASE = "${baseUrl}/api/v1"
HEADERS = {"Authorization": f"Bearer {API_KEY}", "Content-Type": "application/json"}

# Obtener contexto del usuario antes de registrar
ctx = requests.get(f"{BASE}/context", headers=HEADERS).json()

# Enviar instrucción en lenguaje natural
resp = requests.post(
    f"{BASE}/ai/ingest",
    headers=HEADERS,
    json={
        "text": "Hoy pagué 24500 en Farmacity con Mercado Pago",
        "auto_apply_rules": True,
        "dry_run": False,
    },
).json()
print(resp)`,
    n8n: `// Configuración para nodo HTTP Request en n8n / Make:
// Method: POST
// URL: ${baseUrl}/api/v1/ai/ingest
// Headers:
//   x-api-key: ${sampleKey}
//   Content-Type: application/json
// Body (JSON):
{
  "text": "{{ $json.message_text }}",
  "default_account": "Mercado Pago",
  "auto_apply_rules": true,
  "dry_run": false,
  "external_ref": "tg-{{ $json.update_id }}"
}`,
  };

  return (
    <div className="space-y-6">
      {/* Probador en vivo de /api/v1/ai/ingest */}
      <div className="fp-card p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-base flex items-center gap-2">
              <Bot className="h-5 w-5 text-emerald-400" />
              Probador en vivo: POST /api/v1/ai/ingest
            </h2>
            <p className="text-xs text-slate-400">
              Escribí como le hablarías a un asistente (Telegram, WhatsApp, GPT o n8n) y verificá la interpretación + reglas.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {AI_EXAMPLES.map((ex, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => setPromptText(ex)}
              className="rounded-full border border-slate-700 bg-slate-900/70 px-3 py-1 text-[11px] text-slate-300 hover:border-emerald-500 transition text-left"
            >
              Ejemplo {idx + 1}
            </button>
          ))}
        </div>

        <textarea
          rows={3}
          value={promptText}
          onChange={(e) => setPromptText(e.target.value)}
          placeholder="Ej. Ayer gasté 19900 en Uni*locas mayorista con Galicia..."
          className="fp-input w-full text-sm"
        />

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={defaultAccount}
              onChange={(e) => setDefaultAccount(e.target.value)}
              className="fp-input py-1.5"
            >
              <option value="">Cuenta por defecto (automática)</option>
              {data.accounts.filter((a) => !a.is_archived).map((a) => (
                <option key={a.id} value={a.name}>{a.name}</option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={autoRules} onChange={(e) => setAutoRules(e.target.checked)} className="accent-emerald-500" />
              auto_apply_rules
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} className="accent-emerald-500" />
              dry_run (solo simular)
            </label>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => void handleRunAiTest(false)}
              disabled={testing}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3.5 py-2 font-semibold text-emerald-300 hover:bg-emerald-500/25"
            >
              <Play className="h-3.5 w-3.5" /> Simular (dry_run)
            </button>
            <button
              onClick={() => void handleRunAiTest(true)}
              disabled={testing}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400"
            >
              Interpretar y Guardar
            </button>
          </div>
        </div>

        {aiResult && (
          <pre className="rounded-xl bg-slate-950 border border-slate-800 p-4 text-[11px] text-emerald-300 overflow-x-auto max-h-72">
            {JSON.stringify(aiResult, null, 2)}
          </pre>
        )}
      </div>

      {/* Gestión de API Keys */}
      <div className="fp-card p-5 space-y-4">
        <h2 className="font-bold text-base flex items-center gap-2">
          <KeyRound className="h-5 w-5 text-amber-400" />
          Claves de API (SHA-256 + Scopes)
        </h2>

        <form onSubmit={handleCreateKey} className="space-y-3 text-xs">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              required
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="Nombre (ej. Bot Telegram, Agente Claude/Gemini, n8n)"
              className="fp-input flex-1"
            />
            <button type="submit" className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400">
              Generar API Key
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {ALL_SCOPES.map((s) => (
              <label
                key={s.id}
                className={`cursor-pointer rounded-full border px-2.5 py-1 transition ${
                  selectedScopes.includes(s.id)
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                    : "border-slate-700 text-slate-400"
                }`}
              >
                <input
                  type="checkbox"
                  checked={selectedScopes.includes(s.id)}
                  onChange={() => toggleScope(s.id)}
                  className="hidden"
                />
                {s.label}
              </label>
            ))}
          </div>
        </form>

        {newlyCreatedKey && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs space-y-2">
            <p className="font-semibold text-amber-300 flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4" /> Copiá tu nueva API Key ahora (por seguridad no se volverá a mostrar completa):
            </p>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded-lg bg-slate-950 px-3 py-2 text-emerald-300 break-all">{newlyCreatedKey}</code>
              <button
                onClick={() => void copyText("new-key", newlyCreatedKey)}
                className="rounded-lg bg-slate-800 p-2 hover:bg-slate-700"
              >
                {copiedId === "new-key" ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
              </button>
            </div>
          </div>
        )}

        <div className="divide-y divide-slate-800/70">
          {data.apiKeys.map((k) => (
            <div key={k.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3 text-xs">
              <div>
                <p className="font-semibold text-sm flex items-center gap-2">
                  {k.name}
                  <span className={`rounded-full px-2 py-0.5 text-[10px] ${k.is_active ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"}`}>
                    {k.is_active ? "Activa" : "Revocada"}
                  </span>
                </p>
                <p className="text-slate-400">
                  Prefijo: <code>{k.key_prefix}••••</code> · Scopes: {k.scopes.join(", ")}
                  {k.last_used_at ? ` · Último uso: ${formatShortDate(k.last_used_at)}` : ""}
                </p>
              </div>
              {k.is_active && (
                <button
                  onClick={() => void revokeApiKey(k.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-rose-400 hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Revocar
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <RemoteMcpCard />

      <AntigravityGuideCard baseUrl={baseUrl} sampleKey={sampleKey} />

      {/* Ejemplos listos para copiar */}
      <div className="fp-card p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <Code2 className="h-4 w-4 text-sky-400" /> Ejemplos de integración
          </h3>
          <div className="flex items-center gap-1.5">
            {(["curl", "python", "n8n"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setSnippetTab(t)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${snippetTab === t ? "bg-emerald-500 text-slate-950" : "bg-slate-800 text-slate-300"}`}
              >
                {t === "n8n" ? "n8n / Make" : t}
              </button>
            ))}
            <button
              onClick={() => void copyText("snippet", snippets[snippetTab])}
              className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:text-white"
              title="Copiar ejemplo"
            >
              {copiedId === "snippet" ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        </div>
        <pre className="rounded-xl bg-slate-950 border border-slate-800 p-4 text-[11px] text-slate-200 overflow-x-auto">
          {snippets[snippetTab]}
        </pre>
      </div>

      {/* Logs de auditoría de ingesta IA */}
      <div className="fp-card p-5 space-y-3">
        <h3 className="font-bold text-sm flex items-center gap-2">
          <Terminal className="h-4 w-4 text-purple-400" /> Historial de ingestas IA ({data.aiLogs.length})
        </h3>
        <div className="space-y-2">
          {data.aiLogs.slice(0, 10).map((log) => (
            <div key={log.id} className="rounded-xl bg-slate-900/60 border border-slate-800 p-3 text-xs space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-slate-400">{log.endpoint}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    log.status === "success"
                      ? "bg-emerald-500/15 text-emerald-400"
                      : log.status === "dry_run"
                        ? "bg-sky-500/15 text-sky-400"
                        : "bg-rose-500/15 text-rose-400"
                  }`}
                >
                  {log.status}
                </span>
              </div>
              {log.raw_text && <p className="text-slate-200">“{log.raw_text}”</p>}
              <p className="text-[11px] text-slate-500">{formatShortDate(log.created_at)}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
