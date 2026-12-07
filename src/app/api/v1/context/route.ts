import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/api/auth";
import { convertToBase, round2 } from "@/lib/utils/format";
import type { ExchangeRate } from "@/types/finance";

// Devuelve el catálogo completo del usuario (cuentas, categorías, subcategorías, etiquetas, tasas y saldos)
// para que Google Antigravity o cualquier agente IA conozca el contexto exacto antes de registrar movimientos.
export async function GET(request: NextRequest) {
  const auth = await authenticateApiKey(request, "read:context");
  if (!auth.ok) return auth.response;

  const { userId, supabase } = auth.ctx;
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [profileRes, accountsRes, categoriesRes, subcategoriesRes, tagsRes, recentTxRes, rulesRes, ratesRes] =
    await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
      supabase
        .from("accounts")
        .select("id, name, account_type, currency, current_balance, credit_limit, closing_day, due_day, include_in_net_worth")
        .eq("user_id", userId)
        .eq("is_archived", false)
        .order("name"),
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
  const accounts = (accountsRes.data || []).map((a) => ({
    ...a,
    current_balance: round2(Number(a.current_balance)),
    credit_limit: a.credit_limit != null ? round2(Number(a.credit_limit)) : null,
  }));

  const categories = categoriesRes.data || [];
  const subcategories = (subcategoriesRes.data || []).map((s) => ({
    ...s,
    category_name: categories.find((c) => c.id === s.category_id)?.name || null,
  }));

  const netWorth = round2(
    accounts
      .filter((a) => a.include_in_net_worth !== false)
      .reduce(
        (sum, a) => sum + convertToBase(a.current_balance, a.currency, baseCurrency, rates),
        0
      )
  );

  const totalReceivables = round2(
    accounts
      .filter((a) => a.account_type === "receivable")
      .reduce(
        (sum, a) => sum + Math.max(0, convertToBase(a.current_balance, a.currency, baseCurrency, rates)),
        0
      )
  );

  return NextResponse.json({
    profile: profileRes.data || {
      base_currency: baseCurrency,
      financial_cycle_start_day: 1,
      timezone: "America/Argentina/Buenos_Aires",
    },
    net_worth: netWorth,
    total_receivables: totalReceivables,
    base_currency: baseCurrency,
    accounts,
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
