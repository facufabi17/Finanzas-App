import type {
  Account,
  Category,
  Debt,
  ExchangeRate,
  InvestmentHolding,
  Tag,
  Transaction,
} from "@/types/finance";
import {
  computeAccountBreakdown,
  convertToBase,
  formatLocalMonthKey,
  round2,
} from "@/lib/utils/format";
import {
  computeHoldingMetrics,
  isNonOperatingInvestmentIncome,
} from "@/lib/finance/investments";

// 1. Patrimonio Neto Consolidado (Activos vs Pasivos) con tipo de cambio personalizable
export interface NetWorthSnapshot {
  liquidAssets: number;
  investmentCashAssets: number; // Efectivo disponible no invertido en cuentas de inversión
  investmentAssets: number; // Valor de cartera en holdings (sin duplicar liquidez)
  receivableAssets: number; // Dinero prestado a terceros (lent)
  totalAssets: number;
  creditCardLiabilities: number;
  negativeAccountLiabilities: number;
  debtLiabilities: number; // Deudas/préstamos por pagar (borrowed)
  totalLiabilities: number;
  netWorthBase: number;
  netWorthUsd: number;
  usdRateUsed: number;
}

export function computeNetWorthSnapshot(
  accounts: Account[],
  holdings: InvestmentHolding[],
  debts: Debt[],
  transactions: Transaction[],
  baseCurrency: string,
  rates: ExchangeRate[],
  customUsdRate?: number
): NetWorthSnapshot {
  const effectiveRates: ExchangeRate[] =
    customUsdRate && customUsdRate > 0
      ? [
          {
            id: "custom-usd",
            user_id: "local",
            from_currency: "USD",
            to_currency: baseCurrency,
            rate: customUsdRate,
            source: "manual",
            updated_at: new Date().toISOString(),
          },
          ...rates.filter(
            (r) =>
              !(
                r.from_currency.toUpperCase() === "USD" &&
                r.to_currency.toUpperCase() === baseCurrency.toUpperCase()
              )
          ),
        ]
      : rates;

  const usdRateRow = effectiveRates.find(
    (r) =>
      r.from_currency.toUpperCase() === "USD" &&
      r.to_currency.toUpperCase() === baseCurrency.toUpperCase()
  );
  const usdRateUsed =
    baseCurrency.toUpperCase() === "USD" ? 1 : usdRateRow?.rate || 1200;

  let liquidAssets = 0;
  let investmentCashAssets = 0;
  let investmentAssets = 0;
  let receivableAssets = 0;
  let creditCardLiabilities = 0;
  let negativeAccountLiabilities = 0;
  let debtLiabilities = 0;

  const activeAccounts = accounts.filter((a) => !a.is_archived && a.include_in_net_worth);

  for (const acc of activeAccounts) {
    const bal = computeAccountBreakdown(acc, transactions).computedBalance;
    const balBase = convertToBase(bal, acc.currency, baseCurrency, effectiveRates);

    if (acc.account_type === "credit_card") {
      if (balBase < 0) creditCardLiabilities += Math.abs(balBase);
      else liquidAssets += balBase; // Saldo a favor en tarjeta
    } else if (acc.account_type === "investment") {
      // Separación estricta sin doble conteo:
      // - El saldo de la cuenta refleja únicamente la liquidez disponible (no invertida).
      // - El valor de cartera proviene exclusivamente de los holdings asociados.
      if (balBase >= 0) {
        liquidAssets += balBase;
        investmentCashAssets += balBase;
      } else {
        negativeAccountLiabilities += Math.abs(balBase);
      }

      const accHoldings = holdings.filter((h) => h.account_id === acc.id);
      const holdingsVal = accHoldings.reduce(
        (s, h) =>
          s +
          convertToBase(
            computeHoldingMetrics(h).rawMarketValue,
            h.currency,
            baseCurrency,
            effectiveRates
          ),
        0
      );
      investmentAssets += holdingsVal;
    } else if (acc.account_type === "receivable") {
      // Cuentas por cobrar a terceros: saldo positivo = activo por cobrar; negativo = saldo a favor del tercero
      if (balBase >= 0) receivableAssets += balBase;
      else debtLiabilities += Math.abs(balBase);
    } else if (balBase >= 0) {
      liquidAssets += balBase;
    } else {
      negativeAccountLiabilities += Math.abs(balBase);
    }
  }

  for (const d of debts) {
    if (d.status !== "active") continue;
    const amtBase = convertToBase(d.remaining_amount, d.currency, baseCurrency, effectiveRates);
    if (d.direction === "lent") receivableAssets += amtBase;
    else debtLiabilities += amtBase;
  }

  const totalAssets = round2(liquidAssets + investmentAssets + receivableAssets);
  const totalLiabilities = round2(
    creditCardLiabilities + negativeAccountLiabilities + debtLiabilities
  );
  const netWorthBase = round2(totalAssets - totalLiabilities);
  const netWorthUsd = usdRateUsed > 0 ? round2(netWorthBase / usdRateUsed) : 0;

  return {
    liquidAssets: round2(liquidAssets),
    investmentCashAssets: round2(investmentCashAssets),
    investmentAssets: round2(investmentAssets),
    receivableAssets: round2(receivableAssets),
    totalAssets,
    creditCardLiabilities: round2(creditCardLiabilities),
    negativeAccountLiabilities: round2(negativeAccountLiabilities),
    debtLiabilities: round2(debtLiabilities),
    totalLiabilities,
    netWorthBase,
    netWorthUsd,
    usdRateUsed,
  };
}

