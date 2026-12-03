"use client";

import React, { useState } from "react";
import { Bot, Power, Sparkles, Trash2 } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { ApiAndAiPanel } from "@/components/automations/ApiAndAiPanel";
import type { AutomationTrigger, TransactionType } from "@/types/finance";

export default function AutomationsPage() {
  const { data, saveAutomationRule, deleteAutomationRule } = useFinance();
  const [tab, setTab] = useState<"ai" | "rules">("ai");

  // Formulario visual de nueva regla automática
  const [name, setName] = useState("");
  const [priority, setPriority] = useState("10");
  const [trigger, setTrigger] = useState<AutomationTrigger>("on_create");
  const [textContains, setTextContains] = useState("");
  const [textRegex, setTextRegex] = useState("");
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [condType, setCondType] = useState<"" | TransactionType>("");
  const [setCategoryId, setSetCategoryId] = useState("");
  const [setSubcategoryId, setSetSubcategoryId] = useState("");
  const [setType, setSetType] = useState<"" | TransactionType>("");
  const [tagIds, setTagIds] = useState<string[]>([]);

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    await saveAutomationRule({
      name: name.trim(),
      priority: Number(priority) || 10,
      is_active: true,
      trigger_event: trigger,
      conditions_json: {
        ...(textContains.trim() ? { text_contains: textContains.trim() } : {}),
        ...(textRegex.trim() ? { text_regex: textRegex.trim() } : {}),
        ...(minAmount ? { min_amount: Number(minAmount) } : {}),
        ...(maxAmount ? { max_amount: Number(maxAmount) } : {}),
        ...(condType ? { type: condType } : {}),
      },
      actions_json: {
        ...(setCategoryId ? { set_category_id: setCategoryId } : {}),
        ...(setSubcategoryId ? { set_subcategory_id: setSubcategoryId } : {}),
        ...(setType ? { set_type: setType } : {}),
        ...(tagIds.length ? { add_tag_ids: tagIds } : {}),
      },
    });
    setName("");
    setTextContains("");
    setTextRegex("");
    setMinAmount("");
    setMaxAmount("");
    setTagIds([]);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Automatizaciones, API & Conexión IA</h1>
        <p className="text-xs text-slate-400">
          Minimizá la carga manual con reglas automáticas y conectá asistentes IA, bots o n8n/Make mediante API segura.
        </p>
      </div>

      <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900 p-1 text-xs">
        <button
          onClick={() => setTab("ai")}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold ${tab === "ai" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
        >
          <Bot className="h-4 w-4" /> API & Conexión IA
        </button>
        <button
          onClick={() => setTab("rules")}
          className={`flex items-center gap-1.5 px-4 py-2 rounded-lg font-semibold ${tab === "rules" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
        >
          <Sparkles className="h-4 w-4" /> Reglas Automáticas ({data.automationRules.length})
        </button>
      </div>

      {tab === "ai" ? (
        <ApiAndAiPanel />
      ) : (
        <div className="space-y-5">
          <form onSubmit={handleSaveRule} className="fp-card p-5 space-y-4 text-xs">
            <h2 className="font-bold text-sm">Constructor visual de regla automática</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">Nombre de la regla *</label>
                <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Categorizar PedidosYa" className="fp-input w-full" />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Evento disparador</label>
                <select value={trigger} onChange={(e) => setTrigger(e.target.value as AutomationTrigger)} className="fp-input w-full">
                  <option value="on_create">Al crear (todos los orígenes)</option>
                  <option value="on_import">Al importar CSV / Excel</option>
                  <option value="on_ai_ingest">Al ingerir por IA / API</option>
                </select>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Prioridad (menor = primero)</label>
                <input type="number" value={priority} onChange={(e) => setPriority(e.target.value)} className="fp-input w-full" />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-2">
              <p className="font-semibold text-emerald-400">SI se cumplen estas condiciones:</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                <input value={textContains} onChange={(e) => setTextContains(e.target.value)} placeholder="Contiene (separado por coma)" className="fp-input" />
                <input value={textRegex} onChange={(e) => setTextRegex(e.target.value)} placeholder="Regex opcional (ej. ypf|shell)" className="fp-input" />
                <input type="number" value={minAmount} onChange={(e) => setMinAmount(e.target.value)} placeholder="Monto mínimo" className="fp-input" />
                <input type="number" value={maxAmount} onChange={(e) => setMaxAmount(e.target.value)} placeholder="Monto máximo" className="fp-input" />
                <select value={condType} onChange={(e) => setCondType(e.target.value as "" | TransactionType)} className="fp-input">
                  <option value="">Cualquier tipo</option>
                  <option value="expense">Solo gastos</option>
                  <option value="income">Solo ingresos</option>
                  <option value="transfer">Solo transferencias</option>
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-800 space-y-2">
              <p className="font-semibold text-sky-400">ENTONCES aplicar acciones:</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <select value={setCategoryId} onChange={(e) => { setSetCategoryId(e.target.value); setSetSubcategoryId(""); }} className="fp-input">
                  <option value="">Asignar categoría...</option>
                  {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <select value={setSubcategoryId} onChange={(e) => setSetSubcategoryId(e.target.value)} className="fp-input">
                  <option value="">Asignar subcategoría...</option>
                  {data.subcategories.filter((s) => !setCategoryId || s.category_id === setCategoryId).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <select value={setType} onChange={(e) => setSetType(e.target.value as "" | TransactionType)} className="fp-input">
                  <option value="">Mantener tipo original</option>
                  <option value="expense">Forzar Gasto</option>
                  <option value="income">Forzar Ingreso</option>
                  <option value="transfer">Forzar Transferencia</option>
                </select>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {data.tags.map((t) => {
                  const active = tagIds.includes(t.id);
                  return (
                    <button
                      type="button"
                      key={t.id}
                      onClick={() => setTagIds((prev) => active ? prev.filter((x) => x !== t.id) : [...prev, t.id])}
                      className={`rounded-full px-2.5 py-1 border ${active ? "bg-emerald-500/20 border-emerald-500 text-emerald-300" : "border-slate-700 text-slate-400"}`}
                    >
                      + #{t.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end">
              <button type="submit" className="rounded-xl bg-emerald-500 px-5 py-2.5 font-bold text-slate-950 hover:bg-emerald-400">
                Guardar regla automática
              </button>
            </div>
          </form>

          <div className="space-y-2.5">
            {data.automationRules.map((r) => {
              const targetCat = data.categories.find((c) => c.id === r.actions_json.set_category_id);
              return (
                <div key={r.id} className="fp-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className={!r.is_active ? "opacity-50" : ""}>
                    <p className="font-bold text-sm">
                      #{r.priority} · {r.name}
                    </p>
                    <p className="text-slate-400 mt-0.5">
                      Evento: <strong>{r.trigger_event}</strong>
                      {r.conditions_json.text_contains ? ` · Contiene: "${r.conditions_json.text_contains}"` : ""}
                      {r.conditions_json.text_regex ? ` · Regex: /${r.conditions_json.text_regex}/` : ""}
                      {targetCat ? ` → Categoría: ${targetCat.name}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() =>
                        void saveAutomationRule({
                          id: r.id,
                          name: r.name,
                          priority: r.priority,
                          is_active: !r.is_active,
                          trigger_event: r.trigger_event,
                          conditions_json: r.conditions_json,
                          actions_json: r.actions_json,
                        })
                      }
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 border ${
                        r.is_active ? "border-emerald-500/40 text-emerald-400" : "border-slate-700 text-slate-400"
                      }`}
                    >
                      <Power className="h-3.5 w-3.5" /> {r.is_active ? "Activa" : "Pausada"}
                    </button>
                    <button onClick={() => void deleteAutomationRule(r.id)} className="text-slate-500 hover:text-rose-400 p-1.5">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}