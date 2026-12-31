"use client";

import React, { useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useFinance } from "@/context/FinanceContext";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { EmergencyFundCard, InstallmentsVsCashCard, NetWorthAndFxCard, Rule503020Card } from "@/components/tools/AdvancedFinancialTools";
import { buildBalanceForecast } from "@/lib/automation/planned-engine";
import {
  computeAccountInvestmentBreakdown,
  isNonOperatingInvestmentIncome,
} from "@/lib/finance/investments";
import { computeAccountBreakdown, convertToBase, formatCurrency, formatLocalMonthKey, round2 } from "@/lib/utils/format";

type AnalyticsTab = "balance" | "cashflow" | "expenses" | "credit" | "forecast" | "health";
type ExpenseGroupMode = "category" | "subcategory";

export default function AnalyticsPage() {
  const { data } = useFinance();
  const [tab, setTab] = useState<AnalyticsTab>("balance");
  const [expenseMode, setExpenseMode] = useState<ExpenseGroupMode>("category");
  const [forecastDays, setForecastDays] = useState<30 | 60 | 90>(30);

  const hide = data.profile.hide_amounts;
  const baseCur = data.profile.base_currency;
  const rates = data.exchangeRates;

  const activeAccounts = useMemo(() => data.accounts.filter((a) => !a.is_archived), [data.accounts]);

  const accountDistribution = useMemo(
    () =>
      activeAccounts.map((a) => {
        const cashBal = computeAccountBreakdown(a, data.transactions).computedBalance;
        const totalAccBal =
          a.account_type === "investment"
            ? computeAccountInvestmentBreakdown(a, cashBal, data.holdings, rates).totalValue
            : cashBal;
        return {
          name: a.name,
          saldo: round2(convertToBase(totalAccBal, a.currency, baseCur, rates)),
          color: a.color,
        };
      }),
    [activeAccounts, baseCur, data.holdings, data.transactions, rates]
  );

  const monthlyCashflow = useMemo(() => {
    const now = new Date();
    const months: Array<{ key: string; label: string; ingresos: number; gastos: number; neto: number }> = [];
    const fmt = new Intl.DateTimeFormat("es-AR", { month: "short", year: "2-digit" });

    for (let i = 5; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
      months.push({ key, label: fmt.format(dt), ingresos: 0, gastos: 0, neto: 0 });
    }

    for (const tx of data.transactions) {
      if (tx.status === "planned" || tx.type === "transfer") continue;
      const key = formatLocalMonthKey(tx.transaction_date);
      const bucket = months.find((m) => m.key === key);
      if (!bucket) continue;
      const amt = convertToBase(tx.amount, tx.currency, baseCur, rates, tx.exchange_rate_to_base);
      if (tx.type === "income") {
        // Excluye rescates y rentas financieras no operativas del flujo operativo mensual
        if (isNonOperatingInvestmentIncome(tx, data.categories, data.tags)) continue;
        bucket.ingresos += amt;
      } else {
        bucket.gastos += amt;
      }
    }

    return months.map((m) => ({
      ...m,
      ingresos: round2(m.ingresos),
      gastos: round2(m.gastos),
      neto: round2(m.ingresos - m.gastos),
    }));
  }, [baseCur, data.categories, data.tags, data.transactions, rates]);

  // Gastos agrupados por Categoría principal, por Subcategoría y por Naturaleza (Necesito/Quiero/Debo)
  const expenseAnalytics = useMemo(() => {
    const byCat = new Map<string, { name: string; color: string; icon: string; value: number }>();
    const bySub = new Map<string, { name: string; parentName: string; color: string; icon: string; value: number }>();
    let total = 0;

    for (const tx of data.transactions) {
      if (tx.type !== "expense" || tx.status === "planned") continue;
      const amt = convertToBase(tx.amount, tx.currency, baseCur, rates, tx.exchange_rate_to_base);
      total += amt;

      const cat = data.categories.find((c) => c.id === tx.category_id);
      const sub = data.subcategories.find((s) => s.id === tx.subcategory_id);

      const catKey = cat?.id || "other";
      const curCat = byCat.get(catKey) || {
        name: cat?.name || "Sin categoría",
        color: cat?.color || "#64748b",
        icon: cat?.icon || "Tag",
        value: 0,
      };
      curCat.value += amt;
      byCat.set(catKey, curCat);

      const subKey = sub ? sub.id : `gen-${catKey}`;
      const curSub = bySub.get(subKey) || {
        name: sub ? `${cat?.name || "Otros"} › ${sub.name}` : `${cat?.name || "Sin categoría"} (General)`,
        parentName: cat?.name || "Sin categoría",
        color: sub?.color || cat?.color || "#64748b",
        icon: cat?.icon || "Tag",
        value: 0,
      };
      curSub.value += amt;
      bySub.set(subKey, curSub);

    }

    return {
      total: round2(total),
      categories: Array.from(byCat.values())
        .map((x) => ({ ...x, value: round2(x.value) }))
        .sort((a, b) => b.value - a.value),
      subcategories: Array.from(bySub.values())
        .map((x) => ({ ...x, value: round2(x.value) }))
        .sort((a, b) => b.value - a.value),
    };
  }, [baseCur, data.categories, data.subcategories, data.transactions, rates]);

  const creditMetrics = useMemo(() => {
    const cards = activeAccounts.filter((a) => a.account_type === "credit_card");
    const totalLimit = cards.reduce((s, c) => s + convertToBase(c.credit_limit || 0, c.currency, baseCur, rates), 0);
    const totalUsed = cards.reduce((s, c) => s + convertToBase(Math.max(0, -c.current_balance), c.currency, baseCur, rates), 0);
    const activeBorrowed = data.debts
      .filter((d) => d.status === "active" && d.direction === "borrowed")
      .reduce((s, d) => s + convertToBase(d.remaining_amount, d.currency, baseCur, rates), 0);
    const activeLent = data.debts
      .filter((d) => d.status === "active" && d.direction === "lent")
      .reduce((s, d) => s + convertToBase(d.remaining_amount, d.currency, baseCur, rates), 0);

    const lastMonthIncome = monthlyCashflow[monthlyCashflow.length - 1]?.ingresos || 0;
    const totalDebtLoad = totalUsed + activeBorrowed;
    const debtToIncomePct = lastMonthIncome > 0 ? Math.round((totalDebtLoad / lastMonthIncome) * 100) : 0;
    const utilizationPct = totalLimit > 0 ? Math.round((totalUsed / totalLimit) * 100) : 0;

    return { cards, totalLimit, totalUsed, activeBorrowed, activeLent, debtToIncomePct, utilizationPct };
  }, [activeAccounts, baseCur, data.debts, monthlyCashflow, rates]);

  const forecast = useMemo(
    () => buildBalanceForecast(data.accounts, data.plannedPayments, baseCur, rates, forecastDays),
    [baseCur, data.accounts, data.plannedPayments, forecastDays, rates]
  );

  const activeExpenseSeries =
    expenseMode === "category" ? expenseAnalytics.categories : expenseAnalytics.subcategories;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Estadísticas y Pronóstico</h1>
        <p className="text-xs text-slate-400">Análisis completo de patrimonio, flujo de caja, categorías, subcategorías y proyección futura</p>
      </div>

      <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 p-1 text-xs">
        {(
          [
            ["balance", "Saldo y evolución"],
            ["cashflow", "Flujo de caja"],
            ["expenses", "Gastos"],
            ["credit", "Crédito y deudas"],
            ["forecast", "Perspectiva / Pronóstico"],
            ["health", "Patrimonio, 50/30/20 & Emergencia"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3 py-2 rounded-lg font-semibold transition ${
              tab === id ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "balance" && (
        <div className="fp-card p-5 space-y-4">
          <h2 className="font-semibold text-sm">Saldo consolidado por cuenta ({baseCur})</h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={accountDistribution} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis type="number" tick={{ fontSize: 11, fill: "#94a3b8" }} tickFormatter={(v) => (hide ? "••" : `${Math.round(v / 1000)}k`)} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11, fill: "#cbd5e1" }} width={130} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: 12, fontSize: 12 }}
                  formatter={(v: number) => [formatCurrency(v, baseCur, hide), "Saldo"]}
                />
                <Bar dataKey="saldo" radius={[0, 8, 8, 0]}>
                  {accountDistribution.map((entry, idx) => (
                    <Cell key={idx} fill={entry.saldo < 0 ? "#f43f5e" : entry.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {tab === "cashflow" && (
        <div className="fp-card p-5 space-y-4">
          <h2 className="font-semibold text-sm">Ingresos vs. Gastos — Últimos 6 meses ({baseCur})</h2>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyCashflow}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#94a3b8" }} />
                <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} tickFormatter={(v) => (hide ? "••" : `${Math.round(v / 1000)}k`)} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: 12, fontSize: 12 }}
                  formatter={(v: number) => formatCurrency(v, baseCur, hide)}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="ingresos" name="Ingresos" fill="#10b981" radius={[6, 6, 0, 0]} />
                <Bar dataKey="gastos" name="Gastos" fill="#f43f5e" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {tab === "expenses" && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs text-slate-400">
              Total analizado: <strong className="text-slate-100">{formatCurrency(expenseAnalytics.total, baseCur, hide)}</strong>
            </p>
            <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900 p-1 text-xs">
              {(
                [
                  ["category", "Categoría principal"],
                  ["subcategory", "Subcategoría"],
                ] as const
              ).map(([m, label]) => (
                <button
                  key={m}
                  onClick={() => setExpenseMode(m)}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                    expenseMode === m ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="fp-card p-5 space-y-4">
              <h2 className="font-semibold text-sm">
                Distribución por{" "}
                {expenseMode === "category" ? "Categoría principal" : "Subcategoría"}
              </h2>
              {activeExpenseSeries.length === 0 ? (
                <p className="text-xs text-slate-400 py-14 text-center">Sin gastos registrados.</p>
              ) : (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={activeExpenseSeries}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={90}
                        paddingAngle={3}
                      >
                        {activeExpenseSeries.map((entry, idx) => (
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
              )}
            </div>

            <div className="fp-card p-5 space-y-3">
              <h2 className="font-semibold text-sm">Detalle y porcentajes</h2>
              <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
                {activeExpenseSeries.map((c, idx) => {
                  const pct = expenseAnalytics.total > 0 ? Math.round((c.value / expenseAnalytics.total) * 100) : 0;
                  return (
                    <div key={idx} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 font-medium min-w-0">
                          <span
                            className="h-5 w-5 rounded-md flex items-center justify-center text-white shrink-0"
                            style={{ backgroundColor: c.color }}
                          >
                            <CategoryIcon name={c.icon} className="h-3 w-3" />
                          </span>
                          <span className="truncate">{c.name}</span>
                        </span>
                        <span className="whitespace-nowrap">
                          {formatCurrency(c.value, baseCur, hide)} <span className="text-slate-400">({pct}%)</span>
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: c.color }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "credit" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="fp-card p-5">
            <p className="text-xs text-slate-400">Utilización de tarjetas</p>
            <p className="text-2xl font-bold mt-1">{creditMetrics.utilizationPct}%</p>
            <p className="text-[11px] text-slate-400 mt-1">
              {formatCurrency(creditMetrics.totalUsed, baseCur, hide)} / {formatCurrency(creditMetrics.totalLimit, baseCur, hide)}
            </p>
          </div>
          <div className="fp-card p-5">
            <p className="text-xs text-slate-400">Relación Deuda / Ingresos</p>
            <p className={`text-2xl font-bold mt-1 ${creditMetrics.debtToIncomePct > 35 ? "text-rose-400" : "text-emerald-400"}`}>
              {creditMetrics.debtToIncomePct}%
            </p>
            <p className="text-[11px] text-slate-400 mt-1">Recomendado: menor al 35%</p>
          </div>
          <div className="fp-card p-5">
            <p className="text-xs text-slate-400">Dinero prestado a terceros</p>
            <p className="text-2xl font-bold text-emerald-400 mt-1">{formatCurrency(creditMetrics.activeLent, baseCur, hide)}</p>
            <p className="text-[11px] text-slate-400 mt-1">Pendiente de cobro</p>
          </div>
          <div className="fp-card p-5">
            <p className="text-xs text-slate-400">Dinero pedido a terceros</p>
            <p className="text-2xl font-bold text-rose-400 mt-1">{formatCurrency(creditMetrics.activeBorrowed, baseCur, hide)}</p>
            <p className="text-[11px] text-slate-400 mt-1">Pendiente de pago</p>
          </div>
        </div>
      )}

      {tab === "health" && (
        <div className="space-y-5">
          <NetWorthAndFxCard />
          <Rule503020Card />
          <EmergencyFundCard />
          <InstallmentsVsCashCard />
        </div>
      )}

      {tab === "forecast" && (
        <div className="fp-card p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold text-sm">Proyección de saldo a {forecastDays} días</h2>
              <p className="text-xs text-slate-400">
                Calculado a partir del patrimonio actual + pagos y cobros recurrentes planificados.
              </p>
            </div>
            <div className="inline-flex rounded-xl bg-slate-900 p-1 text-xs">
              {([30, 60, 90] as const).map((d) => (
                <button
                  key={d}
                  onClick={() => setForecastDays(d)}
                  className={`px-3 py-1 rounded-lg font-semibold ${forecastDays === d ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
                >
                  {d} días
                </button>
              ))}
            </div>
          </div>

          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={forecast}>
                <defs>
                  <linearGradient id="forecastGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#38bdf8" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#38bdf8" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: "#94a3b8" }} minTickGap={18} />
                <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} width={68} tickFormatter={(v) => (hide ? "••" : `${Math.round(v / 1000)}k`)} />
                <Tooltip
                  contentStyle={{ backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: 12, fontSize: 12 }}
                  formatter={(v: number) => [formatCurrency(v, baseCur, hide), "Saldo proyectado"]}
                />
                <Area type="monotone" dataKey="projectedBalance" stroke="#38bdf8" strokeWidth={2.5} fill="url(#forecastGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </div>
  );
}