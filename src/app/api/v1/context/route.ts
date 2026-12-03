import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/api/auth";

// Devuelve todo el catálogo del usuario (cuentas, categorías, subcategorías, etiquetas, saldos y resumen reciente)
// para que un asistente o agente IA conozca exactamente dónde y cómo registrar movimientos.
export async function GET(request: NextRequest) {
  const auth = await authenticateApiKey(request, "read:context");
  if (!auth.ok) return auth.response;

  const { userId, supabase } = auth.ctx;
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const [profileRes, accountsRes, categoriesRes, subcategoriesRes, tagsRes, recentTxRes, rulesRes] =
    await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
      supabase
        .from("accounts")
        .select("id, name, account_type, currency, current_balance, credit_limit, closing_day, due_day")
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
        .eq("is_hidden", false),
      supabase.from("tags").select("id, name, color").eq("user_id", userId).order("name"),
      supabase
        .from("transactions")
        .select("id, account_id, to_account_id, category_id, amount, currency, type, description, merchant, transaction_date")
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
    ]);

  return NextResponse.json({
    profile: profileRes.data || {
      base_currency: "ARS",
      financial_cycle_start_day: 1,
      timezone: "America/Argentina/Buenos_Aires",
    },
    accounts: accountsRes.data || [],
    categories: categoriesRes.data || [],
    subcategories: subcategoriesRes.data || [],
    tags: tagsRes.data || [],
    active_rules: rulesRes.data || [],
    recent_transactions: recentTxRes.data || [],
    instructions_for_ai:
      "Usa los nombres exactos o IDs de accounts, categories y tags al invocar POST /api/v1/transactions o envía texto natural a POST /api/v1/ai/ingest.",
  });
}
