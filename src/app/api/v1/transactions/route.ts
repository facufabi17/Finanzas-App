import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/api/auth";
import { applyAutomationRules } from "@/lib/automation/rules-engine";
import { normalizeText } from "@/lib/utils/format";
import type { AutomationRule, Tag, TransactionStatus, TransactionType } from "@/types/finance";

// GET /api/v1/transactions - Consulta movimientos filtrados del usuario autenticado por API Key
export async function GET(request: NextRequest) {
  const auth = await authenticateApiKey(request, "read:transactions");
  if (!auth.ok) return auth.response;

  const { userId, supabase } = auth.ctx;
  const { searchParams } = new URL(request.url);

  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const accountId = searchParams.get("account_id");
  const categoryId = searchParams.get("category_id");
  const type = searchParams.get("type");
  const search = searchParams.get("search");
  const limit = Math.min(Number(searchParams.get("limit") || 50), 200);
  const offset = Math.max(Number(searchParams.get("offset") || 0), 0);

  let query = supabase
    .from("transactions")
    .select("*", { count: "exact" })
    .eq("user_id", userId)
    .order("transaction_date", { ascending: false })
    .range(offset, offset + limit - 1);

  if (from) query = query.gte("transaction_date", new Date(from).toISOString());
  if (to) query = query.lte("transaction_date", new Date(to).toISOString());
  if (accountId) query = query.eq("account_id", accountId);
  if (categoryId) query = query.eq("category_id", categoryId);
  if (type && ["income", "expense", "transfer"].includes(type)) query = query.eq("type", type);
  if (search) query = query.or(`description.ilike.%${search}%,merchant.ilike.%${search}%,notes.ilike.%${search}%`);

  const { data, error, count } = await query;
  if (error) {
    return NextResponse.json({ error: "DB_ERROR", message: error.message }, { status: 500 });
  }

  return NextResponse.json({
    total: count ?? data?.length ?? 0,
    limit,
    offset,
    transactions: data || [],
  });
}

