"use client";

import React, { useMemo, useState } from "react";
import {
  ArrowRightLeft,
  CheckCircle2,
  Landmark,
  PieChart as PieIcon,
  ShieldCheck,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useFinance } from "@/context/FinanceContext";
import {
  compareInstallmentsVsCash,
  computeEmergencyFund,
  computeNatureRuleAnalysis,
  computeNetWorthSnapshot,
} from "@/lib/finance/advanced-tools";
import { formatCurrency, formatLocalMonthKey } from "@/lib/utils/format";

// 1. Tarjeta de Patrimonio Neto Consolidado (Activos vs Pasivos) + Tipo de Cambio ARS/USD
export function NetWorthAndFxCard() {
  const { data, saveExchangeRate } = useFinance();
  const hide = data.profile.hide_amounts;
  const baseCur = data.profile.base_currency;

  const savedUsd = data.exchangeRates.find(
    (r) => r.from_currency.toUpperCase() === "USD" && r.to_currency.toUpperCase() === baseCur.toUpperCase()
  )?.rate;

  const [usdInput, setUsdInput] = useState(String(savedUsd || 1200));
  const [savedToast, setSavedToast] = useState(false);

  const snapshot = useMemo(
    () =>
      computeNetWorthSnapshot(
        data.accounts,
        data.holdings,
        data.debts,
        data.transactions,
        baseCur,
        data.exchangeRates,
        Number(usdInput) || undefined
      ),
    [baseCur, data.accounts, data.debts, data.exchangeRates, data.holdings, data.transactions, usdInput]
  );

  const handleSaveRate = async () => {
    const val = Number(usdInput);
    if (!val || val <= 0 || baseCur === "USD") return;
    await saveExchangeRate({ from_currency: "USD", to_currency: baseCur, rate: val, source: "manual" });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 2500);
  };

  return (
    <div className="fp-card p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-base flex items-center gap-2">
            <Landmark className="h-5 w-5 text-emerald-400" />
            Patrimonio Neto Consolidado (Activos − Pasivos)
          </h2>
          <p className="text-xs text-slate-400">
            Cuentas líquidas + inversiones + dinero prestado menos tarjetas de crédito y deudas por pagar.
          </p>
        </div>

        {baseCur !== "USD" && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">1 USD =</span>
            <input
              type="number"
              step="any"
              value={usdInput}
              onChange={(e) => setUsdInput(e.target.value)}
              className="fp-input w-24 py-1.5 text-right font-semibold"
            />
            <span className="text-slate-400">{baseCur}</span>
            <button
              type="button"
              onClick={() => void handleSaveRate()}
              className="rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1.5 font-semibold text-emerald-400 hover:bg-emerald-500 hover:text-slate-950"
            >
              {savedToast ? "Guardada ✓" : "Guardar tasa"}
            </button>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-4 space-y-1.5">
          <p className="text-slate-400">Total Activos</p>
          <p className="text-xl font-extrabold text-emerald-400">
            {formatCurrency(snapshot.totalAssets, baseCur, hide)}
          </p>
          <div className="space-y-0.5 text-[11px] text-slate-400 pt-1 border-t border-emerald-500/20">
            <p className="flex justify-between"><span>Liquidez disponible</span><span>{formatCurrency(snapshot.liquidAssets, baseCur, hide)}</span></p>
            {snapshot.investmentCashAssets > 0 && (
              <p className="flex justify-between text-slate-500 pl-2"><span>↳ Efectivo en brokers</span><span>{formatCurrency(snapshot.investmentCashAssets, baseCur, hide)}</span></p>
            )}
            <p className="flex justify-between"><span>Valor de cartera (holdings)</span><span>{formatCurrency(snapshot.investmentAssets, baseCur, hide)}</span></p>
            <p className="flex justify-between"><span>Prestado a terceros</span><span>{formatCurrency(snapshot.receivableAssets, baseCur, hide)}</span></p>
          </div>
        </div>

        <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 p-4 space-y-1.5">
          <p className="text-slate-400">Total Pasivos</p>
          <p className="text-xl font-extrabold text-rose-400">
            {formatCurrency(snapshot.totalLiabilities, baseCur, hide)}
          </p>
          <div className="space-y-0.5 text-[11px] text-slate-400 pt-1 border-t border-rose-500/20">
            <p className="flex justify-between"><span>Tarjetas de crédito</span><span>{formatCurrency(snapshot.creditCardLiabilities, baseCur, hide)}</span></p>
            <p className="flex justify-between"><span>Saldos negativos</span><span>{formatCurrency(snapshot.negativeAccountLiabilities, baseCur, hide)}</span></p>
            <p className="flex justify-between"><span>Deudas / préstamos</span><span>{formatCurrency(snapshot.debtLiabilities, baseCur, hide)}</span></p>
          </div>
        </div>

        <div className="rounded-xl bg-sky-500/10 border border-sky-500/25 p-4 flex flex-col justify-between">
          <div>
            <p className="text-slate-400">Patrimonio Neto Consolidado</p>
            <p className={`text-2xl font-extrabold mt-1 ${snapshot.netWorthBase >= 0 ? "text-sky-300" : "text-rose-400"}`}>
              {formatCurrency(snapshot.netWorthBase, baseCur, hide)}
            </p>
          </div>
          {baseCur !== "USD" && (
            <div className="pt-2 border-t border-sky-500/20 mt-2">
              <p className="text-[11px] text-slate-400">Equivalente en USD (a {snapshot.usdRateUsed} {baseCur})</p>
              <p className="text-base font-bold text-slate-100">
                {formatCurrency(snapshot.netWorthUsd, "USD", hide)}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// 2. Análisis 50/30/20 (o % configurable por Naturaleza: Necesito / Debo / Quiero + Ahorro)
export function Rule503020Card() {
  const { data } = useFinance();
  const hide = data.profile.hide_amounts;
  const baseCur = data.profile.base_currency;

  const availableMonths = useMemo(() => {
    const set = new Set(
      data.transactions
        .filter((t) => t.status !== "planned" && t.type !== "transfer")
        .map((t) => formatLocalMonthKey(t.transaction_date))
    );
    return Array.from(set).sort().reverse();
  }, [data.transactions]);

  const [selectedMonth, setSelectedMonth] = useState(availableMonths[0] || "");
  const [targetEssentialsPct, setTargetEssentialsPct] = useState("50"); // Necesito + Debo
  const [targetWantPct, setTargetWantPct] = useState("30"); // Quiero
  const [targetSavingsPct, setTargetSavingsPct] = useState("20"); // Ahorro/Inversión

  const analysis = useMemo(
    () =>
      computeNatureRuleAnalysis(
        data.transactions,
        data.categories,
        baseCur,
        data.exchangeRates,
        selectedMonth || undefined,
        data.tags
      ),
    [baseCur, data.categories, data.exchangeRates, data.tags, data.transactions, selectedMonth]
  );

  const chartData = [
    {
      name: "Necesito + Debo",
      Actual: analysis.essentialsCombinedPct,
      Meta: Number(targetEssentialsPct) || 50,
    },
    {
      name: "Quiero (Ocio/Compras)",
      Actual: analysis.wantPct,
      Meta: Number(targetWantPct) || 30,
    },
    {
      name: "Ahorro / Inversión",
      Actual: analysis.savingsPct,
      Meta: Number(targetSavingsPct) || 20,
    },
  ];

  return (
    <div className="fp-card p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="font-bold text-base flex items-center gap-2">
            <PieIcon className="h-5 w-5 text-pink-400" />
            Análisis 50 / 30 / 20 por Naturaleza
          </h2>
          <p className="text-xs text-slate-400">
            Compara tus ingresos de <span className="capitalize text-slate-200">{analysis.monthLabel}</span> contra tus metas porcentuales.
          </p>
        </div>

        {availableMonths.length > 0 && (
          <select
            value={selectedMonth || availableMonths[0]}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="fp-input text-xs"
          >
            {availableMonths.map((mk) => (
              <option key={mk} value={mk}>{mk}</option>
            ))}
          </select>
        )}
      </div>

      {/* Metas configurables */}
      <div className="grid grid-cols-3 gap-2.5 text-xs">
        <div>
          <label className="text-slate-400 block mb-1">Meta Necesito+Debo (%)</label>
          <input type="number" value={targetEssentialsPct} onChange={(e) => setTargetEssentialsPct(e.target.value)} className="fp-input w-full" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Meta Quiero (%)</label>
          <input type="number" value={targetWantPct} onChange={(e) => setTargetWantPct(e.target.value)} className="fp-input w-full" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Meta Ahorro (%)</label>
          <input type="number" value={targetSavingsPct} onChange={(e) => setTargetSavingsPct(e.target.value)} className="fp-input w-full" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
        <div className="lg:col-span-5 space-y-2 text-xs">
          <div className="flex justify-between rounded-lg bg-slate-900/60 px-3 py-2">
            <span className="text-slate-400">Ingresos del mes</span>
            <span className="font-bold text-emerald-400">{formatCurrency(analysis.totalIncome, baseCur, hide)}</span>
          </div>
          <div className="flex justify-between rounded-lg bg-slate-900/60 px-3 py-2">
            <span className="text-slate-400">Necesito (esenciales)</span>
            <span>{formatCurrency(analysis.needAmount, baseCur, hide)} ({analysis.needPct}%)</span>
          </div>
          <div className="flex justify-between rounded-lg bg-slate-900/60 px-3 py-2">
            <span className="text-slate-400">Debo (obligaciones fijas)</span>
            <span>{formatCurrency(analysis.mustAmount, baseCur, hide)} ({analysis.mustPct}%)</span>
          </div>
          <div className="flex justify-between rounded-lg bg-slate-900/60 px-3 py-2">
            <span className="text-slate-400">Quiero (opcionales)</span>
            <span>{formatCurrency(analysis.wantAmount, baseCur, hide)} ({analysis.wantPct}%)</span>
          </div>
          <div className="flex justify-between rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3 py-2">
            <span className="text-emerald-300 font-semibold">Ahorro / Inversión neto</span>
            <span className="font-bold text-emerald-400">{formatCurrency(analysis.savingsAmount, baseCur, hide)} ({analysis.savingsPct}%)</span>
          </div>
        </div>

        <div className="lg:col-span-7 h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.12)" />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#cbd5e1" }} />
              <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} unit="%" />
              <Tooltip
                contentStyle={{ backgroundColor: "#0f172a", border: "1px solid #334155", borderRadius: 12, fontSize: 12 }}
                formatter={(v: number) => `${v}%`}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="Actual" fill="#10b981" radius={[6, 6, 0, 0]} />
              <Bar dataKey="Meta" fill="#64748b" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}

// 3. Fondo de Emergencia y Meses de Cobertura
export function EmergencyFundCard() {
  const { data } = useFinance();
  const hide = data.profile.hide_amounts;
  const baseCur = data.profile.base_currency;

  const [targetMonths, setTargetMonths] = useState("6");
  const [overrideExpense, setOverrideExpense] = useState("");

  const ef = useMemo(
    () =>
      computeEmergencyFund(
        data.accounts,
        data.transactions,
        data.categories,
        baseCur,
        data.exchangeRates,
        Number(targetMonths) || 6,
        overrideExpense ? Number(overrideExpense) : undefined
      ),
    [baseCur, data.accounts, data.categories, data.exchangeRates, data.transactions, overrideExpense, targetMonths]
  );

  return (
    <div className="fp-card p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h2 className="font-bold text-base flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-400" />
            Fondo de Emergencia y Meses de Cobertura
          </h2>
          <p className="text-xs text-slate-400">
            Mide cuántos meses de gastos esenciales cubre tu liquidez disponible (bancos, billeteras y efectivo).
          </p>
        </div>
        <div className="flex gap-2 text-xs">
          <select value={targetMonths} onChange={(e) => setTargetMonths(e.target.value)} className="fp-input py-1.5">
            <option value="3">Meta: 3 meses</option>
            <option value="6">Meta: 6 meses</option>
            <option value="9">Meta: 9 meses</option>
            <option value="12">Meta: 12 meses</option>
          </select>
          <input
            type="number"
            placeholder="Gasto esencial/mes (auto)"
            value={overrideExpense}
            onChange={(e) => setOverrideExpense(e.target.value)}
            className="fp-input w-44 py-1.5"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl bg-slate-900/60 p-3">
          <p className="text-slate-400">Liquidez disponible</p>
          <p className="text-base font-bold text-emerald-400 mt-0.5">
            {formatCurrency(ef.availableLiquidity, baseCur, hide)}
          </p>
        </div>
        <div className="rounded-xl bg-slate-900/60 p-3">
          <p className="text-slate-400">Gasto esencial promedio/mes</p>
          <p className="text-base font-bold mt-0.5">
            {formatCurrency(ef.avgEssentialMonthlyExpense, baseCur, hide)}
          </p>
        </div>
        <div className="rounded-xl bg-slate-900/60 p-3">
          <p className="text-slate-400">Cobertura actual</p>
          <p className="text-base font-extrabold text-sky-400 mt-0.5">
            {ef.monthsCovered} meses
          </p>
        </div>
        <div className="rounded-xl bg-slate-900/60 p-3">
          <p className="text-slate-400">Faltante para meta ({ef.targetMonths} m)</p>
          <p className="text-base font-bold text-amber-400 mt-0.5">
            {ef.missingAmount <= 0 ? "¡Meta cumplida!" : formatCurrency(ef.missingAmount, baseCur, hide)}
          </p>
        </div>
      </div>

      <div className="space-y-1 text-xs">
        <div className="flex justify-between text-slate-400">
          <span>Avance del fondo ({ef.progressPct}%)</span>
          <span>Objetivo: {formatCurrency(ef.targetAmount, baseCur, hide)}</span>
        </div>
        <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
          <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${ef.progressPct}%` }} />
        </div>
      </div>
    </div>
  );
}

// 4. Comparador Cuotas vs. Contado / Inversión
export function InstallmentsVsCashCard() {
  const { data } = useFinance();
  const hide = data.profile.hide_amounts;
  const currency = data.profile.base_currency;

  const [cashPrice, setCashPrice] = useState("500000");
  const [installmentsTotal, setInstallmentsTotal] = useState("560000");
  const [installmentsCount, setInstallmentsCount] = useState("6");
  const [monthlyYieldPct, setMonthlyYieldPct] = useState("3");

  const res = useMemo(
    () =>
      compareInstallmentsVsCash({
        cashPrice: Number(cashPrice) || 0,
        installmentsTotalPrice: Number(installmentsTotal) || 0,
        installmentsCount: Number(installmentsCount) || 1,
        monthlyYieldPct: Number(monthlyYieldPct) || 0,
      }),
    [cashPrice, installmentsCount, installmentsTotal, monthlyYieldPct]
  );

  return (
    <div className="fp-card p-5 space-y-4">
      <div>
        <h2 className="font-bold text-base flex items-center gap-2">
          <ArrowRightLeft className="h-5 w-5 text-amber-400" />
          Comparador Cuotas vs. Contado / Inversión
        </h2>
        <p className="text-xs text-slate-400">
          Calculá el Valor Presente (VPN) de las cuotas y cuánto te sobra si invertís el efectivo a un rendimiento mensual estimado.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div>
          <label className="text-slate-400 block mb-1">Precio Contado ({currency})</label>
          <input type="number" step="any" value={cashPrice} onChange={(e) => setCashPrice(e.target.value)} className="fp-input w-full font-semibold" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Precio Total en Cuotas</label>
          <input type="number" step="any" value={installmentsTotal} onChange={(e) => setInstallmentsTotal(e.target.value)} className="fp-input w-full font-semibold" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Cantidad de cuotas</label>
          <input type="number" min={1} max={120} value={installmentsCount} onChange={(e) => setInstallmentsCount(e.target.value)} className="fp-input w-full" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Rendimiento / Inflación mensual (%)</label>
          <input type="number" step="any" value={monthlyYieldPct} onChange={(e) => setMonthlyYieldPct(e.target.value)} className="fp-input w-full" />
        </div>
      </div>

      {/* Veredicto */}
      <div
        className={`rounded-xl border p-4 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
          res.recommendation === "installments"
            ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-200"
            : res.recommendation === "cash"
              ? "bg-amber-500/15 border-amber-500/30 text-amber-200"
              : "bg-slate-800/60 border-slate-700 text-slate-200"
        }`}
      >
        <div className="flex items-start gap-2">
          <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0" />
          <div>
            <p className="font-bold text-sm">
              {res.recommendation === "installments"
                ? `Conviene pagar en ${installmentsCount} CUOTAS`
                : res.recommendation === "cash"
                  ? "Conviene pagar de CONTADO"
                  : "Empate técnico entre Contado y Cuotas"}
            </p>
            <p className="opacity-90 mt-0.5">
              {res.recommendation === "installments"
                ? `Ahorrás ${formatCurrency(res.npvDifference, currency, hide)} en valor presente. Si invertís el contado al ${monthlyYieldPct}% mensual y vas pagando las cuotas, al final te sobran ${formatCurrency(res.investedLeftoverAfterPayingAll, currency, hide)}.`
                : `Las cuotas salen ${formatCurrency(Math.abs(res.npvDifference), currency, hide)} más caras en valor presente que pagar contado. Necesitarías un rendimiento mensual mayor a ${res.breakEvenMonthlyYieldPct}% para que convengan cuotas.`}
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl bg-slate-900/60 p-3">
          <p className="text-slate-400">Valor de cada cuota</p>
          <p className="text-sm font-bold mt-0.5">{formatCurrency(res.installmentAmount, currency, hide)}</p>
        </div>
        <div className="rounded-xl bg-slate-900/60 p-3">
          <p className="text-slate-400">Recargo nominal</p>
          <p className="text-sm font-bold mt-0.5">
            {formatCurrency(res.nominalSurcharge, currency, hide)} ({res.nominalSurchargePct}%)
          </p>
        </div>
        <div className="rounded-xl bg-slate-900/60 p-3">
          <p className="text-slate-400">Valor Presente (VPN) cuotas</p>
          <p className="text-sm font-bold text-sky-400 mt-0.5">
            {formatCurrency(res.presentValueOfInstallments, currency, hide)}
          </p>
        </div>
        <div className="rounded-xl bg-slate-900/60 p-3">
          <p className="text-slate-400">Tasa mensual de equilibrio</p>
          <p className="text-sm font-bold text-amber-400 mt-0.5">{res.breakEvenMonthlyYieldPct}% / mes</p>
        </div>
      </div>
    </div>
  );
}