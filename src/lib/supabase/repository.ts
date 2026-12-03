import type {
  Account,
  AiIngestionLog,
  ApiKeyRecord,
  Debt,
  FinanceDataset,
  Profile,
  Transaction,
} from "@/types/finance";
import type { SupabaseClient } from "@supabase/supabase-js";
import { round2 } from "@/lib/utils/format";

// Recalcula saldos de cuentas en memoria (espejo exacto del trigger SQL de PostgreSQL)
export function recalculateBalancesLocally(
  accounts: Account[],
  transactions: Transaction[]
): Account[] {
  return accounts.map((acc) => {
    let delta = 0;
    for (const tx of transactions) {
      if (tx.status !== "posted" && tx.status !== "reconciled") continue;
      if (tx.account_id === acc.id) {
        if (tx.type === "income") delta += Number(tx.amount) || 0;
        else delta -= Number(tx.amount) || 0;
      }
      if (tx.to_account_id === acc.id && tx.type === "transfer") {
        delta += Number(tx.amount) || 0;
      }
    }
    return {
      ...acc,
      current_balance: round2((Number(acc.initial_balance) || 0) + delta),
    };
  });
}

// Trae todas las transacciones del usuario paginadas en bloques de 1000 para nunca truncar cálculos
async function fetchAllUserTransactions(
  supabase: SupabaseClient,
  userId: string
): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  const pageSize = 1000;
  let from = 0;

  while (from < 10000) {
    const { data, error } = await supabase
      .from("transactions")
      .select("*")
      .eq("user_id", userId)
      .order("transaction_date", { ascending: false })
      .range(from, from + pageSize - 1);

    if (error || !data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }

  return all;
}

// Carga todo el conjunto de datos del usuario autenticado desde Supabase en paralelo
export async function fetchUserDatasetFromSupabase(
  supabase: SupabaseClient,
  userId: string,
  userEmail?: string | null
): Promise<FinanceDataset> {
  const [
    profileRes,
    accountsRes,
    holdingsRes,
    categoriesRes,
    subcategoriesRes,
    tagsRes,
    templatesRes,
    allTransactions,
    txTagsRes,
    budgetsRes,
    plannedRes,
    debtsRes,
    debtPayRes,
    goalsRes,
    listsRes,
    itemsRes,
    rulesRes,
    keysRes,
    logsRes,
    ratesRes,
  ] = await Promise.all([
    supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
    supabase.from("accounts").select("*").eq("user_id", userId).order("created_at"),
    supabase.from("investment_holdings").select("*").eq("user_id", userId),
    supabase.from("categories").select("*").eq("user_id", userId).order("sort_order"),
    supabase.from("subcategories").select("*").eq("user_id", userId),
    supabase.from("tags").select("*").eq("user_id", userId).order("name"),
    supabase.from("templates").select("*").eq("user_id", userId),
    fetchAllUserTransactions(supabase, userId),
    supabase.from("transaction_tags").select("*").eq("user_id", userId),
    supabase.from("budgets").select("*").eq("user_id", userId),
    supabase.from("planned_payments").select("*").eq("user_id", userId).order("next_due_date"),
    supabase.from("debts").select("*").eq("user_id", userId).order("created_at", { ascending: false }),
    supabase.from("debt_payments").select("*").eq("user_id", userId),
    supabase.from("goals").select("*").eq("user_id", userId).order("created_at"),
    supabase.from("shopping_lists").select("*").eq("user_id", userId).order("created_at"),
    supabase.from("shopping_list_items").select("*").eq("user_id", userId),
    supabase.from("automation_rules").select("*").eq("user_id", userId).order("priority"),
    supabase
      .from("api_keys")
      .select("id, user_id, name, key_prefix, scopes, last_used_at, is_active, created_at")
      .eq("user_id", userId)
      .order("created_at", { ascending: false }),
    supabase
      .from("ai_ingestion_logs")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase.from("exchange_rates").select("*").eq("user_id", userId),
  ]);

  const txTagsMap = new Map<string, string[]>();
  for (const row of txTagsRes.data || []) {
    const arr = txTagsMap.get(row.transaction_id) || [];
    arr.push(row.tag_id);
    txTagsMap.set(row.transaction_id, arr);
  }

  const debtPayMap = new Map<string, Debt["payments"]>();
  for (const p of debtPayRes.data || []) {
    const arr = debtPayMap.get(p.debt_id) || [];
    arr.push({
      id: p.id,
      debt_id: p.debt_id,
      transaction_id: p.transaction_id,
      amount: Number(p.amount),
      payment_date: p.payment_date,
      notes: p.notes,
    });
    debtPayMap.set(p.debt_id, arr);
  }

  const profile: Profile = profileRes.data || {
    id: userId,
    full_name: userEmail?.split("@")[0] || "Usuario",
    base_currency: "ARS",
    financial_cycle_start_day: 1,
    hide_amounts: false,
    timezone: "America/Argentina/Buenos_Aires",
    theme: "dark",
  };

  const transactions: Transaction[] = allTransactions.map((t) => ({
    ...(t as unknown as Transaction),
    amount: Number(t.amount),
    exchange_rate_to_base: Number(t.exchange_rate_to_base || 1),
    tag_ids: txTagsMap.get(String(t.id)) || [],
  }));

  const rawAccounts: Account[] = (accountsRes.data || []).map((a) => ({
    ...a,
    initial_balance: Number(a.initial_balance),
    current_balance: Number(a.current_balance),
    credit_limit: a.credit_limit != null ? Number(a.credit_limit) : null,
  }));

  return {
    profile,
    // Sincroniza el saldo mostrado exactamente con inicial + movimientos para consistencia 100% exacta
    accounts: recalculateBalancesLocally(rawAccounts, transactions),
    holdings: (holdingsRes.data || []).map((h) => ({
      ...h,
      quantity: Number(h.quantity),
      avg_buy_price: Number(h.avg_buy_price),
      current_price: Number(h.current_price),
    })),
    categories: categoriesRes.data || [],
    subcategories: subcategoriesRes.data || [],
    tags: tagsRes.data || [],
    templates: (templatesRes.data || []).map((t) => ({
      ...t,
      amount: t.amount != null ? Number(t.amount) : null,
      tag_ids: t.tag_ids || [],
    })),
    transactions,
    budgets: (budgetsRes.data || []).map((b) => ({
      ...b,
      amount_limit: Number(b.amount_limit),
    })),
    plannedPayments: (plannedRes.data || []).map((p) => ({
      ...p,
      amount: Number(p.amount),
    })),
    debts: (debtsRes.data || []).map((d) => ({
      ...d,
      original_amount: Number(d.original_amount),
      remaining_amount: Number(d.remaining_amount),
      payments: debtPayMap.get(d.id) || [],
    })),
    goals: (goalsRes.data || []).map((g) => ({
      ...g,
      target_amount: Number(g.target_amount),
      current_amount: Number(g.current_amount),
    })),
    shoppingLists: listsRes.data || [],
    shoppingListItems: (itemsRes.data || []).map((i) => ({
      ...i,
      estimated_price: Number(i.estimated_price),
    })),
    automationRules: rulesRes.data || [],
    apiKeys: (keysRes.data || []) as ApiKeyRecord[],
    aiLogs: (logsRes.data || []) as AiIngestionLog[],
    exchangeRates: (ratesRes.data || []).map((r) => ({ ...r, rate: Number(r.rate) })),
  };
}