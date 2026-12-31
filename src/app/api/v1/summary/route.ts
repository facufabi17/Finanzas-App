import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/api/auth";
import {
  computeAccountInvestmentBreakdown,
  computeConsolidatedNetWorth,
  isNonOperatingInvestmentIncome,
} from "@/lib/finance/investments";
import { convertToBase, getFinancialCycleRange, round2 } from "@/lib/utils/format";
import type { Account, ExchangeRate, InvestmentHolding, Tag } from "@/types/finance";

// Resumen financiero mensual/ciclo, patrimonio neto consolidado sin doble conteo y flujo de caja operativo
export async function GET(request: NextRequest) {
  const auth = await authenticateApiKey(request, "read:summary");
  if (!auth.ok) return auth.response;

  const { userId, supabase } = auth.ctx;
  const { searchParams } = new URL(request.url);
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");

  const [profileRes, accountsRes, holdingsRes, categoriesRes, tagsRes, ratesRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.from("accounts").select("*").eq("user_id", userId).eq("is_archived", false),
    supabase.from("investment_holdings").select("*").eq("user_id", userId),
    supabase.from("categories").select("*").eq("user_id", userId),
    supabase.from("tags").select("id, name, color").eq("user_id", userId),
    supabase.from("exchange_rates").select("*").eq("user_id", userId),
  ]);

  const baseCurrency = profileRes.data?.base_currency || "ARS";
  const cycleStartDay = profileRes.data?.financial_cycle_start_day || 1;
  const rates = (ratesRes.data || []) as ExchangeRate[];
  const range = getFinancialCycleRange(cycleStartDay);

  const fromIso = fromParam ? new Date(fromParam).toISOString() : range.start.toISOString();
  const toIso = toParam ? new Date(toParam).toISOString() : range.end.toISOString();

  const { data: transactions } = await supabase
    .from("transactions")
    .select("*")
    .eq("user_id", userId)
    .in("status", ["posted", "reconciled"])
    .gte("transaction_date", fromIso)
    .lte("transaction_date", toIso);

  const txList = transactions || [];
  const txIds = txList.map((t) => t.id);
  const txTagsRes =
    txIds.length > 0
      ? await supabase
          .from("transaction_tags")
          .select("transaction_id, tag_id")
          .eq("user_id", userId)
          .in("transaction_id", txIds)
      : { data: [] as Array<{ transaction_id: string; tag_id: string }> };

  const txTagsMap = new Map<string, string[]>();
  for (const row of txTagsRes.data || []) {
    const arr = txTagsMap.get(row.transaction_id) || [];
    arr.push(row.tag_id);
    txTagsMap.set(row.transaction_id, arr);
  }

  const accounts = accountsRes.data || [];
  const holdings: InvestmentHolding[] = (holdingsRes.data || []).map((h) => ({
    ...h,
    quantity: Number(h.quantity),
    avg_buy_price: Number(h.avg_buy_price),
    current_price: Number(h.current_price),
  }));
  const categories = categoriesRes.data || [];
  const tags = (tagsRes.data || []) as Tag[];

  const netWorthBreakdown = computeConsolidatedNetWorth(
    accounts.map((a) => ({
      ...a,
      current_balance: Number(a.current_balance),
      initial_balance: Number(a.initial_balance),
      include_in_net_worth: a.include_in_net_worth !== false,
    })) as Account[],
    holdings,
    [],
    baseCurrency,
    rates,
    true
  );

  // Suma consolidada de saldos pendientes por cobrar en cuentas 'receivable'
  const totalReceivables = accounts
    .filter((a) => a.account_type === "receivable")
    .reduce(
      (sum, a) => sum + Math.max(0, convertToBase(Number(a.current_balance), a.currency, baseCurrency, rates)),
      0
    );

  let totalIncome = 0;
  let investmentNonOperatingIncome = 0;
  let totalExpense = 0;
  const byCategory: Record<string, { category_id: string | null; name: string; nature: string; total: number }> = {};
  const byNature: Record<string, number> = { need: 0, want: 0, must: 0 };

  for (const tx of txList) {
    const baseAmt = convertToBase(
      Number(tx.amount),
      tx.currency,
      baseCurrency,
      rates,
      Number(tx.exchange_rate_to_base) || 1
    );
    if (tx.type === "income") {
      const tagIds = txTagsMap.get(tx.id) || [];
      if (isNonOperatingInvestmentIncome({ ...tx, tag_ids: tagIds }, categories, tags)) {
        investmentNonOperatingIncome += baseAmt;
      } else {
        totalIncome += baseAmt;
      }
    } else if (tx.type === "expense") {
      totalExpense += baseAmt;
      const cat = categories.find((c) => c.id === tx.category_id);
      const key = cat?.id || "uncategorized";
      if (!byCategory[key]) {
        byCategory[key] = {
          category_id: cat?.id || null,
          name: cat?.name || "Sin categoría",
          nature: cat?.nature || "need",
          total: 0,
        };
      }
      byCategory[key].total += baseAmt;
      const nat = cat?.nature || "need";
      byNature[nat] = (byNature[nat] || 0) + baseAmt;
    }
  }

  return NextResponse.json({
    period: { from: fromIso, to: toIso },
    base_currency: baseCurrency,
    net_worth: netWorthBreakdown.netWorth,
    liquid_net_worth: netWorthBreakdown.liquidNetWorth,
    investment_cash_total: netWorthBreakdown.investmentCashTotal,
    investment_portfolio_value: netWorthBreakdown.investmentPortfolioTotal,
    total_receivables: round2(totalReceivables),
    total_income: round2(totalIncome),
    investment_non_operating_income: round2(investmentNonOperatingIncome),
    total_expense: round2(totalExpense),
    net_cashflow: round2(totalIncome - totalExpense),
    transaction_count: txList.length,
    accounts: accounts.map((a) => {
      const cashBalance = Number(a.current_balance);
      const baseItem = {
        id: a.id,
        name: a.name,
        account_type: a.account_type,
        currency: a.currency,
        current_balance: cashBalance,
        credit_limit: a.credit_limit ? Number(a.credit_limit) : null,
        include_in_net_worth: a.include_in_net_worth !== false,
      };
      if (a.account_type !== "investment") return baseItem;
      const inv = computeAccountInvestmentBreakdown(a, cashBalance, holdings, rates);
      return {
        ...baseItem,
        ledger_balance: inv.ledgerBalance,
        cash_balance: inv.cashBalance,
        holdings_cost_basis: inv.holdingsCostBasis,
        holdings_value: inv.holdingsValue,
        total_value: inv.totalValue,
        holdings_count: inv.holdingsCount,
      };
    }),
    expenses_by_nature: byNature,
    expenses_by_category: Object.values(byCategory).sort((a, b) => b.total - a.total),
  });
}