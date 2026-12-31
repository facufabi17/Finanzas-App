import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/api/auth";
import {
  computeAccountInvestmentBreakdown,
  computeConsolidatedNetWorth,
  computeHoldingMetrics,
} from "@/lib/finance/investments";
import { convertToBase, round2 } from "@/lib/utils/format";
import type { Account, ExchangeRate, InvestmentHolding } from "@/types/finance";

// Devuelve el catálogo completo del usuario (cuentas, tenencias, categorías, subcategorías, etiquetas, tasas y saldos)
// para que Google Antigravity o cualquier agente IA conozca el contexto exacto antes de registrar movimientos.
export async function GET(request: NextRequest) {
  const auth = await authenticateApiKey(request, "read:context");
  if (!auth.ok) return auth.response;

  const { userId, supabase } = auth.ctx;
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [
    profileRes,
    accountsRes,
    holdingsRes,
    categoriesRes,
    subcategoriesRes,
    tagsRes,
    recentTxRes,
    rulesRes,
    ratesRes,
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase
      .from("accounts")
      .select("id, name, account_type, currency, initial_balance, current_balance, credit_limit, closing_day, due_day, include_in_net_worth, is_archived")
      .eq("user_id", userId)
      .eq("is_archived", false)
      .order("name"),
    supabase
      .from("investment_holdings")
      .select("*")
      .eq("user_id", userId)
      .order("symbol"),
    supabase
      .from("categories")
      .select("id, name, nature, flow_type, icon, color")
      .eq("user_id", userId)
      .eq("is_hidden", false)
      .order("sort_order"),
    supabase
      .from("subcategories")
      .select("id, category_id, name")
      .eq("user_id", userId)
      .eq("is_hidden", false)
      .order("name"),
    supabase.from("tags").select("id, name, color").eq("user_id", userId).order("name"),
    supabase
      .from("transactions")
      .select("id, account_id, to_account_id, category_id, subcategory_id, amount, currency, type, description, merchant, transaction_date")
      .eq("user_id", userId)
      .gte("transaction_date", thirtyDaysAgo.toISOString())
      .order("transaction_date", { ascending: false })
      .limit(20),
    supabase
      .from("automation_rules")
      .select("id, name, priority, trigger_event")
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("priority"),
    supabase.from("exchange_rates").select("*").eq("user_id", userId),
  ]);

  const baseCurrency = profileRes.data?.base_currency || "ARS";
  const rates = (ratesRes.data || []) as ExchangeRate[];

  const holdings: InvestmentHolding[] = (holdingsRes.data || []).map((h) => ({
    ...h,
    quantity: Number(h.quantity),
    avg_buy_price: Number(h.avg_buy_price),
    current_price: Number(h.current_price),
  }));

  const rawAccounts = (accountsRes.data || []).map((a) => ({
    ...a,
    initial_balance: round2(Number(a.initial_balance)),
    current_balance: round2(Number(a.current_balance)),
    credit_limit: a.credit_limit != null ? round2(Number(a.credit_limit)) : null,
    include_in_net_worth: a.include_in_net_worth !== false,
    is_archived: Boolean(a.is_archived),
  }));

  const accounts = rawAccounts.map((a) => {
    if (a.account_type !== "investment") return a;
    const inv = computeAccountInvestmentBreakdown(a, a.current_balance, holdings, rates);
    return {
      ...a,
      ledger_balance: inv.ledgerBalance,
      cash_balance: inv.cashBalance,
      holdings_cost_basis: inv.holdingsCostBasis,
      holdings_value: inv.holdingsValue,
      total_value: inv.totalValue,
      holdings_count: inv.holdingsCount,
    };
  });

  const categories = categoriesRes.data || [];
  const subcategories = (subcategoriesRes.data || []).map((s) => ({
    ...s,
    category_name: categories.find((c) => c.id === s.category_id)?.name || null,
  }));

  const netWorthBreakdown = computeConsolidatedNetWorth(
    rawAccounts as unknown as Account[],
    holdings,
    [],
    baseCurrency,
    rates,
    true
  );

  const totalReceivables = round2(
    rawAccounts
      .filter((a) => a.account_type === "receivable")
      .reduce(
        (sum, a) => sum + Math.max(0, convertToBase(a.current_balance, a.currency, baseCurrency, rates)),
        0
      )
  );

  const enrichedHoldings = holdings.map((h) => {
    const m = computeHoldingMetrics(h);
    return {
      ...h,
      market_value: m.marketValue,
      cost_basis: m.costBasis,
      unrealized_pnl: m.unrealizedPnl,
      unrealized_pnl_pct: round2(m.unrealizedPnlPct),
    };
  });

  return NextResponse.json({
    profile: profileRes.data || {
      base_currency: baseCurrency,
      financial_cycle_start_day: 1,
      timezone: "America/Argentina/Buenos_Aires",
    },
    net_worth: netWorthBreakdown.netWorth,
    liquid_net_worth: netWorthBreakdown.liquidNetWorth,
    investment_cash_total: netWorthBreakdown.investmentCashTotal,
    investment_portfolio_value: netWorthBreakdown.investmentPortfolioTotal,
    total_receivables: totalReceivables,
    base_currency: baseCurrency,
    accounts,
    holdings: enrichedHoldings,
    categories,
    subcategories,
    tags: tagsRes.data || [],
    exchange_rates: rates,
    active_rules: rulesRes.data || [],
    recent_transactions: recentTxRes.data || [],
    instructions_for_ai:
      "Usá los nombres exactos o IDs de accounts, categories y subcategories al invocar POST /api/v1/transactions, o enviá texto natural en español a POST /api/v1/ai/ingest (con dry_run: true para simular o false para registrar y external_ref para idempotencia).",
  });
}
