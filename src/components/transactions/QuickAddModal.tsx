"use client";

import React, { useEffect, useState } from "react";
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Sparkles, X, Zap } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { cn, formatDateInput } from "@/lib/utils/format";
import type { TransactionStatus, TransactionType } from "@/types/finance";

// Modal rápido para cargar o editar movimientos en 2 clics (con categorías con ícono/color, subcategorías y plantillas)
export function QuickAddModal() {
  const {
    data,
    quickAddOpen,
    quickAddPrefill,
    closeQuickAdd,
    addTransaction,
    updateTransaction,
  } = useFinance();

  const activeAccounts = data.accounts.filter((a) => !a.is_archived);
  const editing = quickAddPrefill?.editTransaction || null;

  const [type, setType] = useState<TransactionType>("expense");
  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [toAccountId, setToAccountId] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [description, setDescription] = useState("");
  const [merchant, setMerchant] = useState("");
  const [notes, setNotes] = useState("");
  const [dateStr, setDateStr] = useState(formatDateInput());
  const [status, setStatus] = useState<TransactionStatus>("posted");
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [applyRules, setApplyRules] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!quickAddOpen) return;
    setFeedback(null);
    if (editing) {
      setType(editing.type);
      setAmount(String(editing.amount));
      setAccountId(editing.account_id);
      setToAccountId(editing.to_account_id || "");
      setCategoryId(editing.category_id || "");
      setSubcategoryId(editing.subcategory_id || "");
      setDescription(editing.description);
      setMerchant(editing.merchant || "");
      setNotes(editing.notes || "");
      setDateStr(formatDateInput(editing.transaction_date));
      setStatus(editing.status);
      setSelectedTags(editing.tag_ids || []);
    } else {
      const defAcc = quickAddPrefill?.account_id || activeAccounts[0]?.id || "";
      const secondAcc = activeAccounts.find((a) => a.id !== defAcc)?.id || "";
      setType(quickAddPrefill?.type || "expense");
      setAmount(quickAddPrefill?.amount ? String(quickAddPrefill.amount) : "");
      setAccountId(defAcc);
      setToAccountId(quickAddPrefill?.to_account_id || secondAcc);
      setCategoryId(quickAddPrefill?.category_id || "");
      setSubcategoryId(quickAddPrefill?.subcategory_id || "");
      setDescription(quickAddPrefill?.description || "");
      setMerchant(quickAddPrefill?.merchant || "");
      setNotes("");
      setDateStr(formatDateInput());
      setStatus("posted");
      setSelectedTags(quickAddPrefill?.tag_ids || []);
    }
  }, [quickAddOpen, quickAddPrefill, editing, activeAccounts.length]);

  if (!quickAddOpen) return null;

  const filteredCategories = data.categories
    .filter((c) => !c.is_hidden && (c.flow_type === "both" || c.flow_type === type))
    .sort((a, b) => a.sort_order - b.sort_order);
  const selectedCategory = filteredCategories.find((c) => c.id === categoryId) || null;
  const filteredSubs = data.subcategories
    .filter((s) => s.category_id === categoryId && !s.is_hidden)
    .sort((a, b) => a.name.localeCompare(b.name));
  const selectedAccount = activeAccounts.find((a) => a.id === accountId);

  const applyTemplate = (tplId: string) => {
    const tpl = data.templates.find((t) => t.id === tplId);
    if (!tpl) return;
    setType(tpl.type);
    if (tpl.amount) setAmount(String(tpl.amount));
    if (tpl.account_id) setAccountId(tpl.account_id);
    if (tpl.to_account_id) setToAccountId(tpl.to_account_id);
    if (tpl.category_id) setCategoryId(tpl.category_id);
    if (tpl.subcategory_id) setSubcategoryId(tpl.subcategory_id);
    if (tpl.description) setDescription(tpl.description);
    if (tpl.merchant) setMerchant(tpl.merchant);
    setSelectedTags(tpl.tag_ids || []);
  };

  const toggleTag = (tid: string) => {
    setSelectedTags((prev) =>
      prev.includes(tid) ? prev.filter((x) => x !== tid) : [...prev, tid]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(amount.replace(",", "."));
    if (!numeric || numeric <= 0 || !accountId) {
      setFeedback("Ingresa un monto válido y selecciona una cuenta.");
      return;
    }
    if (type === "transfer" && (!toAccountId || toAccountId === accountId)) {
      setFeedback("Selecciona una cuenta destino diferente a la de origen.");
      return;
    }

    setSaving(true);
    try {
      const isoDate = new Date(`${dateStr}T12:00:00`).toISOString();
      if (editing) {
        await updateTransaction(editing.id, {
          account_id: accountId,
          to_account_id: type === "transfer" ? toAccountId : null,
          category_id: type === "transfer" ? null : categoryId || null,
          subcategory_id: type === "transfer" ? null : subcategoryId || null,
          amount: numeric,
          currency: selectedAccount?.currency || data.profile.base_currency,
          type,
          description: description.trim() || merchant.trim() || "Movimiento",
          merchant: merchant.trim() || null,
          notes: notes.trim() || null,
          transaction_date: isoDate,
          status,
          tag_ids: selectedTags,
        });
      } else {
        await addTransaction({
          account_id: accountId,
          to_account_id: type === "transfer" ? toAccountId : null,
          category_id: type === "transfer" ? null : categoryId || null,
          subcategory_id: type === "transfer" ? null : subcategoryId || null,
          amount: numeric,
          currency: selectedAccount?.currency || data.profile.base_currency,
          exchange_rate_to_base: 1,
          type,
          description: description.trim() || merchant.trim() || "Movimiento rápido",
          merchant: merchant.trim() || null,
          notes: notes.trim() || null,
          transaction_date: isoDate,
          status,
          linked_transaction_id: null,
          source: "manual",
          external_ref: null,
          tag_ids: selectedTags,
          applyRules,
        });
      }
      closeQuickAdd();
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : "Error al guardar movimiento");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-4">
      <div className="w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="sticky top-0 z-10 flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
          <h2 className="font-bold text-base">
            {editing ? "Editar movimiento" : "Registrar movimiento"}
          </h2>
          <button onClick={closeQuickAdd} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800/50">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {!editing && data.templates.length > 0 && (
            <div>
              <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-1.5 flex items-center gap-1">
                <Zap className="h-3.5 w-3.5 text-amber-400" /> Plantillas rápidas
              </p>
              <div className="flex flex-wrap gap-1.5">
                {data.templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl.id)}
                    className="rounded-full border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/70 px-3 py-1 text-xs font-medium hover:border-emerald-500 transition"
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Tipo de movimiento */}
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-100 dark:bg-slate-900 p-1">
            {(
              [
                { id: "expense", label: "Gasto", icon: ArrowUpRight, active: "bg-rose-500 text-white" },
                { id: "income", label: "Ingreso", icon: ArrowDownLeft, active: "bg-emerald-500 text-slate-950" },
                { id: "transfer", label: "Transferencia", icon: ArrowLeftRight, active: "bg-sky-500 text-slate-950" },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setType(opt.id);
                    setCategoryId("");
                    setSubcategoryId("");
                  }}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition",
                    type === opt.id ? opt.active : "text-slate-500 dark:text-slate-400"
                  )}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Monto + Cuenta */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">
                Monto ({selectedAccount?.currency || data.profile.base_currency})
              </label>
              <input
                type="number"
                step="any"
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="fp-input w-full text-xl font-bold tracking-tight"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">
                {type === "transfer" ? "Cuenta origen" : "Cuenta"}
              </label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="fp-input w-full h-[46px]"
                required
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {type === "transfer" ? (
            <div>
              <label className="text-xs text-slate-400 block mb-1">Cuenta destino</label>
              <select
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                className="fp-input w-full"
                required
              >
                <option value="">Elegir destino...</option>
                {activeAccounts
                  .filter((a) => a.id !== accountId)
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.currency})
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Selector visual de categoría principal con ícono y color */}
              <div>
                <label className="text-xs text-slate-400 block mb-1.5">Categoría principal</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto pr-1">
                  {filteredCategories.map((c) => {
                    const active = categoryId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setCategoryId(active ? "" : c.id);
                          setSubcategoryId("");
                        }}
                        className={cn(
                          "flex items-center gap-2 rounded-xl border px-2.5 py-2 text-left text-xs transition",
                          active
                            ? "border-emerald-500 bg-emerald-500/15 font-semibold"
                            : "border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-900/50 hover:border-slate-600"
                        )}
                      >
                        <span
                          className="h-6 w-6 rounded-lg flex items-center justify-center text-white shrink-0"
                          style={{ backgroundColor: c.color }}
                        >
                          <CategoryIcon name={c.icon} className="h-3.5 w-3.5" />
                        </span>
                        <span className="truncate">{c.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Subcategoría (con ícono y color de la categoría seleccionada) */}
              {selectedCategory && filteredSubs.length > 0 && (
                <div>
                  <label className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                    <span
                      className="h-4 w-4 rounded flex items-center justify-center text-white"
                      style={{ backgroundColor: selectedCategory.color }}
                    >
                      <CategoryIcon name={selectedCategory.icon} className="h-2.5 w-2.5" />
                    </span>
                    Subcategoría de {selectedCategory.name} (opcional)
                  </label>
                  <select
                    value={subcategoryId}
                    onChange={(e) => setSubcategoryId(e.target.value)}
                    className="fp-input w-full"
                  >
                    <option value="">General ({selectedCategory.name})</option>
                    {filteredSubs.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Descripción</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Ej. Café, maqueta, supermercado..."
                className="fp-input w-full"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Comercio / Persona</label>
              <input
                type="text"
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                placeholder="Ej. Coto, YPF, Edu"
                className="fp-input w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Fecha</label>
              <input type="date" value={dateStr} onChange={(e) => setDateStr(e.target.value)} className="fp-input w-full" />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">Estado</label>
              <select value={status} onChange={(e) => setStatus(e.target.value as TransactionStatus)} className="fp-input w-full">
                <option value="posted">Confirmado</option>
                <option value="reconciled">Conciliado</option>
                <option value="planned">Planificado (no impacta saldo)</option>
              </select>
            </div>
          </div>

          {data.tags.length > 0 && (
            <div>
              <label className="text-xs text-slate-400 block mb-1.5">Etiquetas</label>
              <div className="flex flex-wrap gap-1.5">
                {data.tags.map((t) => {
                  const active = selectedTags.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleTag(t.id)}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs font-medium border transition",
                        active
                          ? "bg-emerald-500/20 border-emerald-500 text-emerald-400"
                          : "border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400"
                      )}
                    >
                      #{t.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <label className="text-xs text-slate-400 block mb-1">Notas (opcional)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Detalle adicional, cuotas, reembolso..."
              className="fp-input w-full"
            />
          </div>

          {!editing && (
            <label className="flex items-center gap-2 text-xs text-slate-400 cursor-pointer">
              <input
                type="checkbox"
                checked={applyRules}
                onChange={(e) => setApplyRules(e.target.checked)}
                className="rounded border-slate-700 accent-emerald-500"
              />
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              Aplicar reglas automáticas al guardar
            </label>
          )}

          {feedback && (
            <p className="rounded-xl bg-rose-500/15 border border-rose-500/30 px-3 py-2 text-xs text-rose-400">
              {feedback}
            </p>
          )}

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={closeQuickAdd}
              className="flex-1 rounded-xl border border-slate-300 dark:border-slate-700 py-2.5 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="flex-1 rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {saving ? "Guardando..." : editing ? "Guardar cambios" : "Guardar movimiento"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}