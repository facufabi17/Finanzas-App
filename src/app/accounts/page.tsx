"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRightLeft,
  Coins,
  CreditCard,
  Edit3,
  FileSpreadsheet,
  HandCoins,
  Landmark,
  Plus,
  RefreshCw,
  Scale,
  Trash2,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { CsvXlsxImporter } from "@/components/accounts/CsvXlsxImporter";
import { BalanceReconciler } from "@/components/accounts/BalanceReconciler";
import {
  computeAccountInvestmentBreakdown,
  computeConsolidatedNetWorth,
  computeHoldingMetrics,
  computePortfolioSummary,
  formatHoldingQuantity,
  formatUnitPrice,
} from "@/lib/finance/investments";
import {
  ACCOUNT_TYPE_LABELS,
  computeAccountBreakdown,
  convertToBase,
  formatCurrency,
  formatDateInput,
  normalizeText,
  round2,
} from "@/lib/utils/format";
import type { Account, AccountType, InvestmentHolding } from "@/types/finance";

export default function AccountsPage() {
  const { data, saveAccount, deleteAccount, saveHolding, deleteHolding, addTransaction, openQuickAdd } = useFinance();
  const [tab, setTab] = useState<"accounts" | "investments" | "reconcile" | "import">("accounts");

  // Formulario crear / editar cuenta
  const [showAccForm, setShowAccForm] = useState(false);
  const [editingAccountId, setEditingAccountId] = useState<string | null>(null);
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<AccountType>("bank");
  const [accCurrency, setAccCurrency] = useState(data.profile.base_currency || "ARS");
  const [accInitial, setAccInitial] = useState("0");
  const [accLimit, setAccLimit] = useState("");
  const [accClosing, setAccClosing] = useState("");
  const [accDue, setAccDue] = useState("");
  const [accColor, setAccColor] = useState("#10b981");
  const [accIncludeNetWorth, setAccIncludeNetWorth] = useState(true);

  // Formulario nueva tenencia de inversión
  const invAccounts = data.accounts.filter((a) => a.account_type === "investment" && !a.is_archived);
  const [holdAccountId, setHoldAccountId] = useState(invAccounts[0]?.id || "");
  const [symbol, setSymbol] = useState("");
  const [assetName, setAssetName] = useState("");
  const [assetType, setAssetType] = useState<InvestmentHolding["asset_type"]>("fci");
  const [quantity, setQuantity] = useState("1");
  const [avgPrice, setAvgPrice] = useState("");
  const [curPrice, setCurPrice] = useState("");
  const [holdCurrency, setHoldCurrency] = useState(invAccounts[0]?.currency || data.profile.base_currency || "ARS");

  // Panel de acción rápida sobre una tenencia (actualizar precio, rescate o renta/cupón)
  const [holdingAction, setHoldingAction] = useState<{
    mode: "price" | "redeem" | "yield";
    holding: InvestmentHolding;
  } | null>(null);
  const [actionPrice, setActionPrice] = useState("");
  const [actionQty, setActionQty] = useState("");
  const [actionAmount, setActionAmount] = useState("");
  const [actionDate, setActionDate] = useState(() => formatDateInput());
  const [actionNotes, setActionNotes] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  const hide = data.profile.hide_amounts;
  const baseCur = data.profile.base_currency;

  // Desglose exacto por cuenta calculado a partir de inicial + ingresos - gastos ± transferencias
  const accountsWithBreakdown = useMemo(
    () =>
      data.accounts.map((acc) => ({
        account: acc,
        breakdown: computeAccountBreakdown(acc, data.transactions),
      })),
    [data.accounts, data.transactions]
  );

  // Patrimonio neto consolidado sin doble conteo (Liquidez + Valor de cartera en holdings)
  const consolidatedNetWorth = useMemo(
    () =>
      computeConsolidatedNetWorth(
        data.accounts,
        data.holdings,
        data.transactions,
        baseCur,
        data.exchangeRates
      ),
    [baseCur, data.accounts, data.exchangeRates, data.holdings, data.transactions]
  );
  const totalNetWorth = consolidatedNetWorth.netWorth;

  const totalReceivables = useMemo(
    () =>
      round2(
        accountsWithBreakdown
          .filter(({ account }) => !account.is_archived && account.account_type === "receivable")
          .reduce((s, { account, breakdown }) => {
            const baseBal = convertToBase(
              breakdown.computedBalance,
              account.currency,
              baseCur,
              data.exchangeRates
            );
            return s + Math.max(0, baseBal);
          }, 0)
      ),
    [accountsWithBreakdown, baseCur, data.exchangeRates]
  );

  // Separa cuentas en 3 secciones claras: Bancos/Billeteras/Otros, Tarjetas de Crédito y Por cobrar / Terceros
  const regularAccounts = useMemo(
    () =>
      accountsWithBreakdown.filter(
        ({ account }) =>
          account.account_type !== "credit_card" && account.account_type !== "receivable"
      ),
    [accountsWithBreakdown]
  );
  const cardAccounts = useMemo(
    () => accountsWithBreakdown.filter(({ account }) => account.account_type === "credit_card"),
    [accountsWithBreakdown]
  );
  const receivableAccounts = useMemo(
    () => accountsWithBreakdown.filter(({ account }) => account.account_type === "receivable"),
    [accountsWithBreakdown]
  );

  const handleAccountTypeChange = (nextType: AccountType) => {
    setAccType(nextType);
    // Al crear una nueva cuenta 'receivable', sugiere excluirla del patrimonio líquido y color propio (editable)
    if (!editingAccountId) {
      if (nextType === "receivable") {
        setAccIncludeNetWorth(false);
        setAccColor("#8b5cf6");
      } else {
        setAccIncludeNetWorth(true);
        if (nextType === "credit_card") setAccColor("#6366f1");
        else if (nextType === "investment") setAccColor("#0ea5e9");
        else setAccColor("#10b981");
      }
    }
  };
  const holdingsSummary = useMemo(
    () => computePortfolioSummary(data.holdings, baseCur, data.exchangeRates),
    [baseCur, data.exchangeRates, data.holdings]
  );

  // Busca categoría "Inversiones" y etiquetas no operativas existentes para no inflar ingresos operativos
  const findInvestmentCategoryId = () =>
    data.categories.find((c) => normalizeText(c.name) === "inversiones")?.id || null;

  const findNonOperatingTagIds = (preferredName: string) => {
    const wanted = [normalizeText(preferredName), "no-operativo"];
    return data.tags
      .filter((t) => wanted.includes(normalizeText(t.name)))
      .map((t) => t.id);
  };

  const openHoldingAction = (mode: "price" | "redeem" | "yield", holding: InvestmentHolding) => {
    setHoldingAction({ mode, holding });
    setActionPrice(String(holding.current_price));
    setActionQty(String(holding.quantity));
    setActionAmount(
      mode === "redeem"
        ? String(round2((Number(holding.quantity) || 0) * (Number(holding.current_price) || 0)))
        : ""
    );
    setActionDate(formatDateInput());
    setActionNotes("");
  };

  const handleConfirmHoldingAction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!holdingAction) return;
    setActionBusy(true);
    try {
      const { mode, holding } = holdingAction;
      if (mode === "price") {
        // Actualización de valor de cuotaparte / precio actual (solo valuación no realizada, sin crear income)
        const nextPrice = Number(actionPrice.replace(",", "."));
        if (Number.isNaN(nextPrice) || nextPrice < 0) return;
        await saveHolding({
          id: holding.id,
          account_id: holding.account_id,
          symbol: holding.symbol,
          asset_name: holding.asset_name,
          asset_type: holding.asset_type,
          quantity: holding.quantity,
          avg_buy_price: holding.avg_buy_price,
          current_price: nextPrice,
          currency: holding.currency,
        });
      } else if (mode === "redeem") {
        // Rescate total o parcial: actualiza o cierra holding y registra solo el resultado realizado
        // para no duplicar el capital que ya forma parte del saldo fondeado en la cuenta broker.
        const redeemQty = Number(actionQty.replace(",", "."));
        const unitPrice = Number(actionPrice.replace(",", ".")) || holding.current_price;
        if (!redeemQty || redeemQty <= 0 || redeemQty > holding.quantity + 1e-6) return;
        const proceeds =
          Number(actionAmount.replace(",", ".")) > 0
            ? round2(Number(actionAmount.replace(",", ".")))
            : round2(redeemQty * unitPrice);
        if (proceeds <= 0) return;

        const costBasisRedeemed = round2(redeemQty * (Number(holding.avg_buy_price) || 0));
        const realizedPnl = round2(proceeds - costBasisRedeemed);
        const remainingQty = Math.max(0, Number((holding.quantity - redeemQty).toFixed(6)));
        const isFull = remainingQty <= 1e-6;

        if (isFull) {
          await deleteHolding(holding.id);
        } else {
          await saveHolding({
            id: holding.id,
            account_id: holding.account_id,
            symbol: holding.symbol,
            asset_name: holding.asset_name,
            asset_type: holding.asset_type,
            quantity: remainingQty,
            avg_buy_price: holding.avg_buy_price,
            current_price: unitPrice,
            currency: holding.currency,
          });
        }

        // Al reducir quantity, el capital (costBasisRedeemed) vuelve automáticamente a Liquidez.
        // Solo registramos en la cuenta la ganancia o pérdida realizada para que el saldo cuadre al centavo.
        if (Math.abs(realizedPnl) >= 0.01) {
          await addTransaction({
            account_id: holding.account_id,
            to_account_id: null,
            category_id: findInvestmentCategoryId(),
            subcategory_id: null,
            amount: Math.abs(realizedPnl),
            currency: holding.currency,
            exchange_rate_to_base: 1,
            type: realizedPnl > 0 ? "income" : "expense",
            description: `Resultado rescate ${isFull ? "total" : "parcial"} ${holding.symbol} (${formatHoldingQuantity(redeemQty)} u.)`,
            merchant: holding.symbol,
            notes:
              actionNotes.trim() ||
              `Rescate por ${proceeds} ${holding.currency} (costo ${costBasisRedeemed}, resultado ${realizedPnl >= 0 ? "+" : ""}${realizedPnl})`,
            transaction_date: new Date(`${actionDate}T12:00:00`).toISOString(),
            status: "posted",
            linked_transaction_id: null,
            source: "manual",
            external_ref: null,
            tag_ids: findNonOperatingTagIds("rescate-fci"),
            applyRules: false,
          });
        }
      } else if (mode === "yield") {
        // Renta / cupón explícito: separado del flujo de caja operativo mediante categoría Inversiones
        const yieldAmount = round2(Number(actionAmount.replace(",", ".")));
        if (!yieldAmount || yieldAmount <= 0) return;
        await addTransaction({
          account_id: holding.account_id,
          to_account_id: null,
          category_id: findInvestmentCategoryId(),
          subcategory_id: null,
          amount: yieldAmount,
          currency: holding.currency,
          exchange_rate_to_base: 1,
          type: "income",
          description: `Renta / Cupón ${holding.symbol}`,
          merchant: holding.symbol,
          notes:
            actionNotes.trim() || "Renta o cupón explícito (excluido del ingreso operativo mensual)",
          transaction_date: new Date(`${actionDate}T12:00:00`).toISOString(),
          status: "posted",
          linked_transaction_id: null,
          source: "manual",
          external_ref: null,
          tag_ids: findNonOperatingTagIds("renta-inversion"),
          applyRules: false,
        });
      }
      setHoldingAction(null);
    } finally {
      setActionBusy(false);
    }
  };

  const startCreateAccount = () => {
    setEditingAccountId(null);
    setAccName("");
    setAccType("bank");
    setAccCurrency(data.profile.base_currency || "ARS");
    setAccInitial("0");
    setAccLimit("");
    setAccClosing("");
    setAccDue("");
    setAccColor("#10b981");
    setAccIncludeNetWorth(true);
    setTab("accounts");
    setShowAccForm(true);
  };

  const startEditAccount = (acc: Account) => {
    setEditingAccountId(acc.id);
    setAccName(acc.name);
    setAccType(acc.account_type);
    setAccCurrency(acc.currency);
    setAccInitial(String(acc.initial_balance));
    setAccLimit(acc.credit_limit != null ? String(acc.credit_limit) : "");
    setAccClosing(acc.closing_day != null ? String(acc.closing_day) : "");
    setAccDue(acc.due_day != null ? String(acc.due_day) : "");
    setAccColor(acc.color);
    setAccIncludeNetWorth(acc.include_in_net_worth);
    setShowAccForm(true);
  };

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accName.trim()) return;
    await saveAccount({
      ...(editingAccountId ? { id: editingAccountId } : {}),
      name: accName.trim(),
      account_type: accType,
      currency: accCurrency.toUpperCase(),
      initial_balance: round2(Number(accInitial.replace(",", ".")) || 0),
      credit_limit: accType === "credit_card" && accLimit ? Number(accLimit) : null,
      closing_day: accType === "credit_card" && accClosing ? Number(accClosing) : null,
      due_day: accType === "credit_card" && accDue ? Number(accDue) : null,
      color: accColor,
      icon:
        accType === "credit_card"
          ? "credit-card"
          : accType === "investment"
            ? "trending-up"
            : accType === "receivable"
              ? "hand-coins"
              : "wallet",
      is_archived: false,
      include_in_net_worth: accIncludeNetWorth,
    });
    setShowAccForm(false);
    setEditingAccountId(null);
  };

  const handleSaveHolding = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetAcc = holdAccountId || invAccounts[0]?.id;
    if (!targetAcc || !symbol.trim()) return;
    await saveHolding({
      account_id: targetAcc,
      symbol: symbol.toUpperCase().trim(),
      asset_name: assetName.trim() || symbol.toUpperCase().trim(),
      asset_type: assetType,
      quantity: Number(quantity.replace(",", ".")) || 0,
      avg_buy_price: Number(avgPrice.replace(",", ".")) || 0,
      current_price: Number(curPrice.replace(",", ".")) || Number(avgPrice.replace(",", ".")) || 0,
      currency: holdCurrency.toUpperCase(),
    });
    setSymbol("");
    setAssetName("");
    setAvgPrice("");
    setCurPrice("");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Cuentas e Inversiones</h1>
          <p className="text-xs text-slate-400">
            Cuentas ilimitadas · Patrimonio consolidado exacto:{" "}
            <strong className="text-emerald-400">{formatCurrency(totalNetWorth, baseCur, hide)}</strong>
            {consolidatedNetWorth.investmentPortfolioTotal > 0 && (
              <>
                {" "}· Liquidez:{" "}
                <strong className="text-slate-200">{formatCurrency(consolidatedNetWorth.liquidNetWorth, baseCur, hide)}</strong>
                {" "}· Cartera:{" "}
                <strong className="text-sky-400">{formatCurrency(consolidatedNetWorth.investmentPortfolioTotal, baseCur, hide)}</strong>
              </>
            )}
            {receivableAccounts.length > 0 && (
              <>
                {" "}· Por cobrar a terceros:{" "}
                <strong className="text-violet-400">{formatCurrency(totalReceivables, baseCur, hide)}</strong>
              </>
            )}
          </p>
        </div>
        <button
          onClick={startCreateAccount}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
        >
          <Plus className="h-4 w-4" /> Nueva cuenta
        </button>
      </div>

      {/* Pestañas */}
      <div className="inline-flex rounded-xl bg-slate-100 dark:bg-slate-900 p-1 text-xs">
        <button
          onClick={() => setTab("accounts")}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold ${tab === "accounts" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
        >
          <Wallet className="h-3.5 w-3.5" /> Cuentas ({data.accounts.length})
        </button>
        <button
          onClick={() => setTab("investments")}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold ${tab === "investments" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
        >
          <TrendingUp className="h-3.5 w-3.5" /> Inversiones ({data.holdings.length})
        </button>
        <button
          onClick={() => setTab("reconcile")}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold ${tab === "reconcile" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
        >
          <Scale className="h-3.5 w-3.5" /> Conciliar saldos
        </button>
        <button
          onClick={() => setTab("import")}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold ${tab === "import" ? "bg-emerald-500 text-slate-950" : "text-slate-400"}`}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" /> Importar CSV / Excel
        </button>
      </div>

      {tab === "accounts" && (
        <div className="space-y-5">
          {showAccForm && (
            <form onSubmit={handleSaveAccount} className="fp-card p-5 space-y-4">
              <h3 className="font-semibold text-sm">
                {editingAccountId ? "Editar cuenta" : "Crear nueva cuenta"}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">Nombre</label>
                  <input
                    required
                    value={accName}
                    onChange={(e) => setAccName(e.target.value)}
                    placeholder={
                      accType === "receivable"
                        ? "Ej. Por cobrar - Mamá, Por cobrar - Edu..."
                        : "Ej. Banco Galicia, Mercado Pago..."
                    }
                    className="fp-input w-full"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Tipo</label>
                  <select value={accType} onChange={(e) => handleAccountTypeChange(e.target.value as AccountType)} className="fp-input w-full">
                    {Object.entries(ACCOUNT_TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>{v}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Moneda</label>
                  <select value={accCurrency} onChange={(e) => setAccCurrency(e.target.value)} className="fp-input w-full">
                    <option value="ARS">ARS</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="MXN">MXN</option>
                    <option value="CLP">CLP</option>
                    <option value="UYU">UYU</option>
                    <option value="USDT">USDT</option>
                  </select>
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">
                    Saldo inicial{" "}
                    {accType === "credit_card"
                      ? "(negativo si debías resumen)"
                      : accType === "receivable"
                        ? "(positivo si ya te debían dinero)"
                        : ""}
                  </label>
                  <input type="number" step="any" value={accInitial} onChange={(e) => setAccInitial(e.target.value)} className="fp-input w-full" />
                </div>
                {accType === "credit_card" && (
                  <>
                    <div>
                      <label className="text-slate-400 block mb-1">Límite de crédito</label>
                      <input type="number" value={accLimit} onChange={(e) => setAccLimit(e.target.value)} placeholder="1000000" className="fp-input w-full" />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Día de cierre</label>
                      <input type="number" min={1} max={31} value={accClosing} onChange={(e) => setAccClosing(e.target.value)} placeholder="24" className="fp-input w-full" />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Día de vencimiento</label>
                      <input type="number" min={1} max={31} value={accDue} onChange={(e) => setAccDue(e.target.value)} placeholder="6" className="fp-input w-full" />
                    </div>
                  </>
                )}
                <div>
                  <label className="text-slate-400 block mb-1">Color</label>
                  <input type="color" value={accColor} onChange={(e) => setAccColor(e.target.value)} className="h-10 w-full rounded-xl bg-transparent cursor-pointer" />
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer sm:col-span-2 items-end pb-2">
                  <input
                    type="checkbox"
                    checked={accIncludeNetWorth}
                    onChange={(e) => setAccIncludeNetWorth(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  Incluir esta cuenta en el patrimonio neto total
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAccForm(false);
                    setEditingAccountId(null);
                  }}
                  className="rounded-xl border border-slate-700 px-4 py-2 text-xs"
                >
                  Cancelar
                </button>
                <button type="submit" className="rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950">
                  {editingAccountId ? "Guardar cambios" : "Guardar cuenta"}
                </button>
              </div>
            </form>
          )}

          {(
            [
              {
                key: "regular",
                title: "Bancos, Billeteras, Efectivo e Inversiones",
                subtitle: "Cuentas propias de liquidez y ahorro",
                items: regularAccounts,
              },
              {
                key: "cards",
                title: "Tarjetas de Crédito",
                subtitle: "Consumos financiados y pagos de resumen",
                items: cardAccounts,
              },
              {
                key: "receivables",
                title: "Por cobrar / Terceros",
                subtitle:
                  "Gastos pagados por familiares o terceros (transferencias que no inflan tus ingresos ni gastos)",
                items: receivableAccounts,
              },
            ] as const
          )
            .filter((section) => section.items.length > 0)
            .map((section) => (
              <section key={section.key} className="space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <div>
                    <h2 className="text-sm font-bold flex items-center gap-2">
                      {section.key === "receivables" && (
                        <HandCoins className="h-4 w-4 text-violet-400" />
                      )}
                      {section.key === "cards" && (
                        <CreditCard className="h-4 w-4 text-indigo-400" />
                      )}
                      {section.title} ({section.items.length})
                    </h2>
                    <p className="text-[11px] text-slate-400">{section.subtitle}</p>
                  </div>
                  {section.key === "receivables" && (
                    <span className="text-xs font-semibold text-violet-300 bg-violet-500/15 border border-violet-500/30 rounded-full px-3 py-1 self-start">
                      Total pendiente por cobrar: {formatCurrency(totalReceivables, baseCur, hide)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {section.items.map(({ account: acc, breakdown }) => {
                    const isCard = acc.account_type === "credit_card";
                    const isReceivable = acc.account_type === "receivable";
                    const isInvestment = acc.account_type === "investment";
                    const balance = breakdown.computedBalance;
                    const invBreakdown = isInvestment
                      ? computeAccountInvestmentBreakdown(acc, balance, data.holdings, data.exchangeRates)
                      : null;
                    const usedCredit = isCard ? Math.max(0, -balance) : 0;
                    const creditPct =
                      isCard && acc.credit_limit
                        ? Math.min(100, Math.round((usedCredit / acc.credit_limit) * 100))
                        : 0;

                    return (
                      <div key={acc.id} className="fp-card p-5 space-y-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className="h-10 w-10 rounded-xl flex items-center justify-center text-white shrink-0"
                              style={{ backgroundColor: acc.color }}
                            >
                              {isCard ? (
                                <CreditCard className="h-5 w-5" />
                              ) : isReceivable ? (
                                <HandCoins className="h-5 w-5" />
                              ) : (
                                <Landmark className="h-5 w-5" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <p className="font-bold text-sm truncate">{acc.name}</p>
                              <p className="text-xs text-slate-400">
                                {ACCOUNT_TYPE_LABELS[acc.account_type]} · {acc.currency}
                                {!acc.include_in_net_worth && " · Fuera de patrimonio"}
                              </p>
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              onClick={() => startEditAccount(acc)}
                              className="text-slate-400 hover:text-emerald-400 p-1"
                              title="Editar cuenta y saldo inicial"
                            >
                              <Edit3 className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => void deleteAccount(acc.id)}
                              className="text-slate-500 hover:text-rose-400 p-1"
                              title="Eliminar cuenta"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>

                        {invBreakdown ? (
                          <div className="grid grid-cols-3 gap-2">
                            <div className="rounded-xl bg-slate-100/70 dark:bg-slate-900/70 border border-slate-800/70 p-2.5">
                              <p className="text-[10px] text-slate-400">Liquidez</p>
                              <p className="text-sm font-bold text-slate-100 mt-0.5 tabular-nums">
                                {formatCurrency(invBreakdown.cashBalance, acc.currency, hide)}
                              </p>
                            </div>
                            <div className="rounded-xl bg-sky-500/10 border border-sky-500/25 p-2.5">
                              <p className="text-[10px] text-sky-300/90">
                                Cartera ({invBreakdown.holdingsCount})
                              </p>
                              <p className="text-sm font-bold text-sky-300 mt-0.5 tabular-nums">
                                {formatCurrency(invBreakdown.holdingsValue, acc.currency, hide)}
                              </p>
                            </div>
                            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 p-2.5">
                              <p className="text-[10px] text-emerald-300/90">Total real</p>
                              <p className="text-sm font-extrabold text-emerald-400 mt-0.5 tabular-nums">
                                {formatCurrency(invBreakdown.totalValue, acc.currency, hide)}
                              </p>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-end justify-between gap-2">
                            <div>
                              <p className="text-xs text-slate-400">
                                {isCard
                                  ? "Saldo / Resumen actual"
                                  : isReceivable
                                    ? "Saldo pendiente por cobrar"
                                    : "Saldo actual exacto"}
                              </p>
                              <p
                                className={`text-2xl font-extrabold ${
                                  isReceivable
                                    ? balance > 0
                                      ? "text-violet-400"
                                      : balance < 0
                                        ? "text-amber-400"
                                        : "text-emerald-400"
                                    : balance < 0
                                      ? "text-rose-400"
                                      : ""
                                }`}
                              >
                                {formatCurrency(balance, acc.currency, hide)}
                              </p>
                            </div>
                            {isReceivable && (
                              <span
                                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold border ${
                                  balance > 0
                                    ? "bg-violet-500/15 text-violet-300 border-violet-500/30"
                                    : balance < 0
                                      ? "bg-amber-500/15 text-amber-300 border-amber-500/30"
                                      : "bg-emerald-500/15 text-emerald-300 border-emerald-500/30"
                                }`}
                              >
                                {balance > 0 ? "Me deben" : balance < 0 ? "Le debo" : "Saldado"}
                              </span>
                            )}
                          </div>
                        )}

                        {/* Desglose verificable del saldo */}
                        <div className="rounded-xl bg-slate-100/70 dark:bg-slate-900/60 p-3 text-[11px] space-y-1">
                          <div className="flex justify-between text-slate-400">
                            <span>Saldo inicial</span>
                            <span className="font-medium text-slate-200">
                              {formatCurrency(breakdown.initial, acc.currency, hide)}
                            </span>
                          </div>
                          {!isReceivable && (
                            <>
                              <div className="flex justify-between text-slate-400">
                                <span>Ingresos</span>
                                <span className="font-medium text-emerald-400">
                                  +{formatCurrency(breakdown.income, acc.currency, hide)}
                                </span>
                              </div>
                              <div className="flex justify-between text-slate-400">
                                <span>Gastos</span>
                                <span className="font-medium text-rose-400">
                                  -{formatCurrency(breakdown.expense, acc.currency, hide)}
                                </span>
                              </div>
                            </>
                          )}
                          <div className="flex justify-between text-slate-400">
                            <span>{isReceivable ? "Pagado por tercero (entradas)" : "Transferencias (neto)"}</span>
                            <span
                              className={`font-medium ${
                                isReceivable
                                  ? "text-violet-400"
                                  : breakdown.netTransfers >= 0
                                    ? "text-sky-400"
                                    : "text-amber-400"
                              }`}
                            >
                              {isReceivable
                                ? `+${formatCurrency(breakdown.transferIn, acc.currency, hide)}`
                                : `${breakdown.netTransfers >= 0 ? "+" : ""}${formatCurrency(breakdown.netTransfers, acc.currency, hide)}`}
                            </span>
                          </div>
                          {isReceivable && (
                            <div className="flex justify-between text-slate-400">
                              <span>Devuelto / cobrado (salidas)</span>
                              <span className="font-medium text-emerald-400">
                                -{formatCurrency(breakdown.transferOut, acc.currency, hide)}
                              </span>
                            </div>
                          )}
                          <p className="text-[10px] text-slate-500 pt-1 border-t border-slate-800/80 flex justify-between">
                            <span>{breakdown.txCount} movimientos contabilizados</span>
                            <Link
                              href={`/transactions?account=${acc.id}`}
                              className="text-emerald-400 hover:underline"
                            >
                              Ver detalle →
                            </Link>
                          </p>
                        </div>

                        {isCard && acc.credit_limit && (
                          <div className="space-y-1.5 text-xs">
                            <div className="flex justify-between text-slate-400">
                              <span>Utilización ({creditPct}%)</span>
                              <span>Límite: {formatCurrency(acc.credit_limit, acc.currency, hide)}</span>
                            </div>
                            <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                              <div
                                className={`h-full rounded-full ${creditPct > 75 ? "bg-rose-500" : "bg-indigo-500"}`}
                                style={{ width: `${creditPct}%` }}
                              />
                            </div>
                            {(acc.closing_day || acc.due_day) && (
                              <p className="text-[11px] text-slate-400">
                                Cierre día {acc.closing_day || "—"} · Vencimiento día {acc.due_day || "—"}
                              </p>
                            )}
                          </div>
                        )}

                        <div className="flex gap-2 pt-2 border-t border-slate-200 dark:border-slate-800/80">
                          {isReceivable ? (
                            <>
                              <button
                                onClick={() =>
                                  openQuickAdd({
                                    type: "transfer",
                                    to_account_id: acc.id,
                                    description: `Gasto por cuenta de ${acc.name}`,
                                  })
                                }
                                className="flex-1 rounded-xl bg-violet-500/15 border border-violet-500/30 py-2 text-xs font-semibold text-violet-300 hover:bg-violet-500 hover:text-white transition"
                              >
                                + Pagué por tercero
                              </button>
                              {balance > 0 && (
                                <button
                                  onClick={() =>
                                    openQuickAdd({
                                      type: "transfer",
                                      account_id: acc.id,
                                      amount: balance,
                                      description: `Reembolso ${acc.name}`,
                                    })
                                  }
                                  className="flex-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500 hover:text-slate-950 transition"
                                >
                                  Registrar devolución
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              <button
                                onClick={() => openQuickAdd({ account_id: acc.id, type: "expense" })}
                                className="flex-1 rounded-xl bg-slate-100 dark:bg-slate-800 py-2 text-xs font-semibold hover:bg-emerald-500/20 hover:text-emerald-400 transition"
                              >
                                + Movimiento
                              </button>
                              {isInvestment && (
                                <button
                                  onClick={() =>
                                    openQuickAdd({
                                      type: "transfer",
                                      account_id: acc.id,
                                      description: `Retiro desde ${acc.name}`,
                                    })
                                  }
                                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-xl bg-sky-500/15 border border-sky-500/30 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500 hover:text-slate-950 transition"
                                  title="Registrar transferencia interna hacia tu banco (sin afectar ingresos ni gastos)"
                                >
                                  <ArrowRightLeft className="h-3.5 w-3.5" /> Retirar a banco
                                </button>
                              )}
                              {isCard && usedCredit > 0 && (
                                <button
                                  onClick={() =>
                                    openQuickAdd({
                                      type: "transfer",
                                      to_account_id: acc.id,
                                      amount: usedCredit,
                                      description: `Pago resumen ${acc.name}`,
                                    })
                                  }
                                  className="flex-1 rounded-xl bg-indigo-500/20 border border-indigo-500/30 py-2 text-xs font-semibold text-indigo-300 hover:bg-indigo-500 hover:text-white transition"
                                >
                                  Pagar resumen
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
        </div>
      )}

      {tab === "investments" && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="fp-card p-4">
              <p className="text-xs text-slate-400">Valor de cartera ({baseCur})</p>
              <p className="text-xl font-bold mt-1 text-sky-400">{formatCurrency(holdingsSummary.totalValue, baseCur, hide)}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">Tenencias valuadas sin truncar decimales</p>
            </div>
            <div className="fp-card p-4">
              <p className="text-xs text-slate-400">Liquidez en brokers ({baseCur})</p>
              <p className="text-xl font-bold mt-1">{formatCurrency(consolidatedNetWorth.investmentCashTotal, baseCur, hide)}</p>
              <p className="text-[11px] text-slate-500 mt-0.5">Efectivo disponible no invertido</p>
            </div>
            <div className="fp-card p-4">
              <p className="text-xs text-slate-400">Costo invertido</p>
              <p className="text-xl font-bold mt-1">{formatCurrency(holdingsSummary.totalCost, baseCur, hide)}</p>
            </div>
            <div className="fp-card p-4">
              <p className="text-xs text-slate-400">Resultado no realizado</p>
              <p className={`text-xl font-bold mt-1 ${holdingsSummary.unrealizedPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                {holdingsSummary.unrealizedPnl >= 0 ? "+" : ""}
                {formatCurrency(holdingsSummary.unrealizedPnl, baseCur, hide)} ({holdingsSummary.unrealizedPnlPct.toFixed(2)}%)
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveHolding} className="fp-card p-4 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-9 gap-2.5 text-xs items-end">
            <div className="col-span-2">
              <label className="text-slate-400 block mb-1">Cuenta inversión</label>
              <select
                value={holdAccountId || invAccounts[0]?.id || ""}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setHoldAccountId(nextId);
                  const found = invAccounts.find((a) => a.id === nextId);
                  if (found) setHoldCurrency(found.currency);
                }}
                className="fp-input w-full"
              >
                {invAccounts.map((a) => <option key={a.id} value={a.id}>{a.name} ({a.currency})</option>)}
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Ticker</label>
              <input required value={symbol} onChange={(e) => setSymbol(e.target.value)} placeholder="PRCPPEB / SPY" className="fp-input w-full" />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Tipo</label>
              <select value={assetType} onChange={(e) => setAssetType(e.target.value as InvestmentHolding["asset_type"])} className="fp-input w-full">
                <option value="fci">FCI</option>
                <option value="cedear">CEDEAR</option>
                <option value="stock">Acción</option>
                <option value="etf">ETF</option>
                <option value="bond">Bono</option>
                <option value="crypto">Cripto</option>
                <option value="plazo_fijo">Plazo Fijo</option>
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Moneda</label>
              <select value={holdCurrency} onChange={(e) => setHoldCurrency(e.target.value)} className="fp-input w-full">
                <option value="ARS">ARS</option>
                <option value="USD">USD</option>
                <option value="USDT">USDT</option>
              </select>
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Cantidad</label>
              <input type="number" step="any" value={quantity} onChange={(e) => setQuantity(e.target.value)} className="fp-input w-full" />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">PPC ({holdCurrency})</label>
              <input type="number" step="any" value={avgPrice} onChange={(e) => setAvgPrice(e.target.value)} placeholder="27.3456" className="fp-input w-full" />
            </div>
            <div>
              <label className="text-slate-400 block mb-1">Precio hoy</label>
              <input type="number" step="any" value={curPrice} onChange={(e) => setCurPrice(e.target.value)} placeholder="28.1234" className="fp-input w-full" />
            </div>
            <button type="submit" className="rounded-xl bg-emerald-500 py-2.5 font-bold text-slate-950 hover:bg-emerald-400">
              Agregar
            </button>
          </form>

          {holdingAction && (
            <form onSubmit={handleConfirmHoldingAction} className="fp-card p-4 border-sky-500/40 bg-sky-500/5 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm text-sky-300">
                    {holdingAction.mode === "price"
                      ? `Actualizar valor de cuotaparte / precio — ${holdingAction.holding.symbol}`
                      : holdingAction.mode === "redeem"
                        ? `Registrar rescate — ${holdingAction.holding.symbol}`
                        : `Registrar renta / cupón — ${holdingAction.holding.symbol}`}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {holdingAction.mode === "price"
                      ? "Actualiza la ganancia/pérdida no realizada sin crear ningún ingreso en efectivo."
                      : holdingAction.mode === "redeem"
                        ? "Descuenta cuotapartes (o cierra el holding) y acredita la liquidez en la cuenta de inversión sin inflar tus ingresos operativos."
                        : "Acredita la renta o cupón en la cuenta de inversión separado del flujo de caja operativo mensual."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHoldingAction(null)}
                  className="rounded-lg border border-slate-700 px-2.5 py-1 text-slate-300 hover:bg-slate-800"
                >
                  Cerrar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {holdingAction.mode === "price" && (
                  <div>
                    <label className="text-slate-400 block mb-1">
                      Nuevo precio unitario ({holdingAction.holding.currency})
                    </label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={actionPrice}
                      onChange={(e) => setActionPrice(e.target.value)}
                      className="fp-input w-full"
                    />
                  </div>
                )}

                {holdingAction.mode === "redeem" && (
                  <>
                    <div>
                      <label className="text-slate-400 block mb-1">
                        Cuotapartes a rescatar (disp: {formatHoldingQuantity(holdingAction.holding.quantity)})
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          step="any"
                          required
                          value={actionQty}
                          onChange={(e) => {
                            const val = e.target.value;
                            setActionQty(val);
                            const q = Number(val.replace(",", ".")) || 0;
                            const p = Number(actionPrice.replace(",", ".")) || holdingAction.holding.current_price;
                            setActionAmount(String(round2(q * p)));
                          }}
                          className="fp-input w-full"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const full = holdingAction.holding.quantity;
                            const p = Number(actionPrice.replace(",", ".")) || holdingAction.holding.current_price;
                            setActionQty(String(full));
                            setActionAmount(String(round2(full * p)));
                          }}
                          className="rounded-xl bg-slate-800 px-2.5 text-[11px] text-sky-300 hover:bg-slate-700 shrink-0"
                        >
                          Total
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Precio unitario ({holdingAction.holding.currency})</label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={actionPrice}
                        onChange={(e) => {
                          const val = e.target.value;
                          setActionPrice(val);
                          const q = Number(actionQty.replace(",", ".")) || 0;
                          const p = Number(val.replace(",", ".")) || 0;
                          setActionAmount(String(round2(q * p)));
                        }}
                        className="fp-input w-full"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Efectivo acreditado ({holdingAction.holding.currency})</label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={actionAmount}
                        onChange={(e) => setActionAmount(e.target.value)}
                        className="fp-input w-full"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Fecha</label>
                      <input type="date" value={actionDate} onChange={(e) => setActionDate(e.target.value)} className="fp-input w-full" />
                    </div>
                  </>
                )}

                {holdingAction.mode === "yield" && (
                  <>
                    <div>
                      <label className="text-slate-400 block mb-1">Monto cobrado ({holdingAction.holding.currency})</label>
                      <input
                        type="number"
                        step="any"
                        required
                        value={actionAmount}
                        onChange={(e) => setActionAmount(e.target.value)}
                        placeholder="0.00"
                        className="fp-input w-full"
                      />
                    </div>
                    <div>
                      <label className="text-slate-400 block mb-1">Fecha</label>
                      <input type="date" value={actionDate} onChange={(e) => setActionDate(e.target.value)} className="fp-input w-full" />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="text-slate-400 block mb-1">Notas (opcional)</label>
                      <input
                        value={actionNotes}
                        onChange={(e) => setActionNotes(e.target.value)}
                        placeholder="Ej. Cupón semestral / dividendo / renta FCI"
                        className="fp-input w-full"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setHoldingAction(null)}
                  className="rounded-xl border border-slate-700 px-3.5 py-1.5"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="rounded-xl bg-sky-500 px-4 py-1.5 font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  {actionBusy ? "Guardando..." : "Confirmar"}
                </button>
              </div>
            </form>
          )}

          <div className="fp-card overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-900/70 text-slate-400">
                <tr>
                  <th className="px-4 py-3">Activo</th>
                  <th className="px-4 py-3">Tipo</th>
                  <th className="px-4 py-3 text-right">Cantidad</th>
                  <th className="px-4 py-3 text-right">PPC</th>
                  <th className="px-4 py-3 text-right">Precio actual</th>
                  <th className="px-4 py-3 text-right">Valor total</th>
                  <th className="px-4 py-3 text-right">P&L</th>
                  <th className="px-4 py-3 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {data.holdings.map((h) => {
                  const m = computeHoldingMetrics(h);
                  return (
                    <tr key={h.id}>
                      <td className="px-4 py-3 font-semibold">
                        {h.symbol}{" "}
                        <span className="font-normal text-slate-400">{h.asset_name}</span>
                      </td>
                      <td className="px-4 py-3 uppercase text-slate-400">{h.asset_type}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatHoldingQuantity(m.quantity)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatUnitPrice(m.avgBuyPrice, h.currency, h.asset_type, hide)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {formatUnitPrice(m.currentPrice, h.currency, h.asset_type, hide)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold tabular-nums">
                        {formatCurrency(m.marketValue, h.currency, hide)}
                      </td>
                      <td className={`px-4 py-3 text-right font-semibold tabular-nums ${m.unrealizedPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                        <div>
                          {m.unrealizedPnl >= 0 ? "+" : ""}
                          {formatCurrency(m.unrealizedPnl, h.currency, hide)}
                        </div>
                        <div className="text-[10px] opacity-80">
                          {m.unrealizedPnl >= 0 ? "+" : ""}
                          {m.unrealizedPnlPct.toFixed(2)}%
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openHoldingAction("price", h)}
                            className="rounded-lg bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-sky-500/20 hover:text-sky-300 inline-flex items-center gap-1"
                            title="Actualizar valor de cuotaparte / precio actual (sin crear ingreso)"
                          >
                            <RefreshCw className="h-3 w-3" /> Precio
                          </button>
                          <button
                            type="button"
                            onClick={() => openHoldingAction("redeem", h)}
                            className="rounded-lg bg-slate-800 px-2 py-1 text-[11px] text-amber-300 hover:bg-amber-500/20 inline-flex items-center gap-1"
                            title="Registrar rescate parcial o total hacia liquidez del broker"
                          >
                            Rescatar
                          </button>
                          <button
                            type="button"
                            onClick={() => openHoldingAction("yield", h)}
                            className="rounded-lg bg-slate-800 px-2 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/20 inline-flex items-center gap-1"
                            title="Registrar renta o cupón separado del ingreso operativo"
                          >
                            <Coins className="h-3 w-3" /> Renta
                          </button>
                          <button
                            type="button"
                            onClick={() => void deleteHolding(h.id)}
                            className="text-slate-500 hover:text-rose-400 p-1"
                            title="Eliminar tenencia"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "reconcile" && <BalanceReconciler />}
      {tab === "import" && <CsvXlsxImporter />}
    </div>
  );
}