// 2. Análisis 50/30/20 (o % configurable por Naturaleza: Necesito / Quiero / Debo + Ahorro)
export interface NatureRuleAnalysis {
  monthLabel: string;
  totalIncome: number;
  needAmount: number;
  mustAmount: number;
  wantAmount: number;
  savingsAmount: number;
  needPct: number;
  mustPct: number;
  essentialsCombinedPct: number; // need + must
  wantPct: number;
  savingsPct: number;
}

export function computeNatureRuleAnalysis(
  transactions: Transaction[],
  categories: Category[],
  baseCurrency: string,
  rates: ExchangeRate[],
  monthKey?: string, // YYYY-MM o undefined para usar el último mes con ingresos/actividad
  tags: Tag[] = []
): NatureRuleAnalysis {
  const posted = transactions.filter((t) => t.status !== "planned" && t.type !== "transfer");

  let targetMonth = monthKey;
  if (!targetMonth) {
    const monthsWithActivity = Array.from(
      new Set(posted.map((t) => formatLocalMonthKey(t.transaction_date)))
    ).sort();
    targetMonth = monthsWithActivity[monthsWithActivity.length - 1] || formatLocalMonthKey(new Date().toISOString());
  }

  let totalIncome = 0;
  let needAmount = 0;
  let mustAmount = 0;
  let wantAmount = 0;

  for (const tx of posted) {
    if (formatLocalMonthKey(tx.transaction_date) !== targetMonth) continue;
    const amt = convertToBase(tx.amount, tx.currency, baseCurrency, rates, tx.exchange_rate_to_base);
    if (tx.type === "income") {
      // Excluye rescates y rentas financieras no operativas para no distorsionar la tasa de ahorro
      if (isNonOperatingInvestmentIncome(tx, categories, tags)) continue;
      totalIncome += amt;
    } else if (tx.type === "expense") {
      const cat = categories.find((c) => c.id === tx.category_id);
      const nat = cat?.nature || "need";
      if (nat === "must") mustAmount += amt;
      else if (nat === "want") wantAmount += amt;
      else needAmount += amt;
    }
  }

  const totalExpenses = needAmount + mustAmount + wantAmount;
  const savingsAmount = round2(Math.max(0, totalIncome - totalExpenses));
  const denom = totalIncome > 0 ? totalIncome : totalExpenses || 1;

  const [y, m] = targetMonth.split("-").map(Number);
  const monthLabel = new Intl.DateTimeFormat("es-AR", { month: "long", year: "numeric" }).format(
    new Date(y || 2026, (m || 1) - 1, 1)
  );

  return {
    monthLabel,
    totalIncome: round2(totalIncome),
    needAmount: round2(needAmount),
    mustAmount: round2(mustAmount),
    wantAmount: round2(wantAmount),
    savingsAmount,
    needPct: round2((needAmount / denom) * 100),
    mustPct: round2((mustAmount / denom) * 100),
    essentialsCombinedPct: round2(((needAmount + mustAmount) / denom) * 100),
    wantPct: round2((wantAmount / denom) * 100),
    savingsPct: totalIncome > 0 ? round2((savingsAmount / totalIncome) * 100) : 0,
  };
}

