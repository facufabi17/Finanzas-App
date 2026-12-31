import type {
  Account,
  Category,
  ExchangeRate,
  InvestmentHolding,
  Tag,
  Transaction,
} from "@/types/finance";
import {
  computeAccountBreakdown,
  convertToBase,
  normalizeText,
  round2,
} from "@/lib/utils/format";

// Etiquetas normalizadas que identifican movimientos de inversión que no deben
// inflar el flujo de caja operativo mensual ni la tasa de ahorro.
export const NON_OPERATING_INVESTMENT_TAGS = new Set([
  "no-operativo",
  "no operativo",
  "rescate-fci",
  "rescate fci",
  "rescate",
  "renta-inversion",
  "renta inversion",
  "cupon",
  "rendimiento-fci",
  "rendimiento fci",
]);

export interface HoldingMetrics {
  quantity: number;
  avgBuyPrice: number;
  currentPrice: number;
  rawMarketValue: number;
  rawCostBasis: number;
  rawUnrealizedPnl: number;
  marketValue: number;
  costBasis: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
}

export interface PortfolioSummary {
  totalValue: number;
  totalCost: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
}

export interface InvestmentAccountBreakdown {
  ledgerBalance: number; // Saldo contable fondeado en la cuenta (transferencias ± movimientos)
  holdingsCostBasis: number; // Capital invertido en tenencias activas (quantity * avg_buy_price)
  cashBalance: number; // Liquidez disponible real en el broker (sin doble conteo)
  holdingsValue: number; // Valor de mercado actual de la cartera (quantity * current_price)
  totalValue: number; // Valor total real de la cuenta (cashBalance + holdingsValue)
  holdingsCount: number;
}

export interface ConsolidatedNetWorth {
  liquidNetWorth: number;
  investmentCashTotal: number;
  investmentPortfolioTotal: number;
  netWorth: number;
}

// Calcula métricas exactas de una tenencia usando los valores decimales crudos
// sin redondear precios unitarios ni valores intermedios antes de obtener P&L.
export function computeHoldingMetrics(
  holding: Pick<InvestmentHolding, "quantity" | "avg_buy_price" | "current_price">
): HoldingMetrics {
  const quantity = Number(holding.quantity) || 0;
  const avgBuyPrice = Number(holding.avg_buy_price) || 0;
  const currentPrice = Number(holding.current_price) || 0;

  const rawMarketValue = quantity * currentPrice;
  const rawCostBasis = quantity * avgBuyPrice;
  const rawUnrealizedPnl = rawMarketValue - rawCostBasis;

  const marketValue = round2(rawMarketValue);
  const costBasis = round2(rawCostBasis);
  const unrealizedPnl = round2(rawUnrealizedPnl);
  const unrealizedPnlPct = rawCostBasis > 0 ? (rawUnrealizedPnl / rawCostBasis) * 100 : 0;

  return {
    quantity,
    avgBuyPrice,
    currentPrice,
    rawMarketValue,
    rawCostBasis,
    rawUnrealizedPnl,
    marketValue,
    costBasis,
    unrealizedPnl,
    unrealizedPnlPct,
  };
}

// Detecta si un valor numérico tiene precisión significativa más allá de 2 decimales
function hasSubCentPrecision(value: number): boolean {
  const scaled = value * 100;
  return Math.abs(scaled - Math.round(scaled)) > 1e-6;
}

// Formatea precios unitarios (PPC, valor de cuotaparte, precio actual) preservando
// 4 a 6 decimales para FCI o activos con precisión sub-centavo, sin truncar a 2 decimales.
export function formatUnitPrice(
  price: number,
  currency = "ARS",
  assetType?: InvestmentHolding["asset_type"],
  hideAmounts = false
): string {
  if (hideAmounts) {
    return `${currency} ••••••`;
  }

  const safe = Number(price) || 0;
  const isHighPrecision = assetType === "fci" || hasSubCentPrecision(safe);
  const minDigits = assetType === "fci" ? 4 : 2;
  const maxDigits = isHighPrecision ? 6 : 2;

  try {
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency,
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
    }).format(safe);
  } catch {
    const sign = safe < 0 ? "-" : "";
    return `${sign}${currency} ${Math.abs(safe).toLocaleString("es-AR", {
      minimumFractionDigits: minDigits,
      maximumFractionDigits: maxDigits,
    })}`;
  }
}

// Formatea cantidades/cuotapartes preservando hasta 6 decimales sin ceros innecesarios
export function formatHoldingQuantity(quantity: number): string {
  const safe = Number(quantity) || 0;
  return safe.toLocaleString("es-AR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 6,
  });
}

// Calcula el resumen consolidado de un conjunto de holdings en moneda base sin truncar intermedios
export function computePortfolioSummary(
  holdings: InvestmentHolding[],
  baseCurrency: string,
  rates: ExchangeRate[]
): PortfolioSummary {
  let rawCost = 0;
  let rawValue = 0;

  for (const h of holdings) {
    const m = computeHoldingMetrics(h);
    rawCost += convertToBase(m.rawCostBasis, h.currency, baseCurrency, rates);
    rawValue += convertToBase(m.rawMarketValue, h.currency, baseCurrency, rates);
  }

  const rawPnl = rawValue - rawCost;
  const unrealizedPnlPct = rawCost > 0 ? (rawPnl / rawCost) * 100 : 0;

  return {
    totalValue: round2(rawValue),
    totalCost: round2(rawCost),
    unrealizedPnl: round2(rawPnl),
    unrealizedPnlPct,
  };
}

