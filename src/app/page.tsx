"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Eye,
  EyeOff,
  HandCoins,
  Plus,
  Target,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useFinance } from "@/context/FinanceContext";
import {
  ACCOUNT_TYPE_LABELS,
  computeAccountBreakdown,
  convertToBase,
  formatCurrency,
  formatDateInput,
  formatShortDate,
  getFinancialCycleRange,
  round2,
} from "@/lib/utils/format";
import {
  computeAccountInvestmentBreakdown,
  computeConsolidatedNetWorth,
  isNonOperatingInvestmentIncome,
} from "@/lib/finance/investments";

export default function DashboardPage() {
  const { data, openQuickAdd, toggleHideAmounts, postPlannedPaymentNow } = useFinance();
  const [expenseView, setExpenseView] = useState<"category" | "subcategory">("category");
  const [periodMode, setPeriodMode] = useState<"current" | "previous" | "all">("current");

  const hide = data.profile.hide_amounts;
  const baseCur = data.profile.base_currency;
  const rates = data.exchangeRates;
  const activeAccounts = useMemo(() => data.accounts.filter((a) => !a.is_archived), [data.accounts]);

  const activeRange = useMemo(() => {
    const startDay = data.profile.financial_cycle_start_day;
    if (periodMode === "all") {
      return { start: null as Date | null, end: null as Date | null, label: "Todo el historial" };
    }
    if (periodMode === "previous") {
      const prevRef = new Date();
      prevRef.setMonth(prevRef.getMonth() - 1);
      return getFinancialCycleRange(startDay, prevRef);
    }
    return getFinancialCycleRange(startDay, new Date());
  }, [data.profile.financial_cycle_start_day, periodMode]);

  const currentCycle = useMemo(
    () => getFinancialCycleRange(data.profile.financial_cycle_start_day),
    [data.profile.financial_cycle_start_day]
  );

  // Saldos exactos por cuenta y métricas del período seleccionado
  const summary = useMemo(() => {
    const netWorthData = computeConsolidatedNetWorth(
      activeAccounts,
      data.holdings,
      data.transactions,
      baseCur,
      rates
    );

    let income = 0;
    let investmentIncome = 0;
    let expense = 0;
    const catTotals = new Map<string, { name: string; color: string; value: number }>();
    const subTotals = new Map<string, { name: string; color: string; value: number }>();

    for (const tx of data.transactions) {
      if (tx.status === "planned") continue;
      const dt = new Date(tx.transaction_date);
      if (activeRange.start && dt < activeRange.start) continue;
      if (activeRange.end && dt > activeRange.end) continue;

      const amt = convertToBase(tx.amount, tx.currency, baseCur, rates, tx.exchange_rate_to_base);
      if (tx.type === "income") {
        // Separa rescates y rentas financieras para que no inflen el ingreso operativo ni la tasa de ahorro
        if (isNonOperatingInvestmentIncome(tx, data.categories, data.tags)) {
          investmentIncome += amt;
        } else {
          income += amt;
        }
      } else if (tx.type === "expense") {
        expense += amt;
        const cat = data.categories.find((c) => c.id === tx.category_id);
        const sub = data.subcategories.find((s) => s.id === tx.subcategory_id);

        const catKey = cat?.id || "other";
        const prevCat = catTotals.get(catKey) || {
          name: cat?.name || "Sin categoría",
          color: cat?.color || "#64748b",
          value: 0,
        };
        prevCat.value += amt;
        catTotals.set(catKey, prevCat);

        const subKey = sub ? sub.id : `gen-${catKey}`;
        const prevSub = subTotals.get(subKey) || {
          name: sub ? `${cat?.name || "Otros"} › ${sub.name}` : `${cat?.name || "Sin categoría"} (General)`,
          color: sub?.color || cat?.color || "#64748b",
          value: 0,
        };
        prevSub.value += amt;
        subTotals.set(subKey, prevSub);
      }
    }

    const totalReceivables = round2(
      activeAccounts
        .filter((a) => a.account_type === "receivable")
        .reduce((acc, a) => {
          const b = computeAccountBreakdown(a, data.transactions).computedBalance;
          return acc + Math.max(0, convertToBase(b, a.currency, baseCur, rates));
        }, 0)
    );
    const receivableCount = activeAccounts.filter((a) => a.account_type === "receivable").length;

    return {
      netWorth: netWorthData.netWorth,
      liquidNetWorth: netWorthData.liquidNetWorth,
      investmentPortfolioTotal: netWorthData.investmentPortfolioTotal,
      totalReceivables,
      receivableCount,
      income: round2(income),
      investmentIncome: round2(investmentIncome),
      expense: round2(expense),
      balance: round2(income - expense),
      byCategory: Array.from(catTotals.values())
        .map((x) => ({ ...x, value: round2(x.value) }))
        .sort((a, b) => b.value - a.value),
      bySubcategory: Array.from(subTotals.values())
        .map((x) => ({ ...x, value: round2(x.value) }))
        .sort((a, b) => b.value - a.value),
    };
  }, [activeAccounts, activeRange.end, activeRange.start, baseCur, data.categories, data.holdings, data.subcategories, data.tags, data.transactions, rates]);

  // Evolución diaria exacta en hora local de los últimos 30 días
  const balanceTrend = useMemo(() => {
    const today = new Date();
    today.setHours(23, 59, 59, 999);
    const days = 30;
    const dailyDelta = new Map<string, number>();

    for (const tx of data.transactions) {
      if (tx.status === "planned" || tx.type === "transfer") continue;
      const key = formatDateInput(tx.transaction_date);
      const amt = convertToBase(tx.amount, tx.currency, baseCur, rates, tx.exchange_rate_to_base);
      const signed = tx.type === "income" ? amt : -amt;
      dailyDelta.set(key, (dailyDelta.get(key) || 0) + signed);
    }

    const points: Array<{ label: string; saldo: number }> = [];
    let running = summary.netWorth;
    const fmt = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "short" });

    for (let i = 0; i < days; i++) {
      const dt = new Date(today);
      dt.setDate(today.getDate() - i);
      const key = formatDateInput(dt.toISOString());
      points.unshift({ label: fmt.format(dt), saldo: round2(running) });
      running -= dailyDelta.get(key) || 0;
    }
    return points;
  }, [baseCur, data.transactions, rates, summary.netWorth]);

  const budgetCards = useMemo(() => {
    return data.budgets
      .filter((b) => b.is_active)
      .map((b) => {
        const spent = round2(
          data.transactions
            .filter((tx) => {
              if (tx.type !== "expense" || tx.status === "planned") return false;
              const dt = new Date(tx.transaction_date);
              if (dt < currentCycle.start || dt > currentCycle.end) return false;
              if (b.category_id && tx.category_id !== b.category_id) return false;
              if (b.subcategory_id && tx.subcategory_id !== b.subcategory_id) return false;
              if (b.account_id && tx.account_id !== b.account_id) return false;
              return true;
            })
            .reduce((s, tx) => s + convertToBase(tx.amount, tx.currency, b.currency, rates), 0)
        );
        const pct = Math.min(150, Math.round((spent / b.amount_limit) * 100));
        return { ...b, spent, pct, isAlert: pct >= b.alert_threshold_pct };
      });
  }, [currentCycle.end, currentCycle.start, data.budgets, data.transactions, rates]);

  const upcomingPlanned = useMemo(
    () =>
      data.plannedPayments
        .filter((p) => p.is_active)
        .sort((a, b) => a.next_due_date.localeCompare(b.next_due_date))
        .slice(0, 4),
    [data.plannedPayments]
  );

  const chartData = expenseView === "category" ? summary.byCategory : summary.bySubcategory;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Resumen financiero</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Período: <span className="font-medium text-emerald-500">{activeRange.label}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900 p-0.5 text-xs">
            {(
              [
                ["current", "Ciclo actual"],
                ["previous", "Mes anterior"],
                ["all", "Todo"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setPeriodMode(id)}
                className={`px-2.5 py-1.5 rounded-lg font-medium ${
                  periodMode === id ? "bg-emerald-500 text-slate-950" : "text-slate-400"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <button
            onClick={toggleHideAmounts}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            {hide ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            {hide ? "Mostrar" : "Ocultar"}
          </button>
          <button
            onClick={() => openQuickAdd()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" />
            Registrar
          </button>
        </div>
      </div>

      {/* KPIs principales */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="fp-card p-5 bg-gradient-to-br from-emerald-500/15 via-transparent to-transparent">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>Patrimonio neto ({baseCur})</span>
            <Wallet className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-extrabold tracking-tight">
            {formatCurrency(summary.netWorth, baseCur, hide)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {summary.investmentPortfolioTotal > 0 ? (
              <>
                Liquidez: {formatCurrency(summary.liquidNetWorth, baseCur, hide)} · Cartera:{" "}
                {formatCurrency(summary.investmentPortfolioTotal, baseCur, hide)}
              </>
            ) : (
              `${activeAccounts.length} cuentas activas consolidadas`
            )}
          </p>
        </div>

        <div className="fp-card p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>Ingresos del período</span>
            <ArrowDownLeft className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="text-2xl font-bold text-emerald-500">
            {formatCurrency(summary.income, baseCur, hide)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {summary.investmentIncome > 0
              ? `Excluye transferencias y ${formatCurrency(summary.investmentIncome, baseCur, hide)} de inversiones`
              : "Excluye transferencias propias"}
          </p>
        </div>

        <div className="fp-card p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>Gastos del período</span>
            <ArrowUpRight className="h-4 w-4 text-rose-400" />
          </div>
          <p className="text-2xl font-bold text-rose-400">
            {formatCurrency(summary.expense, baseCur, hide)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Tasa de ahorro:{" "}
            {summary.income > 0
              ? `${Math.max(0, Math.round(((summary.income - summary.expense) / summary.income) * 100))}%`
              : "0%"}
          </p>
        </div>

        <div className="fp-card p-5">
          <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
            <span>Balance neto</span>
            <TrendingUp className="h-4 w-4 text-sky-400" />
          </div>
          <p className={`text-2xl font-bold ${summary.balance >= 0 ? "text-sky-400" : "text-rose-400"}`}>
            {summary.balance >= 0 ? "+" : ""}
            {formatCurrency(summary.balance, baseCur, hide)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">Resultado acumulado del período</p>
        </div>
      </div>

      {/* KPI compacto de Cuentas por cobrar a terceros (cuando existen) */}
      {summary.receivableCount > 0 && (
        <div className="fp-card px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-violet-500/25 bg-gradient-to-r from-violet-500/10 via-transparent to-transparent">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-violet-500/20 text-violet-300 flex items-center justify-center shrink-0">
              <HandCoins className="h-4 w-4" />
            </div>
            <div>
              <p className="text-xs text-slate-400">
                Por cobrar a terceros ({summary.receivableCount} {summary.receivableCount === 1 ? "cuenta" : "cuentas"})
              </p>
              <p className="text-lg font-extrabold text-violet-300">
                {formatCurrency(summary.totalReceivables, baseCur, hide)}
              </p>
            </div>
          </div>
          <Link href="/accounts" className="text-xs font-semibold text-violet-300 hover:text-violet-200 hover:underline">
            Ver cuentas por cobrar →
          </Link>
        </div>
      )}

      {/* Tarjetas de cuentas */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold text-sm">Mis cuentas</h2>
          <Link href="/accounts" className="text-xs text-emerald-500 hover:underline">
            Administrar cuentas →
          </Link>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3">
          {activeAccounts.map((acc) => {
            const exactBalance = computeAccountBreakdown(acc, data.transactions).computedBalance;
            const isInvestment = acc.account_type === "investment";
            const invBreakdown = isInvestment
              ? computeAccountInvestmentBreakdown(acc, exactBalance, data.holdings, rates)
              : null;
            const displayBalance = invBreakdown ? invBreakdown.totalValue : exactBalance;
            return (
              <div
                key={acc.id}
                className="fp-card p-4 flex flex-col justify-between hover:border-emerald-500/40 transition"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: acc.color }} />
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">{acc.name}</p>
                      <p className="text-[11px] text-slate-400">{ACCOUNT_TYPE_LABELS[acc.account_type]}</p>
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      acc.account_type === "receivable"
                        ? openQuickAdd({
                            type: "transfer",
                            to_account_id: acc.id,
                            description: `Gasto por cuenta de ${acc.name}`,
                          })
                        : openQuickAdd({ account_id: acc.id, type: "expense" })
                    }
                    className="rounded-lg bg-slate-100 dark:bg-slate-800 p-1.5 text-slate-400 hover:text-emerald-400"
                    title={
                      acc.account_type === "receivable"
                        ? "Registrar gasto pagado por este tercero"
                        : "Sumar movimiento en esta cuenta"
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="mt-4 space-y-1">
                  <div className="flex items-end justify-between">
                    <p className={`text-lg font-bold ${displayBalance < 0 ? "text-rose-400" : ""}`}>
                      {formatCurrency(displayBalance, acc.currency, hide)}
                    </p>
                    <Link
                      href={isInvestment ? "/accounts" : `/transactions?account=${acc.id}`}
                      className="text-[11px] text-slate-400 hover:text-emerald-400"
                    >
                      Ver
                    </Link>
                  </div>
                  {invBreakdown && invBreakdown.holdingsCount > 0 && (
                    <p className="text-[10px] text-slate-400">
                      Liq: {formatCurrency(invBreakdown.cashBalance, acc.currency, hide)} · Cartera:{" "}
                      {formatCurrency(invBreakdown.holdingsValue, acc.currency, hide)}
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Gráficos */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="fp-card p-5 lg:col-span-7">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-semibold text-sm">Evolución del patrimonio (30 días)</h3>
              <p className="text-xs text-slate-400">Consolidado en {baseCur}</p>
            </div>
            <Link href="/analytics" className="text-xs text-emerald-500 hover:underline">
              Más estadísticas
            </Link>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={balanceTrend}>
                <defs>
                  <linearGradient id="saldoGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={22} />
                <YAxis
                  tick={{ fontSize: 11, fill: "#94a3b8" }}
                  width={68}
                  tickFormatter={(v) => (hide ? "•••" : `${Math.round(v / 1000)}k`)}
                />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: 12, fontSize: 12 }}
                  formatter={(v: number) => [formatCurrency(v, baseCur, hide), "Patrimonio"]}
                />
                <Area type="monotone" dataKey="saldo" stroke="#10b981" strokeWidth={2.5} fill="url(#saldoGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="fp-card p-5 lg:col-span-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="font-semibold text-sm">Estructura de gastos</h3>
            <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-900 p-0.5 text-[11px]">
              <button
                onClick={() => setExpenseView("category")}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  expenseView === "category" ? "bg-emerald-500 text-slate-950" : "text-slate-400"
                }`}
              >
                Categoría
              </button>
              <button
                onClick={() => setExpenseView("subcategory")}
                className={`px-2.5 py-1 rounded-md font-medium ${
                  expenseView === "subcategory" ? "bg-emerald-500 text-slate-950" : "text-slate-400"
                }`}
              >
                Subcategoría
              </button>
            </div>
          </div>

          {chartData.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400 py-12">
              Sin gastos registrados en este período.
            </div>
          ) : (
            <>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={chartData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={45} outerRadius={72} paddingAngle={3}>
                      {chartData.map((entry, idx) => (
                        <Cell key={idx} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: 12, fontSize: 12 }}
                      formatter={(v: number) => formatCurrency(v, baseCur, hide)}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-1.5 mt-2">
                {chartData.slice(0, 5).map((item, idx) => {
                  const pct = summary.expense > 0 ? Math.round((item.value / summary.expense) * 100) : 0;
                  return (
                    <div key={idx} className="flex items-center justify-between text-xs gap-2">
                      <span className="flex items-center gap-2 truncate">
                        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }} />
                        <span className="truncate">{item.name}</span>
                      </span>
                      <span className="font-semibold whitespace-nowrap">
                        {formatCurrency(item.value, baseCur, hide)} <span className="text-slate-400 font-normal">({pct}%)</span>
                      </span>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Próximos pagos + Presupuestos y Metas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="fp-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-sm flex items-center gap-2">
              <CalendarClock className="h-4 w-4 text-sky-400" /> Próximos pagos y cobros
            </h3>
            <Link href="/planning" className="text-xs text-emerald-500 hover:underline">Ver todos</Link>
          </div>

          {upcomingPlanned.length === 0 ? (
            <p className="text-xs text-slate-400 py-4">No tenés pagos programados activos.</p>
          ) : (
            <div className="space-y-2.5">
              {upcomingPlanned.map((pp) => (
                <div key={pp.id} className="flex items-center justify-between gap-3 rounded-xl bg-slate-100/70 dark:bg-slate-900/60 px-3.5 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{pp.title}</p>
                    <p className="text-[11px] text-slate-400">Vence {formatShortDate(pp.next_due_date)} · {pp.frequency}</p>
                  </div>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className={`text-sm font-bold ${pp.type === "income" ? "text-emerald-400" : pp.type === "transfer" ? "text-sky-400" : "text-rose-400"}`}>
                      {pp.type === "income" ? "+" : "-"}{formatCurrency(pp.amount, pp.currency, hide)}
                    </span>
                    <button
                      onClick={() => void postPlannedPaymentNow(pp.id)}
                      className="rounded-lg bg-emerald-500/15 border border-emerald-500/30 p-1.5 text-emerald-400 hover:bg-emerald-500 hover:text-slate-950 transition"
                      title="Confirmar y registrar ahora"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="fp-card p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-sm flex items-center gap-2">
              <Target className="h-4 w-4 text-emerald-400" /> Presupuestos y metas
            </h3>
            <Link href="/planning" className="text-xs text-emerald-500 hover:underline">Gestionar</Link>
          </div>

          <div className="space-y-3">
            {budgetCards.slice(0, 3).map((b) => (
              <div key={b.id} className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium flex items-center gap-1.5">
                    {b.name}
                    {b.isAlert && <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />}
                  </span>
                  <span className="text-slate-400">
                    {formatCurrency(b.spent, b.currency, hide)} / {formatCurrency(b.amount_limit, b.currency, hide)} ({b.pct}%)
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${b.pct >= 100 ? "bg-rose-500" : b.isAlert ? "bg-amber-400" : "bg-emerald-500"}`}
                    style={{ width: `${Math.min(100, b.pct)}%` }}
                  />
                </div>
              </div>
            ))}

            {data.goals.filter((g) => g.status === "active").slice(0, 2).map((g) => {
              const pct = Math.min(100, Math.round((g.current_amount / g.target_amount) * 100));
              return (
                <div key={g.id} className="pt-2 border-t border-slate-200 dark:border-slate-800/80 space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium">Meta: {g.name}</span>
                    <span className="text-emerald-400 font-semibold">{pct}%</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: g.color }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}