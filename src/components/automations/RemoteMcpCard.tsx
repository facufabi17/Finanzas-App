"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy, Globe, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { formatShortDate } from "@/lib/utils/format";

interface OAuthClientItem {
  id: string;
  name: string;
  client_id: string;
  client_secret_prefix: string;
  scopes: string[];
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

const DEFAULT_MCP_URL = "https://finanzas-app-nine-mauve.vercel.app/api/mcp";

export function RemoteMcpCard() {
  const [clients, setClients] = useState<OAuthClientItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [clientName, setClientName] = useState("Gemini Web");
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [newCredentials, setNewCredentials] = useState<{
    client_id: string;
    client_secret: string;
    name: string;
  } | null>(null);

  const mcpUrl =
    typeof window !== "undefined" && !window.location.origin.includes("localhost")
      ? `${window.location.origin}/api/mcp`
      : DEFAULT_MCP_URL;

  const copyText = async (id: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const loadClients = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/internal/oauth-clients");
      if (res.status === 401 || res.status === 503) {
        setClients([]);
        return;
      }
      const data = (await res.json()) as { clients?: OAuthClientItem[]; error?: string };
      if (!res.ok) throw new Error(data.error || "Error cargando clientes OAuth");
      setClients(data.clients || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudieron cargar los clientes OAuth.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadClients();
  }, []);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError(null);
    try {
      const res = await fetch("/api/internal/oauth-clients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: clientName.trim() || "Gemini Web" }),
      });
      const data = (await res.json()) as {
        client?: OAuthClientItem;
        client_id?: string;
        client_secret?: string;
        error?: string;
      };
      if (!res.ok || !data.client || !data.client_id || !data.client_secret) {
        throw new Error(data.error || "Iniciá sesión con Supabase para generar credenciales OAuth.");
      }
      setNewCredentials({
        client_id: data.client_id,
        client_secret: data.client_secret,
        name: data.client.name,
      });
      setClients((prev) => [data.client!, ...prev]);
      setClientName("Gemini Web");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error generando credenciales OAuth.");
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/internal/oauth-clients?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error || "No se pudo revocar el cliente OAuth.");
      }
      setClients((prev) =>
        prev.map((c) => (c.id === id ? { ...c, is_active: false } : c))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al revocar el cliente OAuth.");
    }
  };

  return (
    <div className="fp-card p-5 space-y-4">
      <div>
        <h2 className="font-bold text-base flex items-center gap-2">
          <Globe className="h-5 w-5 text-sky-400" />
          Conector MCP Remoto (Gemini / Web)
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Conectá FinanzasPro como conector MCP personalizado en Gemini Web usando Streamable HTTP + OAuth 2.0 (con PKCE S256 y refresh token).
        </p>
      </div>

      {/* URL lista para copiar */}
      <div className="space-y-1.5 text-xs">
        <label className="text-slate-400 block font-medium">URL del servidor MCP remoto</label>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-xl bg-slate-950 border border-slate-800 px-3 py-2 text-sky-300 break-all">
            {mcpUrl}
          </code>
          <button
            type="button"
            onClick={() => void copyText("mcp-url", mcpUrl)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-3 py-2 text-slate-200 hover:bg-slate-700"
          >
            {copiedId === "mcp-url" ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" /> Copiada
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" /> Copiar
              </>
            )}
          </button>
        </div>
      </div>

      {/* Generador de client_id y client_secret */}
      <form onSubmit={handleGenerate} className="flex flex-col sm:flex-row gap-2 text-xs">
        <input
          value={clientName}
          onChange={(e) => setClientName(e.target.value)}
          placeholder="Nombre del conector (ej. Gemini Web)"
          className="fp-input flex-1"
        />
        <button
          type="submit"
          disabled={creating}
          className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          {creating ? "Generando..." : "Generar credenciales OAuth"}
        </button>
      </form>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Credenciales recién generadas (client_secret solo visible una vez) */}
      {newCredentials && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs space-y-3">
          <p className="font-semibold text-amber-300 flex items-center gap-1.5">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            Copiá estas credenciales para {newCredentials.name} ahora (el secreto no se volverá a mostrar):
          </p>

          <div className="space-y-1">
            <span className="text-[11px] text-slate-400">ID de cliente (client_id)</span>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded-lg bg-slate-950 px-3 py-2 text-emerald-300 break-all">
                {newCredentials.client_id}
              </code>
              <button
                type="button"
                onClick={() => void copyText("oauth-client-id", newCredentials.client_id)}
                className="rounded-lg bg-slate-800 p-2 hover:bg-slate-700"
                title="Copiar ID de cliente"
              >
                {copiedId === "oauth-client-id" ? (
                  <Check className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-[11px] text-slate-400">Secreto del cliente (client_secret)</span>
            <div className="flex items-center gap-2">
              <code className="flex-1 rounded-lg bg-slate-950 px-3 py-2 text-emerald-300 break-all">
                {newCredentials.client_secret}
              </code>
              <button
                type="button"
                onClick={() => void copyText("oauth-client-secret", newCredentials.client_secret)}
                className="rounded-lg bg-slate-800 p-2 hover:bg-slate-700"
                title="Copiar secreto del cliente"
              >
                {copiedId === "oauth-client-secret" ? (
                  <Check className="h-4 w-4 text-emerald-400" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Listado de clientes OAuth */}
      {!loading && clients.length > 0 && (
        <div className="divide-y divide-slate-800/70">
          {clients.map((c) => (
            <div
              key={c.id}
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-3 text-xs"
            >
              <div>
                <p className="font-semibold text-sm flex items-center gap-2">
                  {c.name}
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] ${
                      c.is_active
                        ? "bg-emerald-500/15 text-emerald-400"
                        : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    {c.is_active ? "Activo" : "Revocado"}
                  </span>
                </p>
                <p className="text-slate-400">
                  ID: <code>{c.client_id}</code> · Secreto: <code>{c.client_secret_prefix}••••</code>
                  {c.last_used_at ? ` · Último uso: ${formatShortDate(c.last_used_at)}` : ""}
                </p>
              </div>
              {c.is_active && (
                <button
                  type="button"
                  onClick={() => void handleRevoke(c.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-rose-400 hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Revocar
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
