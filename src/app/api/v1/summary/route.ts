import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/api/auth";
import { convertToBase, getFinancialCycleRange } from "@/lib/utils/format";
import type { ExchangeRate } from "@/types/finance";

// Resumen financiero mensual/ciclo, patrimonio neto y desglose por cuenta, categoría y naturaleza
export async function GET(request: NextRequest) {
  const auth = await authenticateApiKey(request, "read:summary");
  if (!auth.ok) return auth.response;

  const { userId, supabase } = auth.ctx;
  const { searchParams } = new URL(request.url);
  const fromParam = searchParams.get("from");
  const toParam = searchParams.get("to");

  const [profileRes, accountsRes, categoriesRes, ratesRes] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.from("accounts").select("*").eq("user_id", userId).eq("is_archived", false),
    supabase.from("categories").select("*").eq("user_id", userId),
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

  const accounts = accountsRes.data || [];
  const categories = categoriesRes.data || [];
  const txList = transactions || [];

  const netWorth = accounts
    .filter((a) => a.include_in_net_worth !== false)
    .reduce(
      (sum, a) => sum + convertToBase(Number(a.current_balance), a.currency, baseCurrency, rates),
      0
    );

  // Suma consolidada de saldos pendientes por cobrar en cuentas 'receivable'
  const totalReceivables = accounts
    .filter((a) => a.account_type === "receivable")
    .reduce(
      (sum, a) => sum + Math.max(0, convertToBase(Number(a.current_balance), a.currency, baseCurrency, rates)),
      0
    );

  let totalIncome = 0;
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
      totalIncome += baseAmt;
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
    net_worth: Math.round(netWorth * 100) / 100,
    total_receivables: Math.round(totalReceivables * 100) / 100,
    total_income: Math.round(totalIncome * 100) / 100,
    total_expense: Math.round(totalExpense * 100) / 100,
    net_cashflow: Math.round((totalIncome - totalExpense) * 100) / 100,
    transaction_count: txList.length,
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      account_type: a.account_type,
      currency: a.currency,
      current_balance: Number(a.current_balance),
      credit_limit: a.credit_limit ? Number(a.credit_limit) : null,
      include_in_net_worth: a.include_in_net_worth !== false,
    })),
    expenses_by_nature: byNature,
    expenses_by_category: Object.values(byCategory).sort((a, b) => b.total - a.total),
  });
}