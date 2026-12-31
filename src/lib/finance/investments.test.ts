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
    initial_balance: 200000,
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
    initial_balance: 15000, // Liquidez disponible no invertida en el broker
    current_balance: 15000,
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

// Casos reales de FCI con 4 decimales en precio unitario y cuotapartes fraccionarias
const holdings: InvestmentHolding[] = [
  {
    id: "hold-prcppeb",
    user_id: USER_ID,
    account_id: "acc-iol",
    symbol: "PRCPPEB",
    asset_name: "Premier Renta Corto Plazo Pesos B",
    asset_type: "fci",
    quantity: 1158.805,
    avg_buy_price: 42.1234,
    current_price: 43.5678,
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
    avg_buy_price: 18.4321,
    current_price: 19.0123,
    currency: "ARS",
    updated_at: "2026-12-30T00:00:00.000Z",
  },
];

describe("Precisión decimal y formateo de tenencias FCI (PRCPPEB y CNXPOPA)", () => {
  it("calcula market_value y unrealized_pnl sin redondear precios unitarios a 2 decimales", () => {
    const prcp = computeHoldingMetrics(holdings[0]);
    // 1158.805 * 43.5678 = 50486.584479 -> 50486.58 (si se redondeara 43.57 sería 50489.13: +$2.55 de error!)
    assert.equal(prcp.marketValue, 50486.58);
    // 1158.805 * 42.1234 = 48812.806537 -> 48812.81
    assert.equal(prcp.costBasis, 48812.81);
    // Diferencia cruda: 50486.584479 - 48812.806537 = 1673.777942 -> 1673.78
    assert.equal(prcp.unrealizedPnl, 1673.78);

    const cnx = computeHoldingMetrics(holdings[1]);
    // 638.1167 * 19.0123 = 12132.06613541 -> 12132.07
    assert.equal(cnx.marketValue, 12132.07);
    // 638.1167 * 18.4321 = 11761.83082607 -> 11761.83
    assert.equal(cnx.costBasis, 11761.83);
    // Diferencia cruda: 370.23530934 -> 370.24
    assert.equal(cnx.unrealizedPnl, 370.24);
  });

  it("formatea precios unitarios FCI con 4-6 decimales y totales con 2 decimales", () => {
    const unitStr = formatUnitPrice(43.5678, "ARS", "fci");
    assert.match(unitStr, /43,5678/);

    const qtyStr = formatHoldingQuantity(638.1167);
    assert.match(qtyStr, /638,1167/);

    const totalStr = formatCurrency(50486.584479, "ARS");
    assert.match(totalStr, /50\.486,58/);
  });

  it("consolida el resumen de cartera desde valores crudos sin pérdida por redondeo intermedio", () => {
    const summary = computePortfolioSummary(holdings, "ARS", []);
    // 50486.584479 + 12132.06613541 = 62618.65061441 -> 62618.65
    assert.equal(summary.totalValue, 62618.65);
    // 48812.806537 + 11761.83082607 = 60574.63736307 -> 60574.64
    assert.equal(summary.totalCost, 60574.64);
    // 62618.65061441 - 60574.63736307 = 2044.01325134 -> 2044.01
    assert.equal(summary.unrealizedPnl, 2044.01);
  });
});

describe("Patrimonio neto sin doble conteo (Liquidez vs. Valor de cartera)", () => {
  it("separa liquidez del broker y valor de holdings sin duplicar ni descartar efectivo", () => {
    const iolBreakdown = computeAccountInvestmentBreakdown(accounts[1], 15000, holdings, []);
    assert.equal(iolBreakdown.cashBalance, 15000);
    assert.equal(iolBreakdown.holdingsValue, 62618.65);
    assert.equal(iolBreakdown.totalValue, 77618.65);
    assert.equal(iolBreakdown.holdingsCount, 2);

    const consolidated = computeConsolidatedNetWorth(accounts, holdings, [], "ARS", []);
    // Liquidez: Banco Galicia (200.000) + IOL cash (15.000) = 215.000
    assert.equal(consolidated.liquidNetWorth, 215000);
    assert.equal(consolidated.investmentCashTotal, 15000);
    // Cartera: PRCPPEB + CNXPOPA = 62.618,65
    assert.equal(consolidated.investmentPortfolioTotal, 62618.65);
    // Patrimonio neto total exacto: 277.618,65
    assert.equal(consolidated.netWorth, 277618.65);

    const snapshot = computeNetWorthSnapshot(accounts, holdings, [], [], "ARS", []);
    assert.equal(snapshot.liquidAssets, 215000);
    assert.equal(snapshot.investmentCashAssets, 15000);
    assert.equal(snapshot.investmentAssets, 62618.65);
    assert.equal(snapshot.netWorthBase, 277618.65);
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
      amount: 50000,
      currency: "ARS",
      exchange_rate_to_base: 1,
      type: "income",
      description: "Rescate parcial PRCPPEB",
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
    // Solo cuenta el sueldo operativo de $1.000.000 (excluye rescate de $50k, cupón de $12k y retiro transfer)
    assert.equal(rule.totalIncome, 1000000);
    assert.equal(rule.needAmount, 300000);
    assert.equal(rule.savingsAmount, 700000);
    assert.equal(rule.savingsPct, 70);
  });
});
