"use client";

import React, { useMemo, useState } from "react";
import { CheckCircle2, Scale } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { computeAccountBreakdown, formatCurrency, round2 } from "@/lib/utils/format";

// Conciliador de saldos por cuenta: compara saldo real del homebanking/billetera vs calculado y ofrece ajuste en 1 clic
export function BalanceReconciler() {
  const { data, addTransaction } = useFinance();
  const activeAccounts = useMemo(
    () => data.accounts.filter((a) => !a.is_archived),
    [data.accounts]
  );

  const [selectedAccountId, setSelectedAccountId] = useState(activeAccounts[0]?.id || "");
  const [realBalanceInput, setRealBalanceInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const hide = data.profile.hide_amounts;
  const account = activeAccounts.find((a) => a.id === selectedAccountId) || activeAccounts[0] || null;
  const breakdown = useMemo(
    () => (account ? computeAccountBreakdown(account, data.transactions) : null),
    [account, data.transactions]
  );

  const parsedReal = realBalanceInput.trim() !== "" ? Number(realBalanceInput.replace(",", ".")) : NaN;
  const hasValidInput = !Number.isNaN(parsedReal) && breakdown !== null;
  const diff = hasValidInput && breakdown ? round2(parsedReal - breakdown.computedBalance) : 0;

  const handleCreateAdjustment = async () => {
    if (!account || !hasValidInput || Math.abs(diff) < 0.01) return;
    setSaving(true);
    setFeedback(null);
    try {
      const othersCat = data.categories.find((c) => c.name.toLowerCase() === "otros");
      const faltanteSub = othersCat
        ? data.subcategories.find(
            (s) => s.category_id === othersCat.id && s.name.toLowerCase().includes("faltante")
          )
        : null;

      const isPositive = diff > 0;
      await addTransaction({
        account_id: account.id,
        to_account_id: null,
        category_id: othersCat?.id || null,
        subcategory_id: !isPositive && faltanteSub ? faltanteSub.id : null,
        amount: Math.abs(diff),
        currency: account.currency,
        exchange_rate_to_base: 1,
        type: isPositive ? "income" : "expense",
        description: `Ajuste de conciliación de saldo (${account.name})`,
        merchant: "Conciliación de saldo",
        notes: `Saldo previo: ${breakdown!.computedBalance} → Saldo real homebanking: ${round2(parsedReal)}`,
        transaction_date: new Date().toISOString(),
        status: "reconciled",
        linked_transaction_id: null,
        source: "manual",
        external_ref: null,
        tag_ids: [],
        applyRules: false,
      });
      setFeedback(
        `Movimiento de ajuste creado (${isPositive ? "+" : "-"}${formatCurrency(Math.abs(diff), account.currency, hide)}). El saldo quedó cuadrado.`
      );
      setRealBalanceInput("");
    } finally {
      setSaving(false);
    }
  };

  if (!account || !breakdown) return null;

  return (
    <div className="fp-card p-5 space-y-4">
      <div>
        <h2 className="font-bold text-base flex items-center gap-2">
          <Scale className="h-5 w-5 text-sky-400" />
          Conciliador de Saldos por Cuenta
        </h2>
        <p className="text-xs text-slate-400">
          Ingresá el saldo exacto que ves hoy en tu homebanking o billetera para detectar diferencias y crear un movimiento de ajuste si hace falta.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs items-end">
        <div>
          <label className="text-slate-400 block mb-1">Cuenta a conciliar</label>
          <select
            value={account.id}
            onChange={(e) => {
              setSelectedAccountId(e.target.value);
              setFeedback(null);
            }}
            className="fp-input w-full"
          >
            {activeAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.currency})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-slate-400 block mb-1">Saldo calculado en FinanzasPro</label>
          <div className="fp-input w-full font-bold text-slate-200 bg-slate-900/40">
            {formatCurrency(breakdown.computedBalance, account.currency, hide)}
          </div>
        </div>

        <div>
          <label className="text-slate-400 block mb-1">Saldo real actual ({account.currency})</label>
          <input
            type="number"
            step="any"
            value={realBalanceInput}
            onChange={(e) => {
              setRealBalanceInput(e.target.value);
              setFeedback(null);
            }}
            placeholder="Ej. 415000.50"
            className="fp-input w-full font-semibold"
          />
        </div>
      </div>

      {hasValidInput && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl bg-slate-900/70 border border-slate-800 px-4 py-3 text-xs">
          <div>
            <p className="text-slate-400">Diferencia detectada (Real − Calculado):</p>
            <p
              className={`text-base font-extrabold ${
                Math.abs(diff) < 0.01
                  ? "text-emerald-400"
                  : diff > 0
                    ? "text-sky-400"
                    : "text-rose-400"
              }`}
            >
              {Math.abs(diff) < 0.01
                ? "Saldo exactamente conciliado ($ 0)"
                : `${diff > 0 ? "+" : ""}${formatCurrency(diff, account.currency, hide)}`}
            </p>
          </div>
          {Math.abs(diff) >= 0.01 && (
            <button
              type="button"
              onClick={() => void handleCreateAdjustment()}
              disabled={saving}
              className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {saving
                ? "Registrando..."
                : `Crear ajuste (${diff > 0 ? "Ingreso" : "Gasto Faltante"})`}
            </button>
          )}
        </div>
      )}

      {feedback && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3.5 py-2.5 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {feedback}
        </div>
      )}
    </div>
  );
}