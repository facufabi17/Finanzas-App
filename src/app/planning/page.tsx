"use client";

import React, { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Trash2 } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { DebtsSection, GoalsSection, ShoppingListsSection } from "@/components/planning/DebtsGoalsShopping";
import { LoanCalculator } from "@/components/tools/LoanCalculator";
import { InstallmentsVsCashCard } from "@/components/tools/AdvancedFinancialTools";
import { convertToBase, formatCurrency, formatDateInput, formatShortDate, getFinancialCycleRange } from "@/lib/utils/format";
import type { RecurrenceFrequency, TransactionType } from "@/types/finance";

type PlanTab = "budgets" | "planned" | "debts" | "goals" | "shopping" | "loans" | "installments";

export default function PlanningPage() {
  const { data, saveBudget, deleteBudget, savePlannedPayment, deletePlannedPayment, postPlannedPaymentNow } = useFinance();
  const [tab, setTab] = useState<PlanTab>("budgets");

  // Estado formulario presupuesto
  const [bName, setBName] = useState("");
  const [bCat, setBCat] = useState("");
  const [bLimit, setBLimit] = useState("");
  const [bAlert, setBAlert] = useState("80");

  // Estado formulario pago planificado
  const [pTitle, setPTitle] = useState("");
  const [pType, setPType] = useState<TransactionType>("expense");
  const [pAmount, setPAmount] = useState("");
  const [pAccount, setPAccount] = useState(data.accounts[0]?.id || "");
  const [pCat, setPCat] = useState("");
  const [pFreq, setPFreq] = useState<RecurrenceFrequency>("monthly");
  const [pDate, setPDate] = useState(formatDateInput());
  const [pAuto, setPAuto] = useState(false);

  const hide = data.profile.hide_amounts;
  const cycle = useMemo(() => getFinancialCycleRange(data.profile.financial_cycle_start_day), [data.profile.financial_cycle_start_day]);

  const computedBudgets = useMemo(() => {
    return data.budgets.map((b) => {
      const spent = data.transactions
        .filter((tx) => {
          if (tx.type !== "expense" || tx.status === "planned") return false;
          const dt = new Date(tx.transaction_date);
          if (dt < cycle.start || dt > cycle.end) return false;
          if (b.category_id && tx.category_id !== b.category_id) return false;
          return true;
        })
        .reduce((s, tx) => s + convertToBase(tx.amount, tx.currency, b.currency, data.exchangeRates), 0);
      const pct = Math.round((spent / b.amount_limit) * 100);
      return { ...b, spent, pct, overAlert: pct >= b.alert_threshold_pct };
    });
  }, [cycle.end, cycle.start, data.budgets, data.exchangeRates, data.transactions]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Planificación y Control</h1>
        <p className="text-xs text-slate-400">Presupuestos, pagos recurrentes, deudas, metas, listas de compras, préstamos y comparador de cuotas</p>
      </div>

      <div className="flex flex-wrap gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 p-1 text-xs">
        {(
          [
            ["budgets", "Presupuestos"],
            ["planned", "Pagos planificados"],
            ["debts", "Deudas"],
            ["goals", "Metas"],
            ["shopping", "Listas de compras"],
            ["loans", "Calculadora de Préstamos"],
            ["installments", "Cuotas vs. Contado"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 rounded-lg font-semibold transition ${
              tab === id ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "budgets" && (
        <div className="space-y-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!bName.trim() || !Number(bLimit)) return;
              await saveBudget({
                name: bName.trim(),
                category_id: bCat || null,
                subcategory_id: null,
                account_id: null,
                amount_limit: Number(bLimit),
                currency: data.profile.base_currency,
                period: "monthly",
                alert_threshold_pct: Number(bAlert) || 80,
                is_active: true,
              });
              setBName("");
              setBLimit("");
            }}
            className="fp-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs items-end"
          >
            <div>
              <label className="text-slate-400 block mb-1">Nombre</label>
              <input required value={bName} onChange={(e) => setBName(e.target.value)} placeholder="Ej. Comidas del mes" className="fp-input w-full" />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Categoría</label>
              <select value={bCat} onChange={(e) => setBCat(e.target.value)} className="fp-input w-full">
                <option value="">Todas las categorías</option>
                {data.categories.filter((c) => c.flow_type !== "income").map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Límite mensual</label>
              <input required type="number" step="any" value={bLimit} onChange={(e) => setBLimit(e.target.value)} placeholder="200000" className="fp-input w-full" />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Alerta (%)</label>
              <input type="number" min={10} max={100} value={bAlert} onChange={(e) => setBAlert(e.target.value)} className="fp-input w-full" />
            </div>
            <button type="submit" className="rounded-xl bg-emerald-500 py-2.5 font-bold text-slate-950">
              Crear presupuesto
            </button>
          </form>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {computedBudgets.map((b) => (
              <div key={b.id} className="fp-card p-5 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <h3 className="font-bold text-sm flex items-center gap-1.5">
                      {b.name}
                      {b.overAlert && <AlertTriangle className="h-4 w-4 text-amber-400" />}
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Umbral de alerta: {b.alert_threshold_pct}% · Ciclo {cycle.label}
                    </p>
                  </div>
                  <button onClick={() => void deleteBudget(b.id)} className="text-slate-500 hover:text-rose-400 p-1">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex justify-between text-xs">
                  <span className={b.pct >= 100 ? "text-rose-400 font-bold" : "font-semibold"}>
                    {formatCurrency(b.spent, b.currency, hide)} ({b.pct}%)
                  </span>
                  <span className="text-slate-400">Límite: {formatCurrency(b.amount_limit, b.currency, hide)}</span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${b.pct >= 100 ? "bg-rose-500" : b.overAlert ? "bg-amber-400" : "bg-emerald-500"}`}
                    style={{ width: `${Math.min(100, b.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "planned" && (
        <div className="space-y-5">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!pTitle.trim() || !Number(pAmount)) return;
              await savePlannedPayment({
                title: pTitle.trim(),
                account_id: pAccount || data.accounts[0]?.id,
                to_account_id: null,
                category_id: pCat || null,
                subcategory_id: null,
                amount: Number(pAmount),
                currency: data.profile.base_currency,
                type: pType,
                frequency: pFreq,
                next_due_date: pDate,
                end_date: null,
                auto_post: pAuto,
                is_active: true,
                notes: null,
              });
              setPTitle("");
              setPAmount("");
            }}
            className="fp-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs items-end"
          >
            <div>
              <label className="text-slate-400 block mb-1">Concepto</label>
              <input required value={pTitle} onChange={(e) => setPTitle(e.target.value)} placeholder="Ej. Alquiler, Netflix, Sueldo" className="fp-input w-full" />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Tipo</label>
              <select value={pType} onChange={(e) => setPType(e.target.value as TransactionType)} className="fp-input w-full">
                <option value="expense">Gasto</option>
                <option value="income">Ingreso</option>
                <option value="transfer">Transferencia</option>
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Monto</label>
              <input required type="number" step="any" value={pAmount} onChange={(e) => setPAmount(e.target.value)} placeholder="35000" className="fp-input w-full" />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Cuenta</label>
              <select value={pAccount} onChange={(e) => setPAccount(e.target.value)} className="fp-input w-full">
                {data.accounts.filter((a) => !a.is_archived).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Categoría</label>
              <select value={pCat} onChange={(e) => setPCat(e.target.value)} className="fp-input w-full">
                <option value="">Opcional</option>
                {data.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Frecuencia</label>
              <select value={pFreq} onChange={(e) => setPFreq(e.target.value as RecurrenceFrequency)} className="fp-input w-full">
                <option value="once">Una vez</option>
                <option value="daily">Diario</option>
                <option value="weekly">Semanal</option>
                <option value="biweekly">Quincenal</option>
                <option value="monthly">Mensual</option>
                <option value="yearly">Anual</option>
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Próximo vencimiento</label>
              <input type="date" value={pDate} onChange={(e) => setPDate(e.target.value)} className="fp-input w-full" />
            </div>
            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={pAuto} onChange={(e) => setPAuto(e.target.checked)} className="accent-emerald-500" />
                Auto-post
              </label>
              <button type="submit" className="rounded-xl bg-emerald-500 px-4 py-2.5 font-bold text-slate-950">Guardar</button>
            </div>
          </form>

          <div className="space-y-2.5">
            {data.plannedPayments.map((pp) => {
              const acc = data.accounts.find((a) => a.id === pp.account_id);
              return (
                <div key={pp.id} className="fp-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="font-bold text-sm">{pp.title}</p>
                    <p className="text-xs text-slate-400">
                      {acc?.name} · Próximo: {formatShortDate(pp.next_due_date)} · Frecuencia: {pp.frequency} · {pp.auto_post ? "Auto-post activo" : "Confirmación manual"}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className={`font-bold text-sm ${pp.type === "income" ? "text-emerald-400" : pp.type === "transfer" ? "text-sky-400" : "text-rose-400"}`}>
                      {pp.type === "income" ? "+" : "-"}{formatCurrency(pp.amount, pp.currency, hide)}
                    </span>
                    <button
                      onClick={() => void postPlannedPaymentNow(pp.id)}
                      className="inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3 py-1.5 text-xs font-semibold text-emerald-400 hover:bg-emerald-500 hover:text-slate-950"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Registrar hoy
                    </button>
                    <button onClick={() => void deletePlannedPayment(pp.id)} className="text-slate-500 hover:text-rose-400 p-1">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "debts" && <DebtsSection />}
      {tab === "goals" && <GoalsSection />}
      {tab === "shopping" && <ShoppingListsSection />}
      {tab === "loans" && <LoanCalculator />}
      {tab === "installments" && <InstallmentsVsCashCard />}
    </div>
  );
}