import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  computeAccountInvestmentBreakdown,
  computeConsolidatedNetWorth,
  computeHoldingMetrics,
  computePortfolioSummary,
  formatHoldingQuantity,
  formatUnitPrice,
  isNonOperatingInvestmentIncome,
} from "./investments";
import { computeNatureRuleAnalysis, computeNetWorthSnapshot } from "./advanced-tools";
import { formatCurrency } from "@/lib/utils/format";
import type { Account, Category, InvestmentHolding, Tag, Transaction } from "@/types/finance";

const USER_ID = "user-test";

const accounts: Account[] = [
  {
    id: "acc-galicia",
    user_id: USER_ID,
    name: "Banco Galicia",
    account_type: "bank",
    currency: "ARS",
    initial_balance: 500000,
    current_balance: 200000,
    credit_limit: null,
    closing_day: null,
    due_day: null,
    color: "#f97316",
    icon: "landmark",
    is_archived: false,
    include_in_net_worth: true,
    created_at: "2026-12-01T00:00:00.000Z",
  },
  {
    id: "acc-iol",
    user_id: USER_ID,
    name: "InvertirOnline",
    account_type: "investment",
    currency: "ARS",
    initial_balance: 0,
    current_balance: 300000, // Transferencia de $300.000 ARS desde Banco Galicia
    credit_limit: null,
    closing_day: null,
    due_day: null,
    color: "#0ea5e9",
    icon: "trending-up",
    is_archived: false,
    include_in_net_worth: true,
    created_at: "2026-12-01T00:00:00.000Z",
  },
];

// Transferencia real de $300.000 ARS desde Banco Galicia hacia InvertirOnline
const fundingTransfer: Transaction = {
  id: "tx-fondeo-iol",
  user_id: USER_ID,
  account_id: "acc-galicia",
  to_account_id: "acc-iol",
  category_id: null,
  subcategory_id: null,
  amount: 300000,
  currency: "ARS",
  exchange_rate_to_base: 1,
  type: "transfer",
  description: "Transferencia hacia InvertirOnline",
  merchant: "InvertirOnline",
  notes: null,
  transaction_date: "2026-12-20T12:00:00.000Z",
  status: "posted",
  linked_transaction_id: null,
  source: "manual",
  external_ref: null,
  tag_ids: [],
  created_at: "2026-12-20T12:00:00.000Z",
};

// Caso real de InvertirOnline: PRCPPEB y CNXPOPA con precios unitarios de 4 decimales
const holdings: InvestmentHolding[] = [
  {
    id: "hold-prcppeb",
    user_id: USER_ID,
    account_id: "acc-iol",
    symbol: "PRCPPEB",
    asset_name: "Premier Renta Corto Plazo Pesos B",
    asset_type: "fci",
    quantity: 1158.805,
    avg_buy_price: 176.0434,
    current_price: 176.0434,
    currency: "ARS",
    updated_at: "2026-12-30T00:00:00.000Z",
  },
  {
    id: "hold-cnxpopa",
    user_id: USER_ID,
    account_id: "acc-iol",
    symbol: "CNXPOPA",
    asset_name: "Consultatio Renta Fija A",
    asset_type: "fci",
    quantity: 638.1167,
    avg_buy_price: 150.4427,
    current_price: 150.4427,
    currency: "ARS",
    updated_at: "2026-12-30T00:00:00.000Z",
  },
];

describe("Precisión decimal y formateo de tenencias FCI (PRCPPEB y CNXPOPA)", () => {
  it("calcula market_value y cost_basis exactos sin redondear precios unitarios a 2 decimales", () => {
    const prcp = computeHoldingMetrics(holdings[0]);
    // 1158.805 * 176.0434 = 203999.971817 -> 203999.97
    assert.equal(prcp.marketValue, 203999.97);
    assert.equal(prcp.costBasis, 203999.97);
    assert.equal(prcp.unrealizedPnl, 0);

    const cnx = computeHoldingMetrics(holdings[1]);
    // 638.1167 * 150.4427 = 95999.99928209 -> 96000.00
    assert.equal(cnx.marketValue, 96000);
    assert.equal(cnx.costBasis, 96000);
    assert.equal(cnx.unrealizedPnl, 0);
  });

  it("formatea precios unitarios FCI con 4-6 decimales y totales con 2 decimales", () => {
    assert.match(formatUnitPrice(176.0434, "ARS", "fci"), /176,0434/);
    assert.match(formatUnitPrice(150.4427, "ARS", "fci"), /150,4427/);
    assert.match(formatHoldingQuantity(1158.805), /1\.158,805/);
    assert.match(formatHoldingQuantity(638.1167), /638,1167/);
    assert.match(formatCurrency(203999.971817, "ARS"), /203\.999,97/);
  });

  it("consolida el resumen de cartera desde valores crudos sin pérdida por redondeo intermedio", () => {
    const summary = computePortfolioSummary(holdings, "ARS", []);
    // 203999.971817 + 95999.99928209 = 299999.97109909 -> 299999.97
    assert.equal(summary.totalValue, 299999.97);
    assert.equal(summary.totalCost, 299999.97);
    assert.equal(summary.unrealizedPnl, 0);
  });
});

