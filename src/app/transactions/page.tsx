"use client";

import React, { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Bot,
  Download,
  Edit3,
  Filter,
  Link2,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { detectTransferPairs } from "@/lib/automation/transfer-detector";
import {
  computeAccountBreakdown,
  convertToBase,
  formatCurrency,
  formatDateInput,
  formatShortDate,
  normalizeText,
  round2,
} from "@/lib/utils/format";
import type { Transaction, TransactionType } from "@/types/finance";

function TransactionsContent() {
  const searchParams = useSearchParams();
  const {
    data,
    openQuickAdd,
    deleteTransaction,
    linkAsTransferPair,
    saveAutomationRule,
  } = useFinance();

  const [search, setSearch] = useState("");
  const [accountFilter, setAccountFilter] = useState(searchParams.get("account") || "all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [subcategoryFilter, setSubcategoryFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState<"all" | TransactionType>("all");
  const [tagFilter, setTagFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [groupBy, setGroupBy] = useState<"day" | "week">("day");
  const [ruleToast, setRuleToast] = useState<string | null>(null);

  const hide = data.profile.hide_amounts;
  const baseCur = data.profile.base_currency;

  const selectedAccount = useMemo(
    () => (accountFilter !== "all" ? data.accounts.find((a) => a.id === accountFilter) || null : null),
    [accountFilter, data.accounts]
  );

  const selectedAccountBreakdown = useMemo(
    () => (selectedAccount ? computeAccountBreakdown(selectedAccount, data.transactions) : null),
    [data.transactions, selectedAccount]
  );

  const sortedCategories = useMemo(
    () => [...data.categories].filter((c) => !c.is_hidden).sort((a, b) => a.sort_order - b.sort_order),
    [data.categories]
  );

  const availableSubsForFilter = useMemo(
    () =>
      categoryFilter === "all"
        ? []
        : data.subcategories
            .filter((s) => s.category_id === categoryFilter && !s.is_hidden)
            .sort((a, b) => a.name.localeCompare(b.name)),
    [categoryFilter, data.subcategories]
  );

  const transferSuggestions = useMemo(
    () => detectTransferPairs(data.transactions, 3),
    [data.transactions]
  );

  const filtered = useMemo(() => {
    const q = normalizeText(search);
    return data.transactions.filter((tx) => {
      if (accountFilter !== "all" && tx.account_id !== accountFilter && tx.to_account_id !== accountFilter) {
        return false;
      }
      if (categoryFilter !== "all" && tx.category_id !== categoryFilter) return false;
      if (subcategoryFilter !== "all" && tx.subcategory_id !== subcategoryFilter) return false;
      if (typeFilter !== "all" && tx.type !== typeFilter) return false;
      if (tagFilter !== "all" && !(tx.tag_ids || []).includes(tagFilter)) return false;

      const localDay = formatDateInput(tx.transaction_date);
      if (fromDate && localDay < fromDate) return false;
      if (toDate && localDay > toDate) return false;

      if (q) {
        const catName = data.categories.find((c) => c.id === tx.category_id)?.name || "";
        const subName = data.subcategories.find((s) => s.id === tx.subcategory_id)?.name || "";
        const hay = normalizeText(`${tx.description} ${tx.merchant || ""} ${tx.notes || ""} ${catName} ${subName}`);
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    accountFilter,
    categoryFilter,
    subcategoryFilter,
    data.categories,
    data.subcategories,
    data.transactions,
    fromDate,
    search,
    tagFilter,
    toDate,
    typeFilter,
  ]);

  // Agrupación visual en fecha local con subtotal exacto (incluyendo transferencias cuando se filtra por 1 cuenta)
  const grouped = useMemo(() => {
    const map = new Map<string, { label: string; items: Transaction[]; net: number }>();

    for (const tx of filtered) {
      const localDay = formatDateInput(tx.transaction_date);
      let key = localDay;
      let label = formatShortDate(tx.transaction_date);

      if (groupBy === "week") {
        const [y, m, d] = localDay.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        const day = dt.getDay();
        const diff = dt.getDate() - day + (day === 0 ? -6 : 1);
        const monday = new Date(dt);
        monday.setDate(diff);
        key = formatDateInput(monday.toISOString());
        label = `Semana del ${formatShortDate(monday.toISOString())}`;
      }

      const entry = map.get(key) || { label, items: [], net: 0 };
      entry.items.push(tx);

      if (tx.status !== "planned") {
        if (selectedAccount) {
          // Subtotal en la moneda de la cuenta filtrada incluyendo transferencias entrantes (+) y salientes (-)
          if (tx.type === "income" && tx.account_id === selectedAccount.id) entry.net += tx.amount;
          else if (tx.type === "expense" && tx.account_id === selectedAccount.id) entry.net -= tx.amount;
          else if (tx.type === "transfer") {
            if (tx.account_id === selectedAccount.id) entry.net -= tx.amount;
            if (tx.to_account_id === selectedAccount.id) entry.net += tx.amount;
          }
        } else if (tx.type !== "transfer") {
          const amt = convertToBase(tx.amount, tx.currency, baseCur, data.exchangeRates, tx.exchange_rate_to_base);
          entry.net += tx.type === "income" ? amt : -amt;
        }
      }
      entry.net = round2(entry.net);
      map.set(key, entry);
    }

    return Array.from(map.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([, val]) => val);
  }, [baseCur, data.exchangeRates, filtered, groupBy, selectedAccount]);

  const handleQuickRule = async (tx: Transaction) => {
    const keyword = (tx.merchant || tx.description).split(/\s+/).slice(0, 2).join(" ");
    await saveAutomationRule({
      name: `Regla automática: ${keyword}`,
      priority: 10,
      is_active: true,
      trigger_event: "on_create",
      conditions_json: { text_contains: keyword, type: tx.type },
      actions_json: {
        set_category_id: tx.category_id || undefined,
        set_subcategory_id: tx.subcategory_id || undefined,
        add_tag_ids: tx.tag_ids,
      },
    });
    setRuleToast(`Regla creada para "${keyword}". Los próximos movimientos se categorizarán solos.`);
    setTimeout(() => setRuleToast(null), 4000);
  };

  const exportCsv = () => {
    const header = ["Fecha", "Tipo", "Cuenta", "Cuenta destino", "Categoría", "Subcategoría", "Comercio", "Descripción", "Monto", "Moneda", "Origen"];
    const rows = filtered.map((t) => {
      const acc = data.accounts.find((a) => a.id === t.account_id)?.name || "";
      const toAcc = t.to_account_id ? data.accounts.find((a) => a.id === t.to_account_id)?.name || "" : "";
      const cat = data.categories.find((c) => c.id === t.category_id)?.name || "";
      const sub = data.subcategories.find((s) => s.id === t.subcategory_id)?.name || "";
      return [
        formatDateInput(t.transaction_date),
        t.type,
        `"${acc}"`,
        `"${toAcc}"`,
        `"${cat}"`,
        `"${sub}"`,
        `"${(t.merchant || "").replace(/"/g, '""')}"`,
        `"${(t.description || "").replace(/"/g, '""')}"`,
        t.amount,
        t.currency,
        t.source,
      ].join(",");
    });
    const blob = new Blob([[header.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `finanzaspro-movimientos-${formatDateInput()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const subtotalCurrency = selectedAccount ? selectedAccount.currency : baseCur;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Registros</h1>
          <p className="text-xs text-slate-400">{filtered.length} movimientos encontrados</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Download className="h-4 w-4" /> Exportar CSV
          </button>
          <button
            onClick={() => openQuickAdd(selectedAccount ? { account_id: selectedAccount.id } : undefined)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" /> Nuevo
          </button>
        </div>
      </div>

      {/* Resumen verificable cuando se filtra por una cuenta específica */}
      {selectedAccount && selectedAccountBreakdown && (
        <div className="fp-card p-4 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
          <div>
            <p className="text-slate-400">Saldo inicial</p>
            <p className="font-bold text-sm mt-0.5">{formatCurrency(selectedAccountBreakdown.initial, selectedAccount.currency, hide)}</p>
          </div>
          <div>
            <p className="text-slate-400">Ingresos</p>
            <p className="font-bold text-sm text-emerald-400 mt-0.5">+{formatCurrency(selectedAccountBreakdown.income, selectedAccount.currency, hide)}</p>
          </div>
          <div>
            <p className="text-slate-400">Gastos</p>
            <p className="font-bold text-sm text-rose-400 mt-0.5">-{formatCurrency(selectedAccountBreakdown.expense, selectedAccount.currency, hide)}</p>
          </div>
          <div>
            <p className="text-slate-400">Transferencias (neto)</p>
            <p className={`font-bold text-sm mt-0.5 ${selectedAccountBreakdown.netTransfers >= 0 ? "text-sky-400" : "text-amber-400"}`}>
              {selectedAccountBreakdown.netTransfers >= 0 ? "+" : ""}
              {formatCurrency(selectedAccountBreakdown.netTransfers, selectedAccount.currency, hide)}
            </p>
          </div>
          <div>
            <p className="text-slate-400">Saldo actual ({selectedAccount.name})</p>
            <p className={`font-extrabold text-sm mt-0.5 ${selectedAccountBreakdown.computedBalance < 0 ? "text-rose-400" : "text-emerald-400"}`}>
              {formatCurrency(selectedAccountBreakdown.computedBalance, selectedAccount.currency, hide)}
            </p>
          </div>
        </div>
      )}

      {ruleToast && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-300 flex items-center gap-2">
          <Sparkles className="h-4 w-4 shrink-0" />
          {ruleToast}
        </div>
      )}

      {transferSuggestions.length > 0 && (
        <div className="rounded-2xl border border-sky-500/30 bg-sky-500/10 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-sky-400">
            <Link2 className="h-4 w-4" />
            Posibles transferencias propias / DEBIN detectadas ({transferSuggestions.length})
          </div>
          <div className="space-y-2">
            {transferSuggestions.map((s) => {
              const outAcc = data.accounts.find((a) => a.id === s.outgoing.account_id)?.name || "Cuenta A";
              const inAcc = data.accounts.find((a) => a.id === s.incoming.account_id)?.name || "Cuenta B";
              return (
                <div
                  key={`${s.outgoing.id}-${s.incoming.id}`}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl bg-slate-950/50 border border-sky-500/20 px-3.5 py-2.5 text-xs"
                >
                  <div>
                    <p className="font-semibold text-slate-100">
                      {outAcc} → {inAcc} · {formatCurrency(s.outgoing.amount, s.outgoing.currency, hide)}
                    </p>
                    <p className="text-slate-400">
                      {s.reason} · Confianza {Math.round(s.confidence * 100)}%
                    </p>
                  </div>
                  <button
                    onClick={() => void linkAsTransferPair(s.outgoing.id, s.incoming.id)}
                    className="rounded-lg bg-sky-500 px-3 py-1.5 font-semibold text-slate-950 hover:bg-sky-400 shrink-0"
                  >
                    Vincular como transferencia
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Filtros avanzados (sin Necesito/Quiero/Debo) */}
      <div className="fp-card p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por descripción, comercio, categoría o subcategoría..."
              className="fp-input w-full pl-9"
            />
          </div>
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900 p-1 text-xs shrink-0">
            <button
              onClick={() => setGroupBy("day")}
              className={`px-3 py-1.5 rounded-lg font-medium ${groupBy === "day" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
            >
              Por día
            </button>
            <button
              onClick={() => setGroupBy("week")}
              className={`px-3 py-1.5 rounded-lg font-medium ${groupBy === "week" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
            >
              Por semana
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
          <select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value)} className="fp-input">
            <option value="all">Todas las cuentas</option>
            {data.accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>

          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as "all" | TransactionType)} className="fp-input">
            <option value="all">Todos los tipos</option>
            <option value="expense">Gastos</option>
            <option value="income">Ingresos</option>
            <option value="transfer">Transferencias</option>
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setSubcategoryFilter("all");
            }}
            className="fp-input"
          >
            <option value="all">Todas las categorías</option>
            {sortedCategories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>

          <select
            value={subcategoryFilter}
            onChange={(e) => setSubcategoryFilter(e.target.value)}
            disabled={availableSubsForFilter.length === 0}
            className="fp-input disabled:opacity-45"
          >
            <option value="all">Subcategoría</option>
            {availableSubsForFilter.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>

          <select value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} className="fp-input">
            <option value="all">Etiquetas</option>
            {data.tags.map((t) => (
              <option key={t.id} value={t.id}>#{t.name}</option>
            ))}
          </select>

          <div className="flex gap-1">
            <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="fp-input w-1/2 px-1.5" title="Desde" />
            <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="fp-input w-1/2 px-1.5" title="Hasta" />
          </div>
        </div>
      </div>

      {grouped.length === 0 ? (
        <div className="fp-card p-10 text-center space-y-2">
          <Filter className="h-8 w-8 mx-auto text-slate-500" />
          <p className="text-sm font-medium">No hay movimientos con los filtros actuales</p>
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map((group) => (
            <div key={group.label} className="fp-card overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 bg-slate-100/80 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-xs">
                <span className="font-semibold">{group.label}</span>
                <span className={`font-bold ${group.net >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                  Subtotal: {group.net >= 0 ? "+" : ""}
                  {formatCurrency(group.net, subtotalCurrency, hide)}
                </span>
              </div>

              <div className="divide-y divide-slate-200 dark:divide-slate-800/80">
                {group.items.map((tx) => {
                  const acc = data.accounts.find((a) => a.id === tx.account_id);
                  const toAcc = tx.to_account_id ? data.accounts.find((a) => a.id === tx.to_account_id) : null;
                  const cat = data.categories.find((c) => c.id === tx.category_id);
                  const sub = data.subcategories.find((s) => s.id === tx.subcategory_id);
                  const txTags = (tx.tag_ids || [])
                    .map((id) => data.tags.find((t) => t.id === id))
                    .filter(Boolean);

                  // Determina signo visual exacto cuando se ve una cuenta específica
                  let amountSign = tx.type === "income" ? "+" : tx.type === "expense" ? "-" : "";
                  let amountColor =
                    tx.type === "income"
                      ? "text-emerald-400"
                      : tx.type === "transfer"
                        ? "text-sky-400"
                        : "text-rose-400";

                  if (tx.type === "transfer" && selectedAccount) {
                    if (tx.to_account_id === selectedAccount.id) {
                      amountSign = "+";
                      amountColor = "text-sky-400";
                    } else if (tx.account_id === selectedAccount.id) {
                      amountSign = "-";
                      amountColor = "text-amber-400";
                    }
                  }

                  return (
                    <div
                      key={tx.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/30 transition"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        {tx.type === "transfer" ? (
                          <div className="mt-0.5 h-9 w-9 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
                            <ArrowLeftRight className="h-4 w-4" />
                          </div>
                        ) : cat ? (
                          <div
                            className="mt-0.5 h-9 w-9 rounded-xl text-white flex items-center justify-center shrink-0 shadow-sm"
                            style={{ backgroundColor: cat.color }}
                            title={cat.name}
                          >
                            <CategoryIcon name={cat.icon} className="h-4 w-4" />
                          </div>
                        ) : (
                          <div
                            className={`mt-0.5 h-9 w-9 rounded-xl flex items-center justify-center shrink-0 ${
                              tx.type === "income" ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                            }`}
                          >
                            {tx.type === "income" ? <ArrowDownLeft className="h-4 w-4" /> : <ArrowUpRight className="h-4 w-4" />}
                          </div>
                        )}

                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-semibold text-sm truncate">{tx.description}</p>
                            {tx.source === "ai_api" && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-purple-500/15 border border-purple-500/30 px-2 py-0.5 text-[10px] text-purple-300">
                                <Bot className="h-2.5 w-2.5" /> IA
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 truncate mt-0.5">
                            {acc?.name}
                            {toAcc ? ` → ${toAcc.name}` : ""}
                            {cat ? ` · ${cat.name}${sub ? ` › ${sub.name}` : ""}` : ""}
                            {tx.merchant ? ` · ${tx.merchant}` : ""}
                          </p>
                          {txTags.length > 0 && (
                            <div className="flex flex-wrap gap-1 mt-1">
                              {txTags.map((tg) => (
                                <span key={tg!.id} className="text-[10px] text-slate-400 bg-slate-800/70 px-1.5 py-0.5 rounded">
                                  #{tg!.name}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 pl-12 sm:pl-0">
                        <span className={`text-sm font-bold whitespace-nowrap ${amountColor}`}>
                          {amountSign}
                          {formatCurrency(tx.amount, tx.currency, hide)}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => void handleQuickRule(tx)}
                            className="rounded-lg p-1.5 text-slate-400 hover:text-amber-400 hover:bg-slate-800/50"
                            title="Crear regla automática desde este movimiento"
                          >
                            <Sparkles className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => openQuickAdd({ editTransaction: tx })}
                            className="rounded-lg p-1.5 text-slate-400 hover:text-emerald-400 hover:bg-slate-800/50"
                            title="Editar movimiento"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => void deleteTransaction(tx.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800/50"
                            title="Eliminar"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense fallback={<div className="text-sm text-slate-400 p-4">Cargando movimientos...</div>}>
      <TransactionsContent />
    </Suspense>
  );
}