// 3. Fondo de Emergencia y Meses de Cobertura
export interface EmergencyFundAnalysis {
  availableLiquidity: number;
  avgEssentialMonthlyExpense: number;
  monthsCovered: number;
  targetMonths: number;
  targetAmount: number;
  missingAmount: number;
  progressPct: number;
  monthsAnalyzed: number;
}

export function computeEmergencyFund(
  accounts: Account[],
  transactions: Transaction[],
  categories: Category[],
  baseCurrency: string,
  rates: ExchangeRate[],
  targetMonths = 6,
  overrideMonthlyEssential?: number
): EmergencyFundAnalysis {
  const availableLiquidity = round2(
    accounts
      .filter(
        (a) =>
          !a.is_archived &&
          (a.account_type === "bank" || a.account_type === "wallet" || a.account_type === "cash")
      )
      .reduce((sum, acc) => {
        const bal = computeAccountBreakdown(acc, transactions).computedBalance;
        const baseBal = convertToBase(bal, acc.currency, baseCurrency, rates);
        return sum + Math.max(0, baseBal);
      }, 0)
  );

  // Agrupa gastos esenciales (need + must) por mes para estimar promedio mensual real
  const monthlyEssentials = new Map<string, number>();
  const monthlyAll = new Map<string, number>();

  for (const tx of transactions) {
    if (tx.type !== "expense" || tx.status === "planned") continue;
    const mk = formatLocalMonthKey(tx.transaction_date);
    const amt = convertToBase(tx.amount, tx.currency, baseCurrency, rates, tx.exchange_rate_to_base);
    monthlyAll.set(mk, (monthlyAll.get(mk) || 0) + amt);
    const cat = categories.find((c) => c.id === tx.category_id);
    if (!cat || cat.nature === "need" || cat.nature === "must") {
      monthlyEssentials.set(mk, (monthlyEssentials.get(mk) || 0) + amt);
    }
  }

  const sourceMap = monthlyEssentials.size > 0 ? monthlyEssentials : monthlyAll;
  const recentValues = Array.from(sourceMap.entries())
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 6)
    .map(([, v]) => v);

  const computedAvg =
    recentValues.length > 0
      ? recentValues.reduce((s, v) => s + v, 0) / recentValues.length
      : 0;

  const avgEssentialMonthlyExpense = round2(
    overrideMonthlyEssential && overrideMonthlyEssential > 0
      ? overrideMonthlyEssential
      : computedAvg
  );

  const safeTargetMonths = Math.max(1, targetMonths);
  const targetAmount = round2(avgEssentialMonthlyExpense * safeTargetMonths);
  const monthsCovered =
    avgEssentialMonthlyExpense > 0
      ? round2(availableLiquidity / avgEssentialMonthlyExpense)
      : 0;
  const missingAmount = round2(Math.max(0, targetAmount - availableLiquidity));
  const progressPct =
    targetAmount > 0 ? Math.min(100, Math.round((availableLiquidity / targetAmount) * 100)) : 0;

  return {
    availableLiquidity,
    avgEssentialMonthlyExpense,
    monthsCovered,
    targetMonths: safeTargetMonths,
    targetAmount,
    missingAmount,
    progressPct,
    monthsAnalyzed: recentValues.length,
  };
}

