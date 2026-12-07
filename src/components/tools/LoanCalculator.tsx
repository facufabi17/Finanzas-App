"use client";

import React, { useMemo, useState } from "react";
import {
  Calculator,
  CalendarPlus,
  CheckCircle2,
  Download,
  FastForward,
  Percent,
} from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import {
  simulateFrenchLoan,
  simulateLoanPrepayment,
  type LoanRateMode,
  type PrepaymentStrategy,
} from "@/lib/finance/loans";
import { formatCurrency, formatDateInput } from "@/lib/utils/format";

// Calculadora completa de préstamos con Sistema Francés + IVA + Seguro + Impuesto al cheque + Simulador de adelanto
export function LoanCalculator() {
  const { data, savePlannedPayment } = useFinance();
  const activeAccounts = data.accounts.filter((a) => !a.is_archived);
  const hide = data.profile.hide_amounts;
  const currency = data.profile.base_currency;

  // Parámetros del préstamo
  const [loanTitle, setLoanTitle] = useState("Préstamo Personal");
  const [principal, setPrincipal] = useState("1000000");
  const [installments, setInstallments] = useState("12");
  const [rateMode, setRateMode] = useState<LoanRateMode>("tna");
  const [rateValuePct, setRateValuePct] = useState("65");
  const [ivaPct, setIvaPct] = useState("21");
  const [lifeInsurancePct, setLifeInsurancePct] = useState("0.15");
  const [adminFeeFixed, setAdminFeeFixed] = useState("0");
  const [checkTaxPct, setCheckTaxPct] = useState("0.6");
  const [applyCheckOnDisbursement, setApplyCheckOnDisbursement] = useState(false);
  const [applyCheckOnInstallment, setApplyCheckOnInstallment] = useState(true);

  // Simulador de adelanto / cancelación anticipada
  const [showPrepay, setShowPrepay] = useState(true);
  const [afterInstallment, setAfterInstallment] = useState("3");
  const [extraPayment, setExtraPayment] = useState("300000");
  const [prepayStrategy, setPrepayStrategy] = useState<PrepaymentStrategy>("reduce_term");

  // Envío a pagos planificados
  const [planAccountId, setPlanAccountId] = useState(activeAccounts[0]?.id || "");
  const [planStartDate, setPlanStartDate] = useState(formatDateInput());
  const [planMode, setPlanMode] = useState<"recurring" | "individual">("recurring");
  const [creatingPlan, setCreatingPlan] = useState(false);
  const [planFeedback, setPlanFeedback] = useState<string | null>(null);

  const loanInput = useMemo(
    () => ({
      principal: Number(principal) || 0,
      installments: Number(installments) || 1,
      rateMode,
      rateValuePct: Number(rateValuePct) || 0,
      ivaPct: Number(ivaPct) || 0,
      lifeInsurancePct: Number(lifeInsurancePct) || 0,
      adminFeeFixed: Number(adminFeeFixed) || 0,
      checkTaxPct: Number(checkTaxPct) || 0,
      applyCheckTaxOnDisbursement: applyCheckOnDisbursement,
      applyCheckTaxOnInstallment: applyCheckOnInstallment,
    }),
    [
      adminFeeFixed,
      applyCheckOnDisbursement,
      applyCheckOnInstallment,
      checkTaxPct,
      installments,
      ivaPct,
      lifeInsurancePct,
      principal,
      rateMode,
      rateValuePct,
    ]
  );

  const sim = useMemo(() => simulateFrenchLoan(loanInput), [loanInput]);

  const prepayResult = useMemo(
    () =>
      simulateLoanPrepayment(loanInput, sim, {
        afterInstallment: Number(afterInstallment) || 0,
        extraPayment: Number(extraPayment) || 0,
        strategy: prepayStrategy,
      }),
    [afterInstallment, extraPayment, loanInput, prepayStrategy, sim]
  );

  // Exportación del cuadro de amortización completo a CSV
  const exportScheduleCsv = () => {
    const headers = [
      "Cuota",
      "Saldo Inicial",
      "Capital Amortizado",
      "Interes",
      "IVA s/ Interes",
      "Seguro",
      "Gastos Admin",
      "Impuesto al Cheque",
      "Cuota Total",
      "Saldo Remanente",
    ];
    const rows = sim.schedule.map((r) =>
      [
        r.installmentNumber,
        r.openingBalance,
        r.amortization,
        r.interest,
        r.ivaOnInterest,
        r.insurance,
        r.adminFee,
        r.checkTax,
        r.totalPayment,
        r.closingBalance,
      ].join(",")
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `amortizacion-prestamo-${formatDateInput()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Crea los pagos planificados en planned_payments (recurrente mensual o cuotas individuales exactas)
  const handleCreatePlannedPayments = async () => {
    const accId = planAccountId || activeAccounts[0]?.id;
    if (!accId || sim.schedule.length === 0) return;

    const loanCat = data.categories.find((c) =>
      c.name.toLowerCase().includes("financiero")
    );
    const loanSub = loanCat
      ? data.subcategories.find(
          (s) =>
            s.category_id === loanCat.id &&
            s.name.toLowerCase().includes("préstam")
        )
      : null;

    setCreatingPlan(true);
    setPlanFeedback(null);
    try {
      const [sy, sm, sd] = planStartDate.split("-").map(Number);

      if (planMode === "recurring") {
        const endDt = new Date(sy, (sm || 1) - 1 + sim.schedule.length - 1, sd || 1);
        const endDate = `${endDt.getFullYear()}-${String(endDt.getMonth() + 1).padStart(2, "0")}-${String(endDt.getDate()).padStart(2, "0")}`;
        await savePlannedPayment({
          title: `${loanTitle.trim() || "Préstamo"} (${sim.schedule.length} cuotas)`,
          account_id: accId,
          to_account_id: null,
          category_id: loanCat?.id || null,
          subcategory_id: loanSub?.id || null,
          amount: sim.averageInstallment,
          currency,
          type: "expense",
          frequency: "monthly",
          next_due_date: planStartDate,
          end_date: endDate,
          auto_post: false,
          is_active: true,
          notes: `Sistema Francés · Capital ${formatCurrency(sim.totalPrincipal, currency)} · TNA ${sim.tnaPct}% · CFT ${sim.cftAnnualPct}%`,
        });
        setPlanFeedback(
          `Se creó el pago planificado mensual recurrente (${sim.schedule.length} cuotas hasta ${endDate}).`
        );
      } else {
        // Crea cada cuota exacta (útil cuando IVA + seguro hacen variar mes a mes el total)
        const maxToCreate = Math.min(sim.schedule.length, 36);
        for (let i = 0; i < maxToCreate; i++) {
          const row = sim.schedule[i];
          const dt = new Date(sy, (sm || 1) - 1 + i, sd || 1);
          const dueIso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
          await savePlannedPayment({
            title: `${loanTitle.trim() || "Préstamo"} — Cuota ${row.installmentNumber}/${sim.schedule.length}`,
            account_id: accId,
            to_account_id: null,
            category_id: loanCat?.id || null,
            subcategory_id: loanSub?.id || null,
            amount: row.totalPayment,
            currency,
            type: "expense",
            frequency: "once",
            next_due_date: dueIso,
            end_date: dueIso,
            auto_post: false,
            is_active: true,
            notes: `Cap: ${row.amortization} | Int: ${row.interest} | IVA: ${row.ivaOnInterest} | Imp/Cargos: ${row.checkTax + row.insurance + row.adminFee}`,
          });
        }
        setPlanFeedback(
          `Se crearon ${maxToCreate} cuotas individuales exactas en Pagos Planificados.`
        );
      }
    } finally {
      setCreatingPlan(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Parámetros del préstamo */}
      <div className="fp-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-base flex items-center gap-2">
              <Calculator className="h-5 w-5 text-emerald-400" />
              Calculadora de Préstamos (Sistema Francés + IVA + Impuestos)
            </h2>
            <p className="text-xs text-slate-400">
              Calculá cuota exacta, IVA sobre intereses, seguro de vida, impuesto al cheque, TEA y CFT anual real.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setRateMode("tna");
                setRateValuePct("65");
                setIvaPct("21");
                setLifeInsurancePct("0.15");
                setCheckTaxPct("0.6");
                setApplyCheckOnInstallment(true);
              }}
              className="rounded-lg border border-slate-700 px-2.5 py-1 hover:border-emerald-500"
            >
              Preset Banco AR (IVA 21%)
            </button>
            <button
              type="button"
              onClick={() => {
                setIvaPct("0");
                setLifeInsurancePct("0");
                setAdminFeeFixed("0");
                setCheckTaxPct("0");
                setApplyCheckOnDisbursement(false);
                setApplyCheckOnInstallment(false);
              }}
              className="rounded-lg border border-slate-700 px-2.5 py-1 hover:border-emerald-500"
            >
              Sin impuestos
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="text-slate-400 block mb-1">Nombre / referencia</label>
            <input value={loanTitle} onChange={(e) => setLoanTitle(e.target.value)} className="fp-input w-full" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Capital del préstamo ({currency})</label>
            <input type="number" step="any" value={principal} onChange={(e) => setPrincipal(e.target.value)} className="fp-input w-full font-semibold" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Cantidad de cuotas (meses)</label>
            <input type="number" min={1} max={360} value={installments} onChange={(e) => setInstallments(e.target.value)} className="fp-input w-full" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Tipo de tasa y valor (%)</label>
            <div className="flex gap-1.5">
              <select value={rateMode} onChange={(e) => setRateMode(e.target.value as LoanRateMode)} className="fp-input w-24">
                <option value="tna">TNA %</option>
                <option value="tem">TEM %</option>
              </select>
              <input type="number" step="any" value={rateValuePct} onChange={(e) => setRateValuePct(e.target.value)} className="fp-input flex-1" />
            </div>
          </div>

          <div>
            <label className="text-slate-400 block mb-1">IVA sobre intereses (%)</label>
            <input type="number" step="any" value={ivaPct} onChange={(e) => setIvaPct(e.target.value)} className="fp-input w-full" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Seguro de vida mensual (% s/ saldo)</label>
            <input type="number" step="any" value={lifeInsurancePct} onChange={(e) => setLifeInsurancePct(e.target.value)} className="fp-input w-full" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Gastos admin. fijos / cuota</label>
            <input type="number" step="any" value={adminFeeFixed} onChange={(e) => setAdminFeeFixed(e.target.value)} className="fp-input w-full" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Impuesto al cheque (%)</label>
            <input type="number" step="any" value={checkTaxPct} onChange={(e) => setCheckTaxPct(e.target.value)} className="fp-input w-full" />
          </div>
        </div>

        <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-300">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={applyCheckOnDisbursement}
              onChange={(e) => setApplyCheckOnDisbursement(e.target.checked)}
              className="accent-emerald-500"
            />
            Aplicar impuesto al cheque en el desembolso inicial ({formatCurrency(sim.disbursementCheckTax, currency, hide)})
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={applyCheckOnInstallment}
              onChange={(e) => setApplyCheckOnInstallment(e.target.checked)}
              className="accent-emerald-500"
            />
            Aplicar impuesto al cheque en el débito de cada cuota
          </label>
        </div>
      </div>

      {/* Resumen ejecutivo */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="fp-card p-4">
          <p className="text-[11px] text-slate-400">Primera / Promedio / Última cuota</p>
          <p className="text-lg font-extrabold text-emerald-400 mt-1">
            {formatCurrency(sim.averageInstallment, currency, hide)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            1ra: {formatCurrency(sim.firstInstallment, currency, hide)} · Últ: {formatCurrency(sim.lastInstallment, currency, hide)}
          </p>
        </div>

        <div className="fp-card p-4">
          <p className="text-[11px] text-slate-400">Total a devolver (Costo total)</p>
          <p className="text-lg font-extrabold mt-1">
            {formatCurrency(sim.totalPaid, currency, hide)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Desembolso neto: {formatCurrency(sim.netDisbursed, currency, hide)}
          </p>
        </div>

        <div className="fp-card p-4">
          <p className="text-[11px] text-slate-400">Intereses + IVA + Impuestos</p>
          <p className="text-lg font-bold text-rose-400 mt-1">
            {formatCurrency(sim.totalInterest + sim.totalTaxesAndCharges, currency, hide)}
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Int: {formatCurrency(sim.totalInterest, currency, hide)} · IVA: {formatCurrency(sim.totalIva, currency, hide)} · Cheque/Otros: {formatCurrency(sim.totalCheckTax + sim.totalInsuranceAndFees, currency, hide)}
          </p>
        </div>

        <div className="fp-card p-4">
          <p className="text-[11px] text-slate-400 flex items-center gap-1">
            <Percent className="h-3.5 w-3.5 text-amber-400" /> TEA / CFT anual estimado
          </p>
          <p className="text-lg font-extrabold text-amber-400 mt-1">
            CFT {sim.cftAnnualPct}%
          </p>
          <p className="text-[11px] text-slate-400 mt-0.5">
            TNA {sim.tnaPct}% · TEM {sim.monthlyRatePct}% · TEA {sim.teaPct}%
          </p>
        </div>
      </div>

      {/* Simulador de Adelanto / Cancelación Anticipada */}
      <div className="fp-card p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-sm flex items-center gap-2">
            <FastForward className="h-4 w-4 text-sky-400" />
            Simulador de Adelanto / Cancelación Anticipada
          </h3>
          <button
            type="button"
            onClick={() => setShowPrepay((v) => !v)}
            className="text-xs text-emerald-400 hover:underline"
          >
            {showPrepay ? "Ocultar" : "Mostrar"}
          </button>
        </div>

        {showPrepay && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs items-end">
              <div>
                <label className="text-slate-400 block mb-1">Luego de pagar cuota N°</label>
                <input
                  type="number"
                  min={0}
                  max={Math.max(0, sim.schedule.length - 1)}
                  value={afterInstallment}
                  onChange={(e) => setAfterInstallment(e.target.value)}
                  className="fp-input w-full"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Capital a adelantar ({currency})</label>
                <input
                  type="number"
                  step="any"
                  value={extraPayment}
                  onChange={(e) => setExtraPayment(e.target.value)}
                  className="fp-input w-full"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Estrategia</label>
                <select
                  value={prepayStrategy}
                  onChange={(e) => setPrepayStrategy(e.target.value as PrepaymentStrategy)}
                  className="fp-input w-full"
                >
                  <option value="reduce_term">Acortar plazo (menos cuotas)</option>
                  <option value="reduce_installment">Reducir cuota mensual</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => setExtraPayment(String(prepayResult.balanceBefore))}
                className="rounded-xl border border-sky-500/40 bg-sky-500/15 py-2.5 px-3 font-semibold text-sky-300 hover:bg-sky-500/25"
              >
                Simular cancelación total
              </button>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-3">
                <p className="text-slate-400">Ahorro total real</p>
                <p className="text-base font-extrabold text-emerald-400 mt-0.5">
                  {formatCurrency(prepayResult.totalSavings, currency, hide)}
                </p>
                <p className="text-[11px] text-slate-400">
                  Int: {formatCurrency(prepayResult.interestSaved, currency, hide)} + IVA: {formatCurrency(prepayResult.ivaSaved, currency, hide)}
                </p>
              </div>
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3">
                <p className="text-slate-400">Saldo capital tras adelanto</p>
                <p className="text-base font-bold mt-0.5">
                  {formatCurrency(prepayResult.balanceAfter, currency, hide)}
                </p>
                <p className="text-[11px] text-slate-400">
                  Antes: {formatCurrency(prepayResult.balanceBefore, currency, hide)}
                </p>
              </div>
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3">
                <p className="text-slate-400">Cuotas ahorradas</p>
                <p className="text-base font-bold text-sky-400 mt-0.5">
                  {prepayResult.installmentsSaved} cuotas
                </p>
                <p className="text-[11px] text-slate-400">
                  Restaban {prepayResult.originalRemainingInstallments} → Quedan {prepayResult.newRemainingInstallments}
                </p>
              </div>
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-3">
                <p className="text-slate-400">Próxima cuota estimada</p>
                <p className="text-base font-bold mt-0.5">
                  {prepayResult.isFullPayoff
                    ? "Cancelado ($ 0)"
                    : formatCurrency(prepayResult.newFirstInstallment, currency, hide)}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Enviar cuotas a Pagos Planificados + Exportar CSV */}
      <div className="fp-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 flex-1">
            <div>
              <label className="text-slate-400 block mb-1">Cuenta de débito</label>
              <select value={planAccountId} onChange={(e) => setPlanAccountId(e.target.value)} className="fp-input w-full">
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Fecha 1ra cuota</label>
              <input type="date" value={planStartDate} onChange={(e) => setPlanStartDate(e.target.value)} className="fp-input w-full" />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Modo de carga</label>
              <select value={planMode} onChange={(e) => setPlanMode(e.target.value as "recurring" | "individual")} className="fp-input w-full">
                <option value="recurring">1 pago recurrente mensual (cuota prom.)</option>
                <option value="individual">Cuotas individuales exactas (hasta 36)</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={exportScheduleCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-3.5 py-2.5 font-semibold hover:bg-slate-800"
            >
              <Download className="h-4 w-4" /> Exportar CSV
            </button>
            <button
              type="button"
              onClick={() => void handleCreatePlannedPayments()}
              disabled={creatingPlan}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              <CalendarPlus className="h-4 w-4" />
              {creatingPlan ? "Creando..." : "Crear pagos planificados"}
            </button>
          </div>
        </div>

        {planFeedback && (
          <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3.5 py-2.5 text-xs text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {planFeedback}
          </div>
        )}

        {/* Cuadro de amortización cuota por cuota */}
        <div className="overflow-x-auto rounded-xl border border-slate-800 max-h-96 overflow-y-auto">
          <table className="w-full text-xs text-right">
            <thead className="sticky top-0 bg-slate-900 text-slate-400">
              <tr>
                <th className="px-3 py-2.5 text-left">#</th>
                <th className="px-3 py-2.5">Capital</th>
                <th className="px-3 py-2.5">Interés</th>
                <th className="px-3 py-2.5">IVA ({ivaPct}%)</th>
                <th className="px-3 py-2.5">Seg/Gastos</th>
                <th className="px-3 py-2.5">Imp. Cheque</th>
                <th className="px-3 py-2.5">Cuota Total</th>
                <th className="px-3 py-2.5">Saldo Rem.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {sim.schedule.map((row) => (
                <tr key={row.installmentNumber} className="hover:bg-slate-800/30">
                  <td className="px-3 py-2 text-left font-semibold">{row.installmentNumber}</td>
                  <td className="px-3 py-2">{formatCurrency(row.amortization, currency, hide)}</td>
                  <td className="px-3 py-2 text-rose-400">{formatCurrency(row.interest, currency, hide)}</td>
                  <td className="px-3 py-2 text-amber-400">{formatCurrency(row.ivaOnInterest, currency, hide)}</td>
                  <td className="px-3 py-2 text-slate-400">{formatCurrency(row.insurance + row.adminFee, currency, hide)}</td>
                  <td className="px-3 py-2 text-slate-400">{formatCurrency(row.checkTax, currency, hide)}</td>
                  <td className="px-3 py-2 font-bold text-emerald-400">{formatCurrency(row.totalPayment, currency, hide)}</td>
                  <td className="px-3 py-2 text-slate-400">{formatCurrency(row.closingBalance, currency, hide)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