describe("Patrimonio neto sin doble conteo — caso real InvertirOnline ($300.000 transferidos)", () => {
  it("NO duplica la transferencia de $300.000 con los $299.999,97 en holdings FCI", () => {
    const iolBreakdown = computeAccountInvestmentBreakdown(accounts[1], 300000, holdings, []);
    assert.equal(iolBreakdown.ledgerBalance, 300000);
    assert.equal(iolBreakdown.holdingsCostBasis, 299999.97);
    // Liquidez real disponible = 300.000 - 299.999,97 = $0,03
    assert.equal(iolBreakdown.cashBalance, 0.03);
    assert.equal(iolBreakdown.holdingsValue, 299999.97);
    // Total real de la cuenta = $0,03 + $299.999,97 = $300.000,00 (nunca $599.999,97)
    assert.equal(iolBreakdown.totalValue, 300000);
    assert.equal(iolBreakdown.holdingsCount, 2);

    // Dashboard y API usan exactamente la misma fórmula
    const consolidated = computeConsolidatedNetWorth(accounts, holdings, [fundingTransfer], "ARS", []);
    // Liquidez: Banco Galicia ($200.000) + liquidez disponible en IOL ($0,03) = $200.000,03
    assert.equal(consolidated.liquidNetWorth, 200000.03);
    assert.equal(consolidated.investmentCashTotal, 0.03);
    // Cartera: PRCPPEB + CNXPOPA = $299.999,97
    assert.equal(consolidated.investmentPortfolioTotal, 299999.97);
    // Patrimonio neto global exacto = $500.000,00 (los mismos $500.000 iniciales antes de transferir)
    assert.equal(consolidated.netWorth, 500000);

    // Snapshot de Analytics usa exactamente la misma fórmula
    const snapshot = computeNetWorthSnapshot(accounts, holdings, [], [fundingTransfer], "ARS", []);
    assert.equal(snapshot.liquidAssets, 200000.03);
    assert.equal(snapshot.investmentCashAssets, 0.03);
    assert.equal(snapshot.investmentAssets, 299999.97);
    assert.equal(snapshot.netWorthBase, 500000);
  });

  it("refleja ganancias no realizadas y liquidez extra sin doble conteo", () => {
    const appreciatedHoldings: InvestmentHolding[] = [
      { ...holdings[0], current_price: 180.0434 }, // +4.00 ARS por cuotaparte -> +4635.22 ARS
      holdings[1],
    ];
    // Si además se transfieren $50.000 adicionales que quedan sin invertir -> ledger = $350.000
    const iolBreakdown = computeAccountInvestmentBreakdown(accounts[1], 350000, appreciatedHoldings, []);
    assert.equal(iolBreakdown.cashBalance, 50000.03);
    assert.equal(iolBreakdown.holdingsValue, 304635.19);
    // Total real = 50.000,03 + 304.635,19 = 354.635,22 ($350.000 fondeados + $4.635,22 ganancia no realizada)
    assert.equal(iolBreakdown.totalValue, 354635.22);
  });
});