// 4. Comparador Cuotas vs. Contado / Inversión (Valor Presente + Simulación invirtiendo el capital)
export interface InstallmentsVsCashInput {
  cashPrice: number;
  installmentsTotalPrice: number;
  installmentsCount: number;
  monthlyYieldPct: number; // Rendimiento mensual estimado de invertir el dinero (o inflación mensual %)
}

export interface InstallmentsVsCashResult {
  installmentAmount: number;
  nominalSurcharge: number;
  nominalSurchargePct: number;
  presentValueOfInstallments: number;
  npvDifference: number; // Positivo = conviene cuotas (VPN < contado); Negativo = conviene contado
  investedLeftoverAfterPayingAll: number; // Si invertís el precio contado y pagás cada cuota desde ahí
  recommendation: "installments" | "cash" | "tie";
  breakEvenMonthlyYieldPct: number;
  monthlyTrace: Array<{ month: number; startCapital: number; interestEarned: number; installmentPaid: number; endCapital: number }>;
}

export function compareInstallmentsVsCash(
  input: InstallmentsVsCashInput
): InstallmentsVsCashResult {
  const cash = Math.max(0, Number(input.cashPrice) || 0);
  const totalInst = Math.max(0, Number(input.installmentsTotalPrice) || 0);
  const n = Math.max(1, Math.min(120, Math.floor(Number(input.installmentsCount) || 1)));
  const r = Math.max(0, Number(input.monthlyYieldPct) || 0) / 100;

  const installmentAmount = round2(totalInst / n);
  const nominalSurcharge = round2(totalInst - cash);
  const nominalSurchargePct = cash > 0 ? round2((nominalSurcharge / cash) * 100) : 0;

  let pv = 0;
  for (let k = 1; k <= n; k++) {
    pv += installmentAmount / Math.pow(1 + r, k);
  }
  const presentValueOfInstallments = round2(pv);
  const npvDifference = round2(cash - presentValueOfInstallments);

  // Simula invertir el monto de contado al rendimiento r mensual e ir pagando las cuotas
  let capital = cash;
  const monthlyTrace: InstallmentsVsCashResult["monthlyTrace"] = [];
  for (let m = 1; m <= n; m++) {
    const startCapital = round2(capital);
    const interestEarned = round2(capital * r);
    const endCapital = round2(capital + interestEarned - installmentAmount);
    monthlyTrace.push({
      month: m,
      startCapital,
      interestEarned,
      installmentPaid: installmentAmount,
      endCapital,
    });
    capital = endCapital;
  }

  // Tasa mensual de indiferencia (donde VPN(cuotas) == precio contado)
  let low = 0;
  let high = 1.0;
  if (totalInst > cash && cash > 0) {
    for (let iter = 0; iter < 60; iter++) {
      const mid = (low + high) / 2;
      let val = 0;
      for (let k = 1; k <= n; k++) val += installmentAmount / Math.pow(1 + mid, k);
      if (val > cash) low = mid;
      else high = mid;
    }
  }
  const breakEvenMonthlyYieldPct = totalInst <= cash ? 0 : round2(((low + high) / 2) * 100);

  let recommendation: "installments" | "cash" | "tie" = "tie";
  if (npvDifference > 1) recommendation = "installments";
  else if (npvDifference < -1) recommendation = "cash";

  return {
    installmentAmount,
    nominalSurcharge,
    nominalSurchargePct,
    presentValueOfInstallments,
    npvDifference,
    investedLeftoverAfterPayingAll: round2(capital),
    recommendation,
    breakEvenMonthlyYieldPct,
    monthlyTrace,
  };
}