// Calcula la separación explícita Liquidez vs. Valor de cartera para una cuenta de inversión
// sin doble conteo:
// - ledgerBalance es el capital fondeado en la cuenta (ej. transferencia de $300.000 al broker).
// - holdingsCostBasis es la parte de ese capital ya invertida en tenencias activas.
// - cashBalance = max(0, ledgerBalance - holdingsCostBasis) es la liquidez realmente disponible.
// - totalValue = cashBalance + holdingsValue (refleja liquidez + valor de mercado actual sin duplicar).
export function computeAccountInvestmentBreakdown(
  account: Pick<Account, "id" | "currency">,
  ledgerBalance: number,
  holdings: InvestmentHolding[],
  rates: ExchangeRate[]
): InvestmentAccountBreakdown {
  const accHoldings = holdings.filter((h) => h.account_id === account.id);
  let rawHoldingsVal = 0;
  let rawHoldingsCost = 0;

  for (const h of accHoldings) {
    const m = computeHoldingMetrics(h);
    rawHoldingsVal += convertToBase(m.rawMarketValue, h.currency, account.currency, rates);
    rawHoldingsCost += convertToBase(m.rawCostBasis, h.currency, account.currency, rates);
  }

  const safeLedger = round2(Number(ledgerBalance) || 0);
  const holdingsCostBasis = round2(rawHoldingsCost);
  const holdingsValue = round2(rawHoldingsVal);

  // Si no hay tenencias, todo el saldo contable es liquidez.
  // Si el saldo contable es negativo (descubierto/caución), se conserva como pasivo.
  const cashBalance =
    accHoldings.length === 0 || safeLedger < 0
      ? safeLedger
      : Math.max(0, round2(safeLedger - rawHoldingsCost));

  return {
    ledgerBalance: safeLedger,
    holdingsCostBasis,
    cashBalance,
    holdingsValue,
    totalValue: round2(cashBalance + holdingsValue),
    holdingsCount: accHoldings.length,
  };
}

// Calcula el patrimonio neto consolidado evitando doble conteo:
// - Cuentas no inversión: su saldo exacto (liquidez / tarjetas / etc.)
// - Cuentas de inversión: liquidez disponible real (cashBalance) + valor de cartera (holdingsValue)
export function computeConsolidatedNetWorth(
  accounts: Account[],
  holdings: InvestmentHolding[],
  transactions: Transaction[],
  baseCurrency: string,
  rates: ExchangeRate[],
  useStoredAccountBalance = false
): ConsolidatedNetWorth {
  let rawLiquidNetWorth = 0;
  let rawInvestmentCash = 0;
  let rawInvestmentPortfolio = 0;

  const activeNetWorthAccounts = accounts.filter(
    (a) => !a.is_archived && a.include_in_net_worth
  );

  for (const acc of activeNetWorthAccounts) {
    const ledgerBal = useStoredAccountBalance
      ? Number(acc.current_balance) || 0
      : computeAccountBreakdown(acc, transactions).computedBalance;

    if (acc.account_type === "investment") {
      const inv = computeAccountInvestmentBreakdown(acc, ledgerBal, holdings, rates);
      const cashBase = convertToBase(inv.cashBalance, acc.currency, baseCurrency, rates);
      const portfolioBase = convertToBase(inv.holdingsValue, acc.currency, baseCurrency, rates);
      rawLiquidNetWorth += cashBase;
      rawInvestmentCash += cashBase;
      rawInvestmentPortfolio += portfolioBase;
    } else {
      const cashBase = convertToBase(ledgerBal, acc.currency, baseCurrency, rates);
      rawLiquidNetWorth += cashBase;
    }
  }

  const liquidNetWorth = round2(rawLiquidNetWorth);
  const investmentCashTotal = round2(rawInvestmentCash);
  const investmentPortfolioTotal = round2(rawInvestmentPortfolio);

  return {
    liquidNetWorth,
    investmentCashTotal,
    investmentPortfolioTotal,
    netWorth: round2(rawLiquidNetWorth + rawInvestmentPortfolio),
  };
}

// Determina si un movimiento de ingreso corresponde a un rescate o renta financiera
// que debe separarse del flujo de caja operativo (para no inflar presupuesto ni tasa de ahorro).
export function isNonOperatingInvestmentIncome(
  tx: Pick<Transaction, "type" | "category_id" | "tag_ids">,
  categories: Pick<Category, "id" | "name">[],
  tags: Pick<Tag, "id" | "name">[]
): boolean {
  if (tx.type !== "income") return false;

  if (Array.isArray(tx.tag_ids) && tx.tag_ids.length > 0) {
    const tagById = new Map(tags.map((t) => [t.id, normalizeText(t.name)]));
    for (const tid of tx.tag_ids) {
      const norm = tagById.get(tid);
      if (norm && NON_OPERATING_INVESTMENT_TAGS.has(norm)) {
        return true;
      }
    }
  }

  if (tx.category_id) {
    const cat = categories.find((c) => c.id === tx.category_id);
    if (cat && normalizeText(cat.name) === "inversiones") {
      return true;
    }
  }

  return false;
}