// POST /api/v1/transactions - Crea un ingreso, gasto o transferencia estructurada con idempotencia y reglas
export async function POST(request: NextRequest) {
  const auth = await authenticateApiKey(request, "write:transactions");
  if (!auth.ok) return auth.response;

  const { userId, supabase } = auth.ctx;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Cuerpo JSON inválido." }, { status: 400 });
  }

  const externalRef = typeof body.external_ref === "string" && body.external_ref.trim()
    ? body.external_ref.trim()
    : null;

  // Idempotencia: si ya existe un movimiento con ese external_ref, se devuelve sin duplicar
  if (externalRef) {
    const { data: existing } = await supabase
      .from("transactions")
      .select("*")
      .eq("user_id", userId)
      .eq("external_ref", externalRef)
      .maybeSingle();

    if (existing) {
      return NextResponse.json({
        idempotent: true,
        message: "Movimiento ya registrado previamente con este external_ref.",
        transaction: existing,
      });
    }
  }

  const amount = Number(body.amount);
  if (!amount || Number.isNaN(amount) || amount <= 0) {
    return NextResponse.json(
      { error: "INVALID_AMOUNT", message: "El campo 'amount' debe ser un número mayor a 0." },
      { status: 400 }
    );
  }

  const type = (body.type || "expense") as TransactionType;
  if (!["income", "expense", "transfer"].includes(type)) {
    return NextResponse.json(
      { error: "INVALID_TYPE", message: "El campo 'type' debe ser 'income', 'expense' o 'transfer'." },
      { status: 400 }
    );
  }

  // Carga catálogo del usuario para resolver nombres a IDs y evaluar reglas automáticas
  const [accountsRes, categoriesRes, subcategoriesRes, tagsRes, rulesRes] = await Promise.all([
    supabase.from("accounts").select("*").eq("user_id", userId).eq("is_archived", false),
    supabase.from("categories").select("*").eq("user_id", userId),
    supabase.from("subcategories").select("*").eq("user_id", userId),
    supabase.from("tags").select("*").eq("user_id", userId),
    supabase.from("automation_rules").select("*").eq("user_id", userId).eq("is_active", true),
  ]);

  const accounts = accountsRes.data || [];
  const categories = categoriesRes.data || [];
  const subcategories = subcategoriesRes.data || [];
  const tags = (tagsRes.data || []) as Tag[];
  const rules = (rulesRes.data || []) as AutomationRule[];

  const resolveAccount = (idVal?: unknown, nameVal?: unknown) => {
    if (typeof idVal === "string" && idVal) {
      const byId = accounts.find((a) => a.id === idVal);
      if (byId) return byId;
    }
    if (typeof nameVal === "string" && nameVal.trim()) {
      const norm = normalizeText(nameVal);
      const exact = accounts.find((a) => normalizeText(a.name) === norm);
      if (exact) return exact;
      return accounts.find((a) => normalizeText(a.name).includes(norm)) || null;
    }
    return null;
  };

  const account = resolveAccount(body.account_id, body.account_name) || accounts[0] || null;
  if (!account) {
    return NextResponse.json(
      { error: "ACCOUNT_NOT_FOUND", message: "No se encontró ninguna cuenta válida para registrar el movimiento." },
      { status: 400 }
    );
  }

  const toAccount = type === "transfer"
    ? resolveAccount(body.to_account_id, body.to_account_name)
    : null;

  let categoryId: string | null = null;
  if (typeof body.category_id === "string" && body.category_id) {
    categoryId = body.category_id;
  } else if (typeof body.category_name === "string" && body.category_name.trim()) {
    const norm = normalizeText(body.category_name);
    const cat =
      categories.find((c) => normalizeText(c.name) === norm) ||
      categories.find((c) => normalizeText(c.name).includes(norm));
    categoryId = cat?.id || null;
  }

  let subcategoryId: string | null = null;
  if (typeof body.subcategory_id === "string" && body.subcategory_id) {
    subcategoryId = body.subcategory_id;
  } else if (typeof body.subcategory_name === "string" && body.subcategory_name.trim()) {
    const norm = normalizeText(body.subcategory_name);
    const sub = subcategories.find((s) => normalizeText(s.name).includes(norm));
    subcategoryId = sub?.id || null;
  }

  // Resolución de etiquetas por nombre o ID
  const tagIds: string[] = [];
  if (Array.isArray(body.tags)) {
    for (const t of body.tags) {
      if (typeof t !== "string") continue;
      const found = tags.find((x) => x.id === t || normalizeText(x.name) === normalizeText(t));
      if (found) tagIds.push(found.id);
    }
  }

  const autoApplyRules = body.auto_apply_rules !== false;
  let candidate = {
    account_id: account.id,
    to_account_id: toAccount?.id || null,
    category_id: categoryId,
    subcategory_id: subcategoryId,
    amount,
    type,
    description: typeof body.description === "string" ? body.description.trim() : "",
    merchant: typeof body.merchant === "string" ? body.merchant.trim() : null,
    notes: typeof body.notes === "string" ? body.notes.trim() : null,
    status: (typeof body.status === "string" ? body.status : "posted") as TransactionStatus,
    tag_ids: tagIds,
  };

  let matchedRules: string[] = [];
  if (autoApplyRules && rules.length > 0) {
    const applied = applyAutomationRules(candidate, rules, "on_create", tags);
    candidate = {
      ...candidate,
      ...applied.candidate,
      to_account_id: applied.candidate.to_account_id ?? null,
      category_id: applied.candidate.category_id ?? null,
      subcategory_id: applied.candidate.subcategory_id ?? null,
      merchant: applied.candidate.merchant ?? null,
      notes: applied.candidate.notes ?? null,
      status: applied.candidate.status || "posted",
      tag_ids: applied.candidate.tag_ids || [],
    };
    matchedRules = applied.matchedRuleNames;
  }

  const txDate = typeof body.date === "string" && body.date
    ? new Date(body.date).toISOString()
    : new Date().toISOString();

  const { data: inserted, error: insertErr } = await supabase
    .from("transactions")
    .insert({
      user_id: userId,
      account_id: candidate.account_id,
      to_account_id: candidate.to_account_id,
      category_id: candidate.type === "transfer" ? null : candidate.category_id,
      subcategory_id: candidate.type === "transfer" ? null : candidate.subcategory_id,
      amount: candidate.amount,
      currency: typeof body.currency === "string" && body.currency ? body.currency.toUpperCase() : account.currency,
      exchange_rate_to_base: Number(body.exchange_rate_to_base || 1),
      type: candidate.type,
      description: candidate.description || candidate.merchant || "Movimiento API",
      merchant: candidate.merchant,
      notes: candidate.notes,
      transaction_date: txDate,
      status: candidate.status,
      source: "ai_api",
      external_ref: externalRef,
    })
    .select("*")
    .single();

  if (insertErr || !inserted) {
    return NextResponse.json(
      { error: "INSERT_FAILED", message: insertErr?.message || "No se pudo guardar el movimiento." },
      { status: 500 }
    );
  }

  if (candidate.tag_ids.length > 0) {
    await supabase.from("transaction_tags").insert(
      candidate.tag_ids.map((tid) => ({
        transaction_id: inserted.id,
        tag_id: tid,
        user_id: userId,
      }))
    );
  }

  // Lee el saldo actualizado automáticamente por el trigger de PostgreSQL
  const { data: updatedAccount } = await supabase
    .from("accounts")
    .select("id, name, currency, current_balance")
    .eq("id", inserted.account_id)
    .single();

  return NextResponse.json(
    {
      idempotent: false,
      transaction: inserted,
      matched_rules: matchedRules,
      account_balance: updatedAccount,
    },
    { status: 201 }
  );
}
