import type { AuthenticatedApiContext } from "@/lib/api/auth";
import { applyAutomationRules } from "@/lib/automation/rules-engine";
import { computeHoldingMetrics } from "@/lib/finance/investments";
import { normalizeText, round2 } from "@/lib/utils/format";
import type { AutomationRule, Tag, TransactionStatus, TransactionType } from "@/types/finance";
import {
  errResult,
  fetchAccountBalances,
  okResult,
  parseIsoDate,
  requireReadScope,
  requireWriteScope,
  resolveAccountRef,
  resolveCategoryRef,
  resolveSubcategoryRef,
  resolveTagRefs,
  type McpToolResult,
} from "./resolvers";

// -----------------------------------------------------------------------------
// 1. TRANSACCIONES: LISTAR, CREAR, ACTUALIZAR Y ELIMINAR
// -----------------------------------------------------------------------------
export async function handleListTransactions(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const denied = requireReadScope(ctx);
  if (denied) return denied;

  const { userId, supabase } = ctx;
  const limit = Math.min(Math.max(Number(args.limit || 50), 1), 200);
  const offset = Math.max(Number(args.offset || 0), 0);

  let accountFilterId: string | null = null;
  if (typeof args.account === "string" && args.account.trim()) {
    const acc = await resolveAccountRef(ctx, args.account, true);
    if (!acc) return errResult(`No se encontró la cuenta '${args.account}'.`);
    accountFilterId = acc.id;
  }

  let categoryFilterId: string | null = null;
  if (typeof args.category === "string" && args.category.trim()) {
    const cat = await resolveCategoryRef(ctx, args.category);
    if (!cat) return errResult(`No se encontró la categoría '${args.category}'.`);
    categoryFilterId = cat.id;
  }

  let subcategoryFilterId: string | null = null;
  if (typeof args.subcategory === "string" && args.subcategory.trim()) {
    const sub = await resolveSubcategoryRef(ctx, args.subcategory, categoryFilterId);
    if (!sub) return errResult(`No se encontró la subcategoría '${args.subcategory}'.`);
    subcategoryFilterId = sub.id;
  }

  let tagFilterTxIds: string[] | null = null;
  if (typeof args.tag === "string" && args.tag.trim()) {
    const matchedTags = await resolveTagRefs(ctx, [args.tag], false);
    if (matchedTags.length === 0) return errResult(`No se encontró la etiqueta '${args.tag}'.`);
    const { data: txTags } = await supabase
      .from("transaction_tags")
      .select("transaction_id")
      .eq("user_id", userId)
      .eq("tag_id", matchedTags[0].id);
    tagFilterTxIds = (txTags || []).map((t) => t.transaction_id);
    if (tagFilterTxIds.length === 0) {
      return okResult({ total: 0, limit, offset, transactions: [] });
    }
  }

  let query = supabase
    .from("transactions")
    .select("*", { count: "exact" })
    .eq("user_id", userId)
    .order("transaction_date", { ascending: false })
    .range(offset, offset + limit - 1);

  if (typeof args.from === "string" && args.from.trim()) {
    const iso = parseIsoDate(args.from);
    if (iso) query = query.gte("transaction_date", iso);
  }
  if (typeof args.to === "string" && args.to.trim()) {
    const trimmed = args.to.trim();
    const iso = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
      ? `${trimmed}T23:59:59.999Z`
      : parseIsoDate(trimmed);
    if (iso) query = query.lte("transaction_date", iso);
  }
  if (accountFilterId) {
    query = query.or(`account_id.eq.${accountFilterId},to_account_id.eq.${accountFilterId}`);
  }
  if (categoryFilterId) query = query.eq("category_id", categoryFilterId);
  if (subcategoryFilterId) query = query.eq("subcategory_id", subcategoryFilterId);
  if (tagFilterTxIds) query = query.in("id", tagFilterTxIds);
  if (typeof args.type === "string" && ["income", "expense", "transfer"].includes(args.type)) {
    query = query.eq("type", args.type);
  }
  if (typeof args.status === "string" && ["posted", "planned", "reconciled"].includes(args.status)) {
    query = query.eq("status", args.status);
  }
  if (typeof args.min_amount === "number") query = query.gte("amount", args.min_amount);
  if (typeof args.max_amount === "number") query = query.lte("amount", args.max_amount);
  if (typeof args.search === "string" && args.search.trim()) {
    const q = args.search.trim().replace(/[,%]/g, " ");
    query = query.or(`description.ilike.%${q}%,merchant.ilike.%${q}%,notes.ilike.%${q}%`);
  }

  const { data: rows, error, count } = await query;
  if (error) return errResult(error.message);

  const txIds = (rows || []).map((r) => r.id);
  const [accountsRes, catsRes, subsRes, tagsRes, txTagsRes] = await Promise.all([
    supabase.from("accounts").select("id, name").eq("user_id", userId),
    supabase.from("categories").select("id, name").eq("user_id", userId),
    supabase.from("subcategories").select("id, name").eq("user_id", userId),
    supabase.from("tags").select("id, name").eq("user_id", userId),
    txIds.length > 0
      ? supabase
          .from("transaction_tags")
          .select("transaction_id, tag_id")
          .eq("user_id", userId)
          .in("transaction_id", txIds)
      : Promise.resolve({ data: [] as Array<{ transaction_id: string; tag_id: string }> }),
  ]);

  const accMap = new Map((accountsRes.data || []).map((a) => [a.id, a.name]));
  const catMap = new Map((catsRes.data || []).map((c) => [c.id, c.name]));
  const subMap = new Map((subsRes.data || []).map((s) => [s.id, s.name]));
  const tagMap = new Map((tagsRes.data || []).map((t) => [t.id, t.name]));

  const txTagsMap = new Map<string, string[]>();
  for (const row of txTagsRes.data || []) {
    const arr = txTagsMap.get(row.transaction_id) || [];
    arr.push(row.tag_id);
    txTagsMap.set(row.transaction_id, arr);
  }

  const enriched = (rows || []).map((tx) => {
    const tIds = txTagsMap.get(tx.id) || [];
    return {
      ...tx,
      amount: Number(tx.amount),
      exchange_rate_to_base: Number(tx.exchange_rate_to_base),
      account_name: accMap.get(tx.account_id) || null,
      to_account_name: tx.to_account_id ? accMap.get(tx.to_account_id) || null : null,
      category_name: tx.category_id ? catMap.get(tx.category_id) || null : null,
      subcategory_name: tx.subcategory_id ? subMap.get(tx.subcategory_id) || null : null,
      tag_ids: tIds,
      tag_names: tIds.map((id) => tagMap.get(id)).filter(Boolean),
    };
  });

  return okResult({
    total: count ?? enriched.length,
    limit,
    offset,
    transactions: enriched,
  });
}