describe("Rentas, rescates FCI y retiros sin contaminar ingresos operativos", () => {
  const categories: Category[] = [
    { id: "cat-ing", user_id: USER_ID, name: "Ingreso", nature: "need", flow_type: "income", icon: "CircleDollarSign", color: "#eab308", is_hidden: false, sort_order: 1 },
    { id: "cat-inv", user_id: USER_ID, name: "Inversiones", nature: "want", flow_type: "both", icon: "TrendingUp", color: "#ec4899", is_hidden: false, sort_order: 2 },
    { id: "cat-comida", user_id: USER_ID, name: "Comida", nature: "need", flow_type: "expense", icon: "Utensils", color: "#f97316", is_hidden: false, sort_order: 3 },
  ];
  const tags: Tag[] = [
    { id: "tag-rescate", user_id: USER_ID, name: "rescate-fci", color: "#0ea5e9" },
    { id: "tag-renta", user_id: USER_ID, name: "renta-inversion", color: "#10b981" },
  ];

  const transactions: Transaction[] = [
    {
      id: "tx-sueldo",
      user_id: USER_ID,
      account_id: "acc-galicia",
      to_account_id: null,
      category_id: "cat-ing",
      subcategory_id: null,
      amount: 1000000,
      currency: "ARS",
      exchange_rate_to_base: 1,
      type: "income",
      description: "Sueldo mensual",
      merchant: null,
      notes: null,
      transaction_date: "2026-12-05T12:00:00.000Z",
      status: "posted",
      linked_transaction_id: null,
      source: "manual",
      external_ref: null,
      tag_ids: [],
      created_at: "2026-12-05T12:00:00.000Z",
    },
    {
      id: "tx-rescate",
      user_id: USER_ID,
      account_id: "acc-iol",
      to_account_id: null,
      category_id: "cat-inv",
      subcategory_id: null,
      amount: 4635.22,
      currency: "ARS",
      exchange_rate_to_base: 1,
      type: "income",
      description: "Resultado rescate parcial PRCPPEB",
      merchant: "PRCPPEB",
      notes: null,
      transaction_date: "2026-12-10T12:00:00.000Z",
      status: "posted",
      linked_transaction_id: null,
      source: "manual",
      external_ref: null,
      tag_ids: ["tag-rescate"],
      created_at: "2026-12-10T12:00:00.000Z",
    },
    {
      id: "tx-cupon",
      user_id: USER_ID,
      account_id: "acc-iol",
      to_account_id: null,
      category_id: "cat-inv",
      subcategory_id: null,
      amount: 12000,
      currency: "ARS",
      exchange_rate_to_base: 1,
      type: "income",
      description: "Renta / Cupón bono",
      merchant: null,
      notes: null,
      transaction_date: "2026-12-12T12:00:00.000Z",
      status: "posted",
      linked_transaction_id: null,
      source: "manual",
      external_ref: null,
      tag_ids: ["tag-renta"],
      created_at: "2026-12-12T12:00:00.000Z",
    },
    {
      id: "tx-retiro",
      user_id: USER_ID,
      account_id: "acc-iol",
      to_account_id: "acc-galicia",
      category_id: null,
      subcategory_id: null,
      amount: 50000,
      currency: "ARS",
      exchange_rate_to_base: 1,
      type: "transfer",
      description: "Retiro desde InvertirOnline",
      merchant: null,
      notes: null,
      transaction_date: "2026-12-13T12:00:00.000Z",
      status: "posted",
      linked_transaction_id: null,
      source: "manual",
      external_ref: null,
      tag_ids: [],
      created_at: "2026-12-13T12:00:00.000Z",
    },
    {
      id: "tx-gasto",
      user_id: USER_ID,
      account_id: "acc-galicia",
      to_account_id: null,
      category_id: "cat-comida",
      subcategory_id: null,
      amount: 300000,
      currency: "ARS",
      exchange_rate_to_base: 1,
      type: "expense",
      description: "Supermercado",
      merchant: null,
      notes: null,
      transaction_date: "2026-12-15T12:00:00.000Z",
      status: "posted",
      linked_transaction_id: null,
      source: "manual",
      external_ref: null,
      tag_ids: [],
      created_at: "2026-12-15T12:00:00.000Z",
    },
  ];

  it("identifica rescates y rentas como no operativos y no infla la tasa de ahorro 50/30/20", () => {
    assert.equal(isNonOperatingInvestmentIncome(transactions[0], categories, tags), false);
    assert.equal(isNonOperatingInvestmentIncome(transactions[1], categories, tags), true);
    assert.equal(isNonOperatingInvestmentIncome(transactions[2], categories, tags), true);
    assert.equal(isNonOperatingInvestmentIncome(transactions[3], categories, tags), false);

    const rule = computeNatureRuleAnalysis(transactions, categories, "ARS", [], "2026-12", tags);
    assert.equal(rule.totalIncome, 1000000);
    assert.equal(rule.needAmount, 300000);
    assert.equal(rule.savingsAmount, 700000);
    assert.equal(rule.savingsPct, 70);
  });
});