export async function handleCreateTransaction(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  const { userId, supabase } = ctx;
  const type = args.type as TransactionType;
  if (!["income", "expense", "transfer"].includes(type)) {
    return errResult("El campo 'type' debe ser 'income', 'expense' o 'transfer'.");
  }

  const amount = Number(args.amount);
  if (!amount || Number.isNaN(amount) || amount <= 0) {
    return errResult("El campo 'amount' debe ser un número mayor a 0.");
  }

  const externalRef =
    typeof args.external_ref === "string" && args.external_ref.trim()
      ? args.external_ref.trim()
      : null;

  if (externalRef) {
    const { data: existing } = await supabase
      .from("transactions")
      .select("*")
      .eq("user_id", userId)
      .eq("external_ref", externalRef)
      .maybeSingle();
    if (existing) {
      return okResult({
        idempotent: true,
        message: `Ya existe un movimiento con external_ref="${externalRef}".`,
        transaction: existing,
      });
    }
  }

  const accountRef = typeof args.account === "string" ? args.account : "";
  const account = await resolveAccountRef(ctx, accountRef, false);
  if (!account) {
    return errResult(`No se encontró la cuenta origen '${accountRef}'.`);
  }

  let toAccountId: string | null = null;
  if (type === "transfer") {
    if (typeof args.to_account !== "string" || !args.to_account.trim()) {
      return errResult("Para una transferencia debes indicar 'to_account' (ID o nombre de cuenta destino).");
    }
    const toAcc = await resolveAccountRef(ctx, args.to_account, false);
    if (!toAcc) return errResult(`No se encontró la cuenta destino '${args.to_account}'.`);
    if (toAcc.id === account.id) {
      return errResult("La cuenta origen y destino no pueden ser la misma.");
    }
    toAccountId = toAcc.id;
  }

  let categoryId: string | null = null;
  let subcategoryId: string | null = null;
  if (type !== "transfer") {
    if (typeof args.category === "string" && args.category.trim()) {
      const cat = await resolveCategoryRef(ctx, args.category);
      if (!cat) return errResult(`No se encontró la categoría '${args.category}'.`);
      categoryId = cat.id;
    }
    if (typeof args.subcategory === "string" && args.subcategory.trim()) {
      const sub = await resolveSubcategoryRef(ctx, args.subcategory, categoryId);
      if (!sub) return errResult(`No se encontró la subcategoría '${args.subcategory}'.`);
      subcategoryId = sub.id;
      if (!categoryId) categoryId = sub.category_id;
    }
  }

  const tagRefs = Array.isArray(args.tags)
    ? args.tags.filter((t): t is string => typeof t === "string")
    : [];
  const resolvedTags = await resolveTagRefs(ctx, tagRefs, true);

  let candidate = {
    account_id: account.id,
    to_account_id: toAccountId,
    category_id: categoryId,
    subcategory_id: subcategoryId,
    amount,
    type,
    description: typeof args.description === "string" ? args.description.trim() : "",
    merchant: typeof args.merchant === "string" ? args.merchant.trim() || null : null,
    notes: typeof args.notes === "string" ? args.notes.trim() || null : null,
    status: (typeof args.status === "string" ? args.status : "posted") as TransactionStatus,
    tag_ids: resolvedTags.map((t) => t.id),
  };

  let matchedRules: string[] = [];
  if (args.auto_apply_rules === true) {
    const [rulesRes, allTagsRes] = await Promise.all([
      supabase.from("automation_rules").select("*").eq("user_id", userId).eq("is_active", true),
      supabase.from("tags").select("*").eq("user_id", userId),
    ]);
    const rules = (rulesRes.data || []) as AutomationRule[];
    const allTags = (allTagsRes.data || []) as Tag[];
    if (rules.length > 0) {
      const applied = applyAutomationRules(candidate, rules, "on_create", allTags);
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
  }

  const txDate =
    typeof args.date === "string" && args.date.trim()
      ? parseIsoDate(args.date) || new Date().toISOString()
      : new Date().toISOString();

  const { data: inserted, error: insertErr } = await supabase
    .from("transactions")
    .insert({
      user_id: userId,
      account_id: candidate.account_id,
      to_account_id: candidate.type === "transfer" ? candidate.to_account_id : null,
      category_id: candidate.type === "transfer" ? null : candidate.category_id,
      subcategory_id: candidate.type === "transfer" ? null : candidate.subcategory_id,
      amount: candidate.amount,
      currency:
        typeof args.currency === "string" && args.currency.trim()
          ? args.currency.trim().toUpperCase()
          : account.currency,
      exchange_rate_to_base:
        typeof args.exchange_rate_to_base === "number" && args.exchange_rate_to_base > 0
          ? args.exchange_rate_to_base
          : 1,
      type: candidate.type,
      description: candidate.description || candidate.merchant || "Movimiento MCP",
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
    return errResult(insertErr?.message || "No se pudo crear el movimiento.");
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

  const balances = await fetchAccountBalances(ctx, [inserted.account_id, inserted.to_account_id]);
  return okResult({
    created: true,
    transaction: { ...inserted, amount: Number(inserted.amount), tag_ids: candidate.tag_ids },
    matched_rules: matchedRules,
    account_balances: balances,
  });
}

export async function handleUpdateTransaction(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  const { userId, supabase } = ctx;
  const id = typeof args.id === "string" ? args.id.trim() : "";
  if (!id) return errResult("El campo 'id' del movimiento es obligatorio.");

  const { data: existing, error: fetchErr } = await supabase
    .from("transactions")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();

  if (fetchErr || !existing) {
    return errResult(`No se encontró ningún movimiento con id '${id}'.`);
  }

  const patch: Record<string, unknown> = {};
  const finalType = (typeof args.type === "string" ? args.type : existing.type) as TransactionType;
  if (args.type !== undefined) {
    if (!["income", "expense", "transfer"].includes(finalType)) {
      return errResult("El campo 'type' debe ser 'income', 'expense' o 'transfer'.");
    }
    patch.type = finalType;
  }

  if (args.amount !== undefined) {
    const amt = Number(args.amount);
    if (!amt || Number.isNaN(amt) || amt <= 0) {
      return errResult("El campo 'amount' debe ser un número mayor a 0.");
    }
    patch.amount = amt;
  }

  if (typeof args.account === "string" && args.account.trim()) {
    const acc = await resolveAccountRef(ctx, args.account, true);
    if (!acc) return errResult(`No se encontró la cuenta origen '${args.account}'.`);
    patch.account_id = acc.id;
  }

  if (args.to_account !== undefined) {
    if (args.to_account === null || args.to_account === "") {
      patch.to_account_id = null;
    } else if (typeof args.to_account === "string") {
      const toAcc = await resolveAccountRef(ctx, args.to_account, true);
      if (!toAcc) return errResult(`No se encontró la cuenta destino '${args.to_account}'.`);
      patch.to_account_id = toAcc.id;
    }
  }

  const effectiveAccountId = (patch.account_id as string | undefined) || existing.account_id;
  const effectiveToAccountId =
    patch.to_account_id !== undefined ? (patch.to_account_id as string | null) : existing.to_account_id;

  if (finalType === "transfer" && effectiveToAccountId && effectiveToAccountId === effectiveAccountId) {
    return errResult("La cuenta origen y destino no pueden ser iguales en una transferencia.");
  }

  if (finalType === "transfer") {
    patch.category_id = null;
    patch.subcategory_id = null;
  } else {
    if (args.type !== undefined) {
      patch.to_account_id = null;
    }
    let resolvedCatId = existing.category_id as string | null;
    if (args.category !== undefined) {
      if (args.category === null || args.category === "") {
        patch.category_id = null;
        patch.subcategory_id = null;
        resolvedCatId = null;
      } else if (typeof args.category === "string") {
        const cat = await resolveCategoryRef(ctx, args.category);
        if (!cat) return errResult(`No se encontró la categoría '${args.category}'.`);
        patch.category_id = cat.id;
        resolvedCatId = cat.id;
      }
    }
    if (args.subcategory !== undefined) {
      if (args.subcategory === null || args.subcategory === "") {
        patch.subcategory_id = null;
      } else if (typeof args.subcategory === "string") {
        const sub = await resolveSubcategoryRef(ctx, args.subcategory, resolvedCatId);
        if (!sub) return errResult(`No se encontró la subcategoría '${args.subcategory}'.`);
        patch.subcategory_id = sub.id;
        if (args.category === undefined && !resolvedCatId) {
          patch.category_id = sub.category_id;
        }
      }
    }
  }

  if (typeof args.currency === "string" && args.currency.trim()) {
    patch.currency = args.currency.trim().toUpperCase();
  }
  if (typeof args.exchange_rate_to_base === "number" && args.exchange_rate_to_base > 0) {
    patch.exchange_rate_to_base = args.exchange_rate_to_base;
  }
  if (typeof args.description === "string") patch.description = args.description.trim();
  if (args.merchant !== undefined) {
    patch.merchant = typeof args.merchant === "string" ? args.merchant.trim() || null : null;
  }
  if (args.notes !== undefined) {
    patch.notes = typeof args.notes === "string" ? args.notes.trim() || null : null;
  }
  if (typeof args.date === "string" && args.date.trim()) {
    const iso = parseIsoDate(args.date);
    if (!iso) return errResult(`Fecha inválida: '${args.date}'.`);
    patch.transaction_date = iso;
  }
  if (typeof args.status === "string" && ["posted", "planned", "reconciled"].includes(args.status)) {
    patch.status = args.status;
  }

  let updated = existing;
  if (Object.keys(patch).length > 0) {
    const { data, error } = await supabase
      .from("transactions")
      .update(patch)
      .eq("id", id)
      .eq("user_id", userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar el movimiento.");
    updated = data;
  }

  let updatedTagIds: string[] | undefined;
  if (Array.isArray(args.tags)) {
    const tagRefs = args.tags.filter((t): t is string => typeof t === "string");
    const resolvedTags = await resolveTagRefs(ctx, tagRefs, true);
    await supabase
      .from("transaction_tags")
      .delete()
      .eq("transaction_id", id)
      .eq("user_id", userId);
    if (resolvedTags.length > 0) {
      await supabase.from("transaction_tags").insert(
        resolvedTags.map((t) => ({ transaction_id: id, tag_id: t.id, user_id: userId }))
      );
    }
    updatedTagIds = resolvedTags.map((t) => t.id);
  }

  const balances = await fetchAccountBalances(ctx, [
    existing.account_id,
    existing.to_account_id,
    updated.account_id,
    updated.to_account_id,
  ]);

  return okResult({
    updated: true,
    transaction: {
      ...updated,
      amount: Number(updated.amount),
      ...(updatedTagIds ? { tag_ids: updatedTagIds } : {}),
    },
    account_balances: balances,
  });
}

export async function handleDeleteTransaction(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  const { userId, supabase } = ctx;
  const ids: string[] = [];
  if (typeof args.id === "string" && args.id.trim()) ids.push(args.id.trim());
  if (Array.isArray(args.ids)) {
    for (const item of args.ids) {
      if (typeof item === "string" && item.trim()) ids.push(item.trim());
    }
  }
  const uniqueIds = Array.from(new Set(ids));
  if (uniqueIds.length === 0) {
    return errResult("Debes especificar 'id' o 'ids' con al menos un UUID de movimiento.");
  }

  const { data: toDelete, error: findErr } = await supabase
    .from("transactions")
    .select("id, account_id, to_account_id, amount, description")
    .eq("user_id", userId)
    .in("id", uniqueIds);

  if (findErr) return errResult(findErr.message);
  if (!toDelete || toDelete.length === 0) {
    return errResult("No se encontraron movimientos con los IDs indicados.");
  }

  const foundIds = toDelete.map((t) => t.id);
  const { error: delErr } = await supabase
    .from("transactions")
    .delete()
    .eq("user_id", userId)
    .in("id", foundIds);

  if (delErr) return errResult(delErr.message);

  const affectedAccounts = toDelete.flatMap((t) => [t.account_id, t.to_account_id]);
  const balances = await fetchAccountBalances(ctx, affectedAccounts);

  return okResult({
    deleted_count: foundIds.length,
    deleted_ids: foundIds,
    account_balances: balances,
  });
}

// -----------------------------------------------------------------------------
// 2. CUENTAS (LISTAR, CREAR, EDITAR, AJUSTAR SALDO, ARCHIVAR, ELIMINAR)
// -----------------------------------------------------------------------------
export async function handleManageAccount(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    let query = ctx.supabase
      .from("accounts")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("name");
    if (!args.include_archived) query = query.eq("is_archived", false);
    const { data, error } = await query;
    if (error) return errResult(error.message);
    return okResult({
      accounts: (data || []).map((a) => ({
        ...a,
        initial_balance: Number(a.initial_balance),
        current_balance: Number(a.current_balance),
        credit_limit: a.credit_limit != null ? Number(a.credit_limit) : null,
      })),
    });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  if (action === "create") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    const accountType = typeof args.account_type === "string" ? args.account_type : "bank";
    if (!name) return errResult("El campo 'name' es obligatorio para crear una cuenta.");
    const validTypes = ["bank", "wallet", "cash", "credit_card", "investment", "receivable", "other"];
    if (!validTypes.includes(accountType)) {
      return errResult(`Tipo de cuenta inválido. Valores válidos: ${validTypes.join(", ")}`);
    }

    const initialBalance = typeof args.initial_balance === "number" ? args.initial_balance : 0;
    const includeInNetWorth =
      typeof args.include_in_net_worth === "boolean"
        ? args.include_in_net_worth
        : accountType !== "receivable";

    const { data, error } = await ctx.supabase
      .from("accounts")
      .insert({
        user_id: ctx.userId,
        name,
        account_type: accountType,
        currency:
          typeof args.currency === "string" && args.currency.trim()
            ? args.currency.trim().toUpperCase()
            : "ARS",
        initial_balance: initialBalance,
        current_balance: initialBalance,
        credit_limit: typeof args.credit_limit === "number" ? args.credit_limit : null,
        closing_day: typeof args.closing_day === "number" ? args.closing_day : null,
        due_day: typeof args.due_day === "number" ? args.due_day : null,
        color: typeof args.color === "string" && args.color.trim() ? args.color.trim() : "#10b981",
        icon: typeof args.icon === "string" && args.icon.trim() ? args.icon.trim() : "wallet",
        include_in_net_worth: includeInNetWorth,
        is_archived: false,
      })
      .select("*")
      .single();

    if (error || !data) return errResult(error?.message || "No se pudo crear la cuenta.");
    return okResult({ created: true, account: data });
  }

  const targetRef = typeof args.id === "string" ? args.id.trim() : "";
  if (!targetRef) return errResult("Debes indicar 'id' (UUID o nombre de la cuenta).");
  const existing = await resolveAccountRef(ctx, targetRef, true);
  if (!existing) return errResult(`No se encontró la cuenta '${targetRef}'.`);

  if (action === "adjust_balance") {
    if (typeof args.target_balance !== "number" || Number.isNaN(args.target_balance)) {
      return errResult("Para 'adjust_balance' debes indicar 'target_balance' (número).");
    }
    const diff = round2(args.target_balance - Number(existing.current_balance));
    const newInitial = round2(Number(existing.initial_balance) + diff);
    const { data, error } = await ctx.supabase
      .from("accounts")
      .update({ initial_balance: newInitial })
      .eq("id", existing.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo ajustar el saldo.");
    return okResult({
      adjusted: true,
      previous_balance: Number(existing.current_balance),
      new_balance: Number(data.current_balance),
      difference: diff,
      account: data,
    });
  }

  if (action === "archive") {
    const isArchived = typeof args.is_archived === "boolean" ? args.is_archived : true;
    const { data, error } = await ctx.supabase
      .from("accounts")
      .update({ is_archived: isArchived })
      .eq("id", existing.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo archivar/reactivar la cuenta.");
    return okResult({ updated: true, account: data });
  }

  if (action === "update") {
    const patch: Record<string, unknown> = {};
    if (typeof args.name === "string" && args.name.trim()) patch.name = args.name.trim();
    if (typeof args.account_type === "string") patch.account_type = args.account_type;
    if (typeof args.currency === "string" && args.currency.trim()) {
      patch.currency = args.currency.trim().toUpperCase();
    }
    if (typeof args.initial_balance === "number") patch.initial_balance = args.initial_balance;
    if (args.credit_limit !== undefined) patch.credit_limit = args.credit_limit;
    if (args.closing_day !== undefined) patch.closing_day = args.closing_day;
    if (args.due_day !== undefined) patch.due_day = args.due_day;
    if (typeof args.color === "string" && args.color.trim()) patch.color = args.color.trim();
    if (typeof args.icon === "string" && args.icon.trim()) patch.icon = args.icon.trim();
    if (typeof args.include_in_net_worth === "boolean") {
      patch.include_in_net_worth = args.include_in_net_worth;
    }
    if (typeof args.is_archived === "boolean") patch.is_archived = args.is_archived;

    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");
    const { data, error } = await ctx.supabase
      .from("accounts")
      .update(patch)
      .eq("id", existing.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar la cuenta.");
    return okResult({ updated: true, account: data });
  }

  if (action === "delete") {
    const { error } = await ctx.supabase
      .from("accounts")
      .delete()
      .eq("id", existing.id)
      .eq("user_id", ctx.userId);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, id: existing.id, name: existing.name });
  }

  return errResult(`Acción no soportada en finanzas_manage_account: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 3. INVERSIONES / HOLDINGS (Valuación, Rescates FCI y Rentas/Cupones no operativos)
// -----------------------------------------------------------------------------
async function resolveInvestmentHolding(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
) {
  const id = typeof args.id === "string" ? args.id.trim() : "";
  if (id) {
    const { data } = await ctx.supabase
      .from("investment_holdings")
      .select("*")
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .maybeSingle();
    return data;
  }

  const symbol = typeof args.symbol === "string" ? args.symbol.trim().toUpperCase() : "";
  if (!symbol) return null;

  let query = ctx.supabase
    .from("investment_holdings")
    .select("*")
    .eq("user_id", ctx.userId)
    .eq("symbol", symbol);

  if (typeof args.account === "string" && args.account.trim()) {
    const acc = await resolveAccountRef(ctx, args.account, true);
    if (acc) query = query.eq("account_id", acc.id);
  }

  const { data } = await query.limit(1).maybeSingle();
  return data;
}

export async function handleManageInvestment(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    let query = ctx.supabase
      .from("investment_holdings")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("symbol");
    if (typeof args.account === "string" && args.account.trim()) {
      const acc = await resolveAccountRef(ctx, args.account, true);
      if (!acc) return errResult(`No se encontró la cuenta '${args.account}'.`);
      query = query.eq("account_id", acc.id);
    }
    const { data, error } = await query;
    if (error) return errResult(error.message);
    const holdings = (data || []).map((h) => {
      const m = computeHoldingMetrics({
        quantity: Number(h.quantity),
        avg_buy_price: Number(h.avg_buy_price),
        current_price: Number(h.current_price),
      });
      return {
        ...h,
        quantity: m.quantity,
        avg_buy_price: m.avgBuyPrice,
        current_price: m.currentPrice,
        market_value: m.marketValue,
        cost_basis: m.costBasis,
        unrealized_pnl: m.unrealizedPnl,
        unrealized_pnl_pct: round2(m.unrealizedPnlPct),
      };
    });
    return okResult({ holdings });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  if (action === "create") {
    const accountRef = typeof args.account === "string" ? args.account : "";
    const acc = await resolveAccountRef(ctx, accountRef, false);
    if (!acc) return errResult(`No se encontró la cuenta de inversión '${accountRef}'.`);
    const symbol = typeof args.symbol === "string" ? args.symbol.trim().toUpperCase() : "";
    const assetName = typeof args.asset_name === "string" ? args.asset_name.trim() : symbol;
    if (!symbol) return errResult("El campo 'symbol' es obligatorio.");

    const { data, error } = await ctx.supabase
      .from("investment_holdings")
      .insert({
        user_id: ctx.userId,
        account_id: acc.id,
        symbol,
        asset_name: assetName,
        asset_type: typeof args.asset_type === "string" ? args.asset_type : "stock",
        quantity: typeof args.quantity === "number" ? args.quantity : 0,
        avg_buy_price: typeof args.avg_buy_price === "number" ? args.avg_buy_price : 0,
        current_price:
          typeof args.current_price === "number"
            ? args.current_price
            : typeof args.avg_buy_price === "number"
              ? args.avg_buy_price
              : 0,
        currency:
          typeof args.currency === "string" && args.currency.trim()
            ? args.currency.trim().toUpperCase()
            : acc.currency,
      })
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo crear el activo de inversión.");
    return okResult({ created: true, holding: data });
  }

  // Acción específica para registrar renta o cupón explícito en cuenta de inversión sin inflar ingresos operativos
  if (action === "register_yield") {
    const amount = Number(args.amount);
    if (!amount || Number.isNaN(amount) || amount <= 0) {
      return errResult("Para 'register_yield' debes indicar 'amount' mayor a 0.");
    }

    const holding = await resolveInvestmentHolding(ctx, args);
    let targetAccountId = holding?.account_id || "";
    let targetCurrency = holding?.currency || "";
    if (!targetAccountId) {
      const accountRef = typeof args.account === "string" ? args.account.trim() : "";
      if (!accountRef) {
        return errResult("Indicá 'account' o el 'id'/'symbol' de la tenencia para acreditar la renta/cupón.");
      }
      const acc = await resolveAccountRef(ctx, accountRef, false);
      if (!acc) return errResult(`No se encontró la cuenta '${accountRef}'.`);
      targetAccountId = acc.id;
      targetCurrency = acc.currency;
    }

    const invCategory = await resolveCategoryRef(ctx, "Inversiones");
    const extraTags = Array.isArray(args.tags)
      ? args.tags.filter((t): t is string => typeof t === "string")
      : [];
    const resolvedTags = await resolveTagRefs(
      ctx,
      Array.from(new Set(["renta-inversion", "no-operativo", ...extraTags])),
      true
    );

    const txDate =
      typeof args.date === "string" && args.date.trim()
        ? parseIsoDate(args.date) || new Date().toISOString()
        : new Date().toISOString();

    const description =
      typeof args.description === "string" && args.description.trim()
        ? args.description.trim()
        : holding
          ? `Renta / Cupón ${holding.symbol}`
          : "Renta / Cupón de inversión";

    const { data: tx, error: txErr } = await ctx.supabase
      .from("transactions")
      .insert({
        user_id: ctx.userId,
        account_id: targetAccountId,
        to_account_id: null,
        category_id: invCategory?.id || null,
        subcategory_id: null,
        amount: round2(amount),
        currency:
          typeof args.currency === "string" && args.currency.trim()
            ? args.currency.trim().toUpperCase()
            : targetCurrency || "ARS",
        exchange_rate_to_base: 1,
        type: "income",
        description,
        merchant: holding?.symbol || null,
        notes: typeof args.notes === "string" ? args.notes.trim() || null : "Renta financiera separada del flujo operativo",
        transaction_date: txDate,
        status: "posted",
        source: "ai_api",
      })
      .select("*")
      .single();

    if (txErr || !tx) {
      return errResult(txErr?.message || "No se pudo registrar la renta o cupón.");
    }

    if (resolvedTags.length > 0) {
      await ctx.supabase.from("transaction_tags").insert(
        resolvedTags.map((t) => ({
          transaction_id: tx.id,
          tag_id: t.id,
          user_id: ctx.userId,
        }))
      );
    }

    const balances = await fetchAccountBalances(ctx, [targetAccountId]);
    return okResult({
      registered_yield: true,
      non_operating_income: true,
      transaction: { ...tx, amount: Number(tx.amount), tag_ids: resolvedTags.map((t) => t.id) },
      account_balances: balances,
    });
  }

  const existing = await resolveInvestmentHolding(ctx, args);
  if (!existing) {
    return errResult("No se encontró el activo. Indicá 'id' o 'symbol' (y opcionalmente 'account').");
  }

  // Acción dedicada para variación de precio / valor de cuotaparte (ganancia/pérdida no realizada sin crear income)
  if (action === "update_price") {
    const nextPrice = Number(args.current_price);
    if (Number.isNaN(nextPrice) || nextPrice < 0) {
      return errResult("Para 'update_price' debes indicar 'current_price' numérico (>= 0).");
    }
    const { data, error } = await ctx.supabase
      .from("investment_holdings")
      .update({ current_price: nextPrice, updated_at: new Date().toISOString() })
      .eq("id", existing.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar el precio.");

    const m = computeHoldingMetrics({
      quantity: Number(data.quantity),
      avg_buy_price: Number(data.avg_buy_price),
      current_price: Number(data.current_price),
    });
    return okResult({
      updated_price: true,
      created_cash_income: false,
      holding: {
        ...data,
        quantity: m.quantity,
        avg_buy_price: m.avgBuyPrice,
        current_price: m.currentPrice,
        market_value: m.marketValue,
        cost_basis: m.costBasis,
        unrealized_pnl: m.unrealizedPnl,
        unrealized_pnl_pct: round2(m.unrealizedPnlPct),
      },
    });
  }

  // Acción dedicada para rescate total o parcial de FCI/tenencia acreditando efectivo en la cuenta broker
  if (action === "redeem") {
    const currentQty = Number(existing.quantity) || 0;
    const isFull = args.full_redemption === true;
    const redeemQty = isFull ? currentQty : Number(args.redeem_quantity);

    if (!redeemQty || Number.isNaN(redeemQty) || redeemQty <= 0) {
      return errResult("Indicá 'redeem_quantity' (> 0) o 'full_redemption: true'.");
    }
    if (redeemQty > currentQty + 1e-6) {
      return errResult(
        `No podés rescatar ${redeemQty} unidades de ${existing.symbol} porque tenés ${currentQty}.`
      );
    }

    const unitPrice =
      typeof args.unit_price === "number" && args.unit_price > 0
        ? args.unit_price
        : Number(existing.current_price) || Number(existing.avg_buy_price) || 0;
    const proceeds =
      typeof args.proceeds_amount === "number" && args.proceeds_amount > 0
        ? round2(args.proceeds_amount)
        : round2(redeemQty * unitPrice);

    if (proceeds <= 0) {
      return errResult("El monto a acreditar del rescate debe ser mayor a 0 (revisá 'unit_price' o 'proceeds_amount').");
    }

    const costBasisRedeemed = round2(redeemQty * (Number(existing.avg_buy_price) || 0));
    const realizedPnl = round2(proceeds - costBasisRedeemed);
    const remainingQty = Math.max(0, Number((currentQty - redeemQty).toFixed(6)));
    const closedHolding = remainingQty <= 1e-6;

    if (closedHolding) {
      const { error: delErr } = await ctx.supabase
        .from("investment_holdings")
        .delete()
        .eq("id", existing.id)
        .eq("user_id", ctx.userId);
      if (delErr) return errResult(delErr.message);
    } else {
      const { error: updErr } = await ctx.supabase
        .from("investment_holdings")
        .update({
          quantity: remainingQty,
          current_price: unitPrice > 0 ? unitPrice : existing.current_price,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
        .eq("user_id", ctx.userId);
      if (updErr) return errResult(updErr.message);
    }

    // Al reducir quantity, el capital invertido (costBasisRedeemed) vuelve automáticamente a liquidez
    // del broker. Solo registramos en transactions la ganancia o pérdida realizada para no duplicar capital.
    let pnlTransaction: Record<string, unknown> | null = null;
    if (Math.abs(realizedPnl) >= 0.01) {
      const invCategory = await resolveCategoryRef(ctx, "Inversiones");
      const resolvedTags = await resolveTagRefs(ctx, ["rescate-fci", "no-operativo"], true);
      const txDate =
        typeof args.date === "string" && args.date.trim()
          ? parseIsoDate(args.date) || new Date().toISOString()
          : new Date().toISOString();

      const { data: tx, error: txErr } = await ctx.supabase
        .from("transactions")
        .insert({
          user_id: ctx.userId,
          account_id: existing.account_id,
          to_account_id: null,
          category_id: invCategory?.id || null,
          subcategory_id: null,
          amount: Math.abs(realizedPnl),
          currency: existing.currency,
          exchange_rate_to_base: 1,
          type: realizedPnl > 0 ? "income" : "expense",
          description:
            typeof args.description === "string" && args.description.trim()
              ? args.description.trim()
              : `Resultado rescate ${closedHolding ? "total" : "parcial"} ${existing.symbol} (${redeemQty} u.)`,
          merchant: existing.symbol,
          notes:
            typeof args.notes === "string"
              ? args.notes.trim() || null
              : `Rescate por ${proceeds} ${existing.currency} (costo ${costBasisRedeemed}, resultado ${realizedPnl >= 0 ? "+" : ""}${realizedPnl})`,
          transaction_date: txDate,
          status: "posted",
          source: "ai_api",
        })
        .select("*")
        .single();

      if (txErr || !tx) {
        return errResult(txErr?.message || "Se actualizó la tenencia, pero falló registrar el resultado realizado.");
      }

      if (resolvedTags.length > 0) {
        await ctx.supabase.from("transaction_tags").insert(
          resolvedTags.map((t) => ({
            transaction_id: tx.id,
            tag_id: t.id,
            user_id: ctx.userId,
          }))
        );
      }

      pnlTransaction = { ...tx, amount: Number(tx.amount), tag_ids: resolvedTags.map((t) => t.id) };
    }

    const balances = await fetchAccountBalances(ctx, [existing.account_id]);
    return okResult({
      redeemed: true,
      closed_holding: closedHolding,
      symbol: existing.symbol,
      redeemed_quantity: redeemQty,
      remaining_quantity: remainingQty,
      unit_price: unitPrice,
      proceeds_amount: proceeds,
      cost_basis_redeemed: costBasisRedeemed,
      realized_pnl: realizedPnl,
      non_operating_income: realizedPnl > 0,
      transaction: pnlTransaction,
      account_balances: balances,
    });
  }

  if (action === "update") {
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof args.account === "string" && args.account.trim()) {
      const acc = await resolveAccountRef(ctx, args.account, true);
      if (!acc) return errResult(`No se encontró la cuenta '${args.account}'.`);
      patch.account_id = acc.id;
    }
    if (typeof args.symbol === "string" && args.symbol.trim()) {
      patch.symbol = args.symbol.trim().toUpperCase();
    }
    if (typeof args.asset_name === "string" && args.asset_name.trim()) {
      patch.asset_name = args.asset_name.trim();
    }
    if (typeof args.asset_type === "string") patch.asset_type = args.asset_type;
    if (typeof args.quantity === "number") patch.quantity = args.quantity;
    if (typeof args.avg_buy_price === "number") patch.avg_buy_price = args.avg_buy_price;
    if (typeof args.current_price === "number") patch.current_price = args.current_price;
    if (typeof args.currency === "string" && args.currency.trim()) {
      patch.currency = args.currency.trim().toUpperCase();
    }

    const { data, error } = await ctx.supabase
      .from("investment_holdings")
      .update(patch)
      .eq("id", existing.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar el activo.");
    return okResult({ updated: true, holding: data });
  }

  if (action === "delete") {
    const { error } = await ctx.supabase
      .from("investment_holdings")
      .delete()
      .eq("id", existing.id)
      .eq("user_id", ctx.userId);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, id: existing.id });
  }

  return errResult(`Acción no soportada en finanzas_manage_investment: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 4. CATEGORÍAS Y SUBCATEGORÍAS
// -----------------------------------------------------------------------------
export async function handleManageCategory(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    let catQ = ctx.supabase
      .from("categories")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("sort_order");
    let subQ = ctx.supabase
      .from("subcategories")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("name");
    if (!args.include_hidden) {
      catQ = catQ.eq("is_hidden", false);
      subQ = subQ.eq("is_hidden", false);
    }
    const [cats, subs] = await Promise.all([catQ, subQ]);
    if (cats.error) return errResult(cats.error.message);
    if (subs.error) return errResult(subs.error.message);
    const categories = (cats.data || []).map((c) => ({
      ...c,
      subcategories: (subs.data || []).filter((s) => s.category_id === c.id),
    }));
    return okResult({ categories });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  if (action === "create_category") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (!name) return errResult("El campo 'name' es obligatorio.");
    const { data, error } = await ctx.supabase
      .from("categories")
      .insert({
        user_id: ctx.userId,
        name,
        nature: typeof args.nature === "string" ? args.nature : "need",
        flow_type: typeof args.flow_type === "string" ? args.flow_type : "expense",
        icon: typeof args.icon === "string" && args.icon.trim() ? args.icon.trim() : "tag",
        color: typeof args.color === "string" && args.color.trim() ? args.color.trim() : "#6366f1",
        is_hidden: args.is_hidden === true,
        sort_order: typeof args.sort_order === "number" ? args.sort_order : 100,
      })
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo crear la categoría.");
    return okResult({ created: true, category: data });
  }

  if (action === "update_category" || action === "delete_category") {
    const ref = typeof args.id === "string" ? args.id.trim() : "";
    if (!ref) return errResult("Debes indicar 'id' (UUID o nombre de la categoría).");
    const cat = await resolveCategoryRef(ctx, ref);
    if (!cat) return errResult(`No se encontró la categoría '${ref}'.`);

    if (action === "delete_category") {
      const { error } = await ctx.supabase
        .from("categories")
        .delete()
        .eq("id", cat.id)
        .eq("user_id", ctx.userId);
      if (error) return errResult(error.message);
      return okResult({ deleted: true, id: cat.id, name: cat.name });
    }

    const patch: Record<string, unknown> = {};
    if (typeof args.name === "string" && args.name.trim()) patch.name = args.name.trim();
    if (typeof args.nature === "string") patch.nature = args.nature;
    if (typeof args.flow_type === "string") patch.flow_type = args.flow_type;
    if (typeof args.icon === "string" && args.icon.trim()) patch.icon = args.icon.trim();
    if (typeof args.color === "string" && args.color.trim()) patch.color = args.color.trim();
    if (typeof args.is_hidden === "boolean") patch.is_hidden = args.is_hidden;
    if (typeof args.sort_order === "number") patch.sort_order = args.sort_order;
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

    const { data, error } = await ctx.supabase
      .from("categories")
      .update(patch)
      .eq("id", cat.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar la categoría.");
    return okResult({ updated: true, category: data });
  }

  if (action === "create_subcategory") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    const catRef = typeof args.category === "string" ? args.category.trim() : "";
    if (!name || !catRef) {
      return errResult("Los campos 'name' y 'category' (ID o nombre de categoría padre) son obligatorios.");
    }
    const parent = await resolveCategoryRef(ctx, catRef);
    if (!parent) return errResult(`No se encontró la categoría padre '${catRef}'.`);

    const { data, error } = await ctx.supabase
      .from("subcategories")
      .insert({
        user_id: ctx.userId,
        category_id: parent.id,
        name,
        icon: typeof args.icon === "string" && args.icon.trim() ? args.icon.trim() : "dot",
        color: typeof args.color === "string" ? args.color.trim() || null : null,
        is_hidden: args.is_hidden === true,
      })
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo crear la subcategoría.");
    return okResult({ created: true, subcategory: data, parent_category: parent.name });
  }

  if (action === "update_subcategory" || action === "delete_subcategory") {
    const ref = typeof args.id === "string" ? args.id.trim() : "";
    if (!ref) return errResult("Debes indicar 'id' (UUID o nombre de la subcategoría).");
    const sub = await resolveSubcategoryRef(ctx, ref);
    if (!sub) return errResult(`No se encontró la subcategoría '${ref}'.`);

    if (action === "delete_subcategory") {
      const { error } = await ctx.supabase
        .from("subcategories")
        .delete()
        .eq("id", sub.id)
        .eq("user_id", ctx.userId);
      if (error) return errResult(error.message);
      return okResult({ deleted: true, id: sub.id, name: sub.name });
    }

    const patch: Record<string, unknown> = {};
    if (typeof args.name === "string" && args.name.trim()) patch.name = args.name.trim();
    if (typeof args.category === "string" && args.category.trim()) {
      const parent = await resolveCategoryRef(ctx, args.category);
      if (!parent) return errResult(`No se encontró la categoría padre '${args.category}'.`);
      patch.category_id = parent.id;
    }
    if (typeof args.icon === "string" && args.icon.trim()) patch.icon = args.icon.trim();
    if (args.color !== undefined) patch.color = typeof args.color === "string" ? args.color.trim() || null : null;
    if (typeof args.is_hidden === "boolean") patch.is_hidden = args.is_hidden;
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

    const { data, error } = await ctx.supabase
      .from("subcategories")
      .update(patch)
      .eq("id", sub.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar la subcategoría.");
    return okResult({ updated: true, subcategory: data });
  }

  return errResult(`Acción no soportada en finanzas_manage_category: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 5. ETIQUETAS (TAGS)
// -----------------------------------------------------------------------------
export async function handleManageTag(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    const { data, error } = await ctx.supabase
      .from("tags")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("name");
    if (error) return errResult(error.message);
    return okResult({ tags: data || [] });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  if (action === "create") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (!name) return errResult("El campo 'name' es obligatorio.");
    const { data, error } = await ctx.supabase
      .from("tags")
      .insert({
        user_id: ctx.userId,
        name,
        color: typeof args.color === "string" && args.color.trim() ? args.color.trim() : "#8b5cf6",
      })
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo crear la etiqueta.");
    return okResult({ created: true, tag: data });
  }

  const ref = typeof args.id === "string" ? args.id.trim() : "";
  if (!ref) return errResult("Debes indicar 'id' (UUID o nombre de la etiqueta).");
  const { data: allTags } = await ctx.supabase.from("tags").select("*").eq("user_id", ctx.userId);
  const existing = (allTags || []).find(
    (t) => t.id === ref || normalizeText(t.name) === normalizeText(ref)
  );
  if (!existing) return errResult(`No se encontró la etiqueta '${ref}'.`);

  if (action === "update") {
    const patch: Record<string, unknown> = {};
    if (typeof args.name === "string" && args.name.trim()) patch.name = args.name.trim();
    if (typeof args.color === "string" && args.color.trim()) patch.color = args.color.trim();
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");
    const { data, error } = await ctx.supabase
      .from("tags")
      .update(patch)
      .eq("id", existing.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar la etiqueta.");
    return okResult({ updated: true, tag: data });
  }

  if (action === "delete") {
    const { error } = await ctx.supabase
      .from("tags")
      .delete()
      .eq("id", existing.id)
      .eq("user_id", ctx.userId);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, id: existing.id, name: existing.name });
  }

  return errResult(`Acción no soportada en finanzas_manage_tag: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 6. PLANTILLAS RÁPIDAS (TEMPLATES)
// -----------------------------------------------------------------------------
export async function handleManageTemplate(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    const { data, error } = await ctx.supabase
      .from("templates")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("name");
    if (error) return errResult(error.message);
    return okResult({ templates: data || [] });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  const resolveOptionalRefs = async () => {
    const patch: Record<string, unknown> = {};
    if (args.account !== undefined) {
      if (args.account === null || args.account === "") patch.account_id = null;
      else if (typeof args.account === "string") {
        const acc = await resolveAccountRef(ctx, args.account, true);
        if (!acc) throw new Error(`No se encontró la cuenta '${args.account}'.`);
        patch.account_id = acc.id;
      }
    }
    if (args.to_account !== undefined) {
      if (args.to_account === null || args.to_account === "") patch.to_account_id = null;
      else if (typeof args.to_account === "string") {
        const acc = await resolveAccountRef(ctx, args.to_account, true);
        if (!acc) throw new Error(`No se encontró la cuenta destino '${args.to_account}'.`);
        patch.to_account_id = acc.id;
      }
    }
    if (args.category !== undefined) {
      if (args.category === null || args.category === "") patch.category_id = null;
      else if (typeof args.category === "string") {
        const cat = await resolveCategoryRef(ctx, args.category);
        if (!cat) throw new Error(`No se encontró la categoría '${args.category}'.`);
        patch.category_id = cat.id;
      }
    }
    if (args.subcategory !== undefined) {
      if (args.subcategory === null || args.subcategory === "") patch.subcategory_id = null;
      else if (typeof args.subcategory === "string") {
        const sub = await resolveSubcategoryRef(
          ctx,
          args.subcategory,
          (patch.category_id as string | null | undefined) || null
        );
        if (!sub) throw new Error(`No se encontró la subcategoría '${args.subcategory}'.`);
        patch.subcategory_id = sub.id;
      }
    }
    if (Array.isArray(args.tags)) {
      const refs = args.tags.filter((t): t is string => typeof t === "string");
      const tags = await resolveTagRefs(ctx, refs, true);
      patch.tag_ids = tags.map((t) => t.id);
    }
    return patch;
  };

  if (action === "create") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    const type = typeof args.type === "string" ? args.type : "expense";
    if (!name) return errResult("El campo 'name' es obligatorio.");
    try {
      const refs = await resolveOptionalRefs();
      const { data, error } = await ctx.supabase
        .from("templates")
        .insert({
          user_id: ctx.userId,
          name,
          type,
          amount: typeof args.amount === "number" ? args.amount : null,
          description: typeof args.description === "string" ? args.description.trim() : null,
          merchant: typeof args.merchant === "string" ? args.merchant.trim() : null,
          ...refs,
        })
        .select("*")
        .single();
      if (error || !data) return errResult(error?.message || "No se pudo crear la plantilla.");
      return okResult({ created: true, template: data });
    } catch (e) {
      return errResult(e instanceof Error ? e.message : String(e));
    }
  }

  const id = typeof args.id === "string" ? args.id.trim() : "";
  if (!id) return errResult("Debes indicar 'id' de la plantilla.");

  if (action === "update") {
    try {
      const patch = await resolveOptionalRefs();
      if (typeof args.name === "string" && args.name.trim()) patch.name = args.name.trim();
      if (typeof args.type === "string") patch.type = args.type;
      if (args.amount !== undefined) patch.amount = args.amount;
      if (args.description !== undefined) patch.description = args.description;
      if (args.merchant !== undefined) patch.merchant = args.merchant;
      if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

      const { data, error } = await ctx.supabase
        .from("templates")
        .update(patch)
        .eq("id", id)
        .eq("user_id", ctx.userId)
        .select("*")
        .single();
      if (error || !data) return errResult(error?.message || "No se pudo actualizar la plantilla.");
      return okResult({ updated: true, template: data });
    } catch (e) {
      return errResult(e instanceof Error ? e.message : String(e));
    }
  }

  if (action === "delete") {
    const { error } = await ctx.supabase
      .from("templates")
      .delete()
      .eq("id", id)
      .eq("user_id", ctx.userId);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, id });
  }

  return errResult(`Acción no soportada en finanzas_manage_template: '${action}'.`);
}
