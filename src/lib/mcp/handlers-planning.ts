import type { AuthenticatedApiContext } from "@/lib/api/auth";
import { convertToBase, getFinancialCycleRange, normalizeText, round2 } from "@/lib/utils/format";
import type { ExchangeRate, RecurrenceFrequency } from "@/types/finance";
import {
  advanceDueDate,
  errResult,
  fetchAccountBalances,
  okResult,
  parseIsoDate,
  requireReadScope,
  requireWriteScope,
  resolveAccountRef,
  resolveCategoryRef,
  resolveSubcategoryRef,
  type McpToolResult,
} from "./resolvers";

// -----------------------------------------------------------------------------
// 1. PRESUPUESTOS (BUDGETS)
// -----------------------------------------------------------------------------
export async function handleManageBudget(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;

    const [budgetsRes, profileRes, ratesRes, catsRes] = await Promise.all([
      ctx.supabase.from("budgets").select("*").eq("user_id", ctx.userId).order("name"),
      ctx.supabase.from("profiles").select("*").eq("id", ctx.userId).maybeSingle(),
      ctx.supabase.from("exchange_rates").select("*").eq("user_id", ctx.userId),
      ctx.supabase.from("categories").select("id, name").eq("user_id", ctx.userId),
    ]);
    if (budgetsRes.error) return errResult(budgetsRes.error.message);

    const cycleDay = profileRes.data?.financial_cycle_start_day || 1;
    const range = getFinancialCycleRange(cycleDay);
    const rates = (ratesRes.data || []) as ExchangeRate[];
    const catMap = new Map((catsRes.data || []).map((c) => [c.id, c.name]));

    const { data: monthTxs } = await ctx.supabase
      .from("transactions")
      .select("amount, currency, exchange_rate_to_base, category_id, subcategory_id, account_id, type")
      .eq("user_id", ctx.userId)
      .eq("type", "expense")
      .in("status", ["posted", "reconciled"])
      .gte("transaction_date", range.start.toISOString())
      .lte("transaction_date", range.end.toISOString());

    const budgets = (budgetsRes.data || []).map((b) => {
      const limit = Number(b.amount_limit);
      const spent = round2(
        (monthTxs || [])
          .filter((tx) => {
            if (b.category_id && tx.category_id !== b.category_id) return false;
            if (b.subcategory_id && tx.subcategory_id !== b.subcategory_id) return false;
            if (b.account_id && tx.account_id !== b.account_id) return false;
            return true;
          })
          .reduce(
            (sum, tx) =>
              sum +
              convertToBase(
                Number(tx.amount),
                tx.currency,
                b.currency,
                rates,
                Number(tx.exchange_rate_to_base) || 1
              ),
            0
          )
      );
      return {
        ...b,
        amount_limit: limit,
        category_name: b.category_id ? catMap.get(b.category_id) || null : null,
        spent_current_cycle: spent,
        remaining: round2(limit - spent),
        usage_pct: limit > 0 ? round2((spent / limit) * 100) : 0,
      };
    });

    return okResult({
      cycle: { from: range.start.toISOString(), to: range.end.toISOString() },
      budgets,
    });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  if (action === "create") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    const limit = Number(args.amount_limit);
    if (!name || !limit || Number.isNaN(limit) || limit <= 0) {
      return errResult("Los campos 'name' y 'amount_limit' (> 0) son obligatorios.");
    }

    let categoryId: string | null = null;
    if (typeof args.category === "string" && args.category.trim()) {
      const cat = await resolveCategoryRef(ctx, args.category);
      if (!cat) return errResult(`No se encontró la categoría '${args.category}'.`);
      categoryId = cat.id;
    }
    let subcategoryId: string | null = null;
    if (typeof args.subcategory === "string" && args.subcategory.trim()) {
      const sub = await resolveSubcategoryRef(ctx, args.subcategory, categoryId);
      if (!sub) return errResult(`No se encontró la subcategoría '${args.subcategory}'.`);
      subcategoryId = sub.id;
      if (!categoryId) categoryId = sub.category_id;
    }
    let accountId: string | null = null;
    if (typeof args.account === "string" && args.account.trim()) {
      const acc = await resolveAccountRef(ctx, args.account, true);
      if (!acc) return errResult(`No se encontró la cuenta '${args.account}'.`);
      accountId = acc.id;
    }

    const { data, error } = await ctx.supabase
      .from("budgets")
      .insert({
        user_id: ctx.userId,
        name,
        category_id: categoryId,
        subcategory_id: subcategoryId,
        account_id: accountId,
        amount_limit: limit,
        currency:
          typeof args.currency === "string" && args.currency.trim()
            ? args.currency.trim().toUpperCase()
            : "ARS",
        period: typeof args.period === "string" ? args.period : "monthly",
        alert_threshold_pct:
          typeof args.alert_threshold_pct === "number" ? args.alert_threshold_pct : 80,
        is_active: args.is_active !== false,
      })
      .select("*")
      .single();

    if (error || !data) return errResult(error?.message || "No se pudo crear el presupuesto.");
    return okResult({ created: true, budget: data });
  }

  const id = typeof args.id === "string" ? args.id.trim() : "";
  if (!id) return errResult("Debes indicar 'id' del presupuesto.");

  if (action === "update") {
    const patch: Record<string, unknown> = {};
    if (typeof args.name === "string" && args.name.trim()) patch.name = args.name.trim();
    if (typeof args.amount_limit === "number" && args.amount_limit > 0) {
      patch.amount_limit = args.amount_limit;
    }
    if (typeof args.currency === "string" && args.currency.trim()) {
      patch.currency = args.currency.trim().toUpperCase();
    }
    if (typeof args.period === "string") patch.period = args.period;
    if (typeof args.alert_threshold_pct === "number") {
      patch.alert_threshold_pct = args.alert_threshold_pct;
    }
    if (typeof args.is_active === "boolean") patch.is_active = args.is_active;
    if (args.category !== undefined) {
      if (args.category === null || args.category === "") patch.category_id = null;
      else if (typeof args.category === "string") {
        const cat = await resolveCategoryRef(ctx, args.category);
        if (!cat) return errResult(`No se encontró la categoría '${args.category}'.`);
        patch.category_id = cat.id;
      }
    }
    if (args.subcategory !== undefined) {
      if (args.subcategory === null || args.subcategory === "") patch.subcategory_id = null;
      else if (typeof args.subcategory === "string") {
        const sub = await resolveSubcategoryRef(ctx, args.subcategory);
        if (!sub) return errResult(`No se encontró la subcategoría '${args.subcategory}'.`);
        patch.subcategory_id = sub.id;
      }
    }
    if (args.account !== undefined) {
      if (args.account === null || args.account === "") patch.account_id = null;
      else if (typeof args.account === "string") {
        const acc = await resolveAccountRef(ctx, args.account, true);
        if (!acc) return errResult(`No se encontró la cuenta '${args.account}'.`);
        patch.account_id = acc.id;
      }
    }
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

    const { data, error } = await ctx.supabase
      .from("budgets")
      .update(patch)
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar el presupuesto.");
    return okResult({ updated: true, budget: data });
  }

  if (action === "delete") {
    const { error } = await ctx.supabase
      .from("budgets")
      .delete()
      .eq("id", id)
      .eq("user_id", ctx.userId);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, id });
  }

  return errResult(`Acción no soportada en finanzas_manage_budget: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 2. PAGOS Y COBROS PROGRAMADOS / RECURRENTES (PLANNED PAYMENTS)
// -----------------------------------------------------------------------------
export async function handleManagePlannedPayment(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    const { data, error } = await ctx.supabase
      .from("planned_payments")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("next_due_date", { ascending: true });
    if (error) return errResult(error.message);
    return okResult({
      planned_payments: (data || []).map((p) => ({ ...p, amount: Number(p.amount) })),
    });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  if (action === "create") {
    const title = typeof args.title === "string" ? args.title.trim() : "";
    const amount = Number(args.amount);
    const accountRef = typeof args.account === "string" ? args.account : "";
    const nextDue = typeof args.next_due_date === "string" ? args.next_due_date.slice(0, 10) : "";
    if (!title || !amount || Number.isNaN(amount) || amount <= 0 || !accountRef || !nextDue) {
      return errResult(
        "Los campos 'title', 'amount' (> 0), 'account' y 'next_due_date' (YYYY-MM-DD) son obligatorios."
      );
    }

    const account = await resolveAccountRef(ctx, accountRef, false);
    if (!account) return errResult(`No se encontró la cuenta '${accountRef}'.`);

    const type = typeof args.type === "string" ? args.type : "expense";
    let toAccountId: string | null = null;
    if (type === "transfer" && typeof args.to_account === "string" && args.to_account.trim()) {
      const toAcc = await resolveAccountRef(ctx, args.to_account, false);
      if (!toAcc) return errResult(`No se encontró la cuenta destino '${args.to_account}'.`);
      toAccountId = toAcc.id;
    }

    let categoryId: string | null = null;
    if (typeof args.category === "string" && args.category.trim()) {
      const cat = await resolveCategoryRef(ctx, args.category);
      if (!cat) return errResult(`No se encontró la categoría '${args.category}'.`);
      categoryId = cat.id;
    }
    let subcategoryId: string | null = null;
    if (typeof args.subcategory === "string" && args.subcategory.trim()) {
      const sub = await resolveSubcategoryRef(ctx, args.subcategory, categoryId);
      if (!sub) return errResult(`No se encontró la subcategoría '${args.subcategory}'.`);
      subcategoryId = sub.id;
      if (!categoryId) categoryId = sub.category_id;
    }

    const { data, error } = await ctx.supabase
      .from("planned_payments")
      .insert({
        user_id: ctx.userId,
        title,
        account_id: account.id,
        to_account_id: toAccountId,
        category_id: type === "transfer" ? null : categoryId,
        subcategory_id: type === "transfer" ? null : subcategoryId,
        amount,
        currency:
          typeof args.currency === "string" && args.currency.trim()
            ? args.currency.trim().toUpperCase()
            : account.currency,
        type,
        frequency: typeof args.frequency === "string" ? args.frequency : "monthly",
        next_due_date: nextDue,
        end_date: typeof args.end_date === "string" ? args.end_date.slice(0, 10) : null,
        auto_post: args.auto_post === true,
        is_active: args.is_active !== false,
        notes: typeof args.notes === "string" ? args.notes.trim() || null : null,
      })
      .select("*")
      .single();

    if (error || !data) return errResult(error?.message || "No se pudo crear el pago programado.");
    return okResult({ created: true, planned_payment: data });
  }

  const id = typeof args.id === "string" ? args.id.trim() : "";
  if (!id) return errResult("Debes indicar 'id' del pago programado.");

  if (action === "execute") {
    const { data: planned, error: fetchErr } = await ctx.supabase
      .from("planned_payments")
      .select("*")
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .maybeSingle();
    if (fetchErr || !planned) return errResult(`No se encontró el pago programado '${id}'.`);

    const txDate =
      typeof args.execution_date === "string" && args.execution_date.trim()
        ? parseIsoDate(args.execution_date) || new Date().toISOString()
        : new Date().toISOString();

    const { data: tx, error: txErr } = await ctx.supabase
      .from("transactions")
      .insert({
        user_id: ctx.userId,
        account_id: planned.account_id,
        to_account_id: planned.type === "transfer" ? planned.to_account_id : null,
        category_id: planned.type === "transfer" ? null : planned.category_id,
        subcategory_id: planned.type === "transfer" ? null : planned.subcategory_id,
        amount: Number(planned.amount),
        currency: planned.currency,
        exchange_rate_to_base: 1,
        type: planned.type,
        description: planned.title,
        notes: planned.notes || "Ejecutado desde pago programado vía MCP",
        transaction_date: txDate,
        status: "posted",
        source: "automation",
      })
      .select("*")
      .single();

    if (txErr || !tx) return errResult(txErr?.message || "No se pudo registrar el movimiento.");

    const freq = planned.frequency as RecurrenceFrequency;
    const isOnce = freq === "once";
    const nextDate = isOnce ? planned.next_due_date : advanceDueDate(planned.next_due_date, freq);
    const shouldDeactivate =
      isOnce || (planned.end_date && nextDate > String(planned.end_date).slice(0, 10));

    const { data: updatedPlanned } = await ctx.supabase
      .from("planned_payments")
      .update({
        next_due_date: nextDate,
        last_posted_at: new Date().toISOString(),
        is_active: shouldDeactivate ? false : planned.is_active,
      })
      .eq("id", planned.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();

    const balances = await fetchAccountBalances(ctx, [tx.account_id, tx.to_account_id]);
    return okResult({
      executed: true,
      transaction: tx,
      planned_payment: updatedPlanned,
      account_balances: balances,
    });
  }

  if (action === "update") {
    const patch: Record<string, unknown> = {};
    if (typeof args.title === "string" && args.title.trim()) patch.title = args.title.trim();
    if (typeof args.amount === "number" && args.amount > 0) patch.amount = args.amount;
    if (typeof args.currency === "string" && args.currency.trim()) {
      patch.currency = args.currency.trim().toUpperCase();
    }
    if (typeof args.type === "string") patch.type = args.type;
    if (typeof args.frequency === "string") patch.frequency = args.frequency;
    if (typeof args.next_due_date === "string" && args.next_due_date.trim()) {
      patch.next_due_date = args.next_due_date.slice(0, 10);
    }
    if (args.end_date !== undefined) {
      patch.end_date = typeof args.end_date === "string" ? args.end_date.slice(0, 10) : null;
    }
    if (typeof args.auto_post === "boolean") patch.auto_post = args.auto_post;
    if (typeof args.is_active === "boolean") patch.is_active = args.is_active;
    if (args.notes !== undefined) patch.notes = args.notes;
    if (typeof args.account === "string" && args.account.trim()) {
      const acc = await resolveAccountRef(ctx, args.account, true);
      if (!acc) return errResult(`No se encontró la cuenta '${args.account}'.`);
      patch.account_id = acc.id;
    }
    if (args.to_account !== undefined) {
      if (args.to_account === null || args.to_account === "") patch.to_account_id = null;
      else if (typeof args.to_account === "string") {
        const acc = await resolveAccountRef(ctx, args.to_account, true);
        if (!acc) return errResult(`No se encontró la cuenta destino '${args.to_account}'.`);
        patch.to_account_id = acc.id;
      }
    }
    if (args.category !== undefined) {
      if (args.category === null || args.category === "") patch.category_id = null;
      else if (typeof args.category === "string") {
        const cat = await resolveCategoryRef(ctx, args.category);
        if (!cat) return errResult(`No se encontró la categoría '${args.category}'.`);
        patch.category_id = cat.id;
      }
    }
    if (args.subcategory !== undefined) {
      if (args.subcategory === null || args.subcategory === "") patch.subcategory_id = null;
      else if (typeof args.subcategory === "string") {
        const sub = await resolveSubcategoryRef(ctx, args.subcategory);
        if (!sub) return errResult(`No se encontró la subcategoría '${args.subcategory}'.`);
        patch.subcategory_id = sub.id;
      }
    }
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

    const { data, error } = await ctx.supabase
      .from("planned_payments")
      .update(patch)
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar el pago programado.");
    return okResult({ updated: true, planned_payment: data });
  }

  if (action === "delete") {
    const { error } = await ctx.supabase
      .from("planned_payments")
      .delete()
      .eq("id", id)
      .eq("user_id", ctx.userId);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, id });
  }

  return errResult(`Acción no soportada en finanzas_manage_planned_payment: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 3. DEUDAS Y PRÉSTAMOS (DEBTS + DEBT_PAYMENTS)
// -----------------------------------------------------------------------------
export async function handleManageDebt(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    const [debtsRes, paysRes] = await Promise.all([
      ctx.supabase
        .from("debts")
        .select("*")
        .eq("user_id", ctx.userId)
        .order("created_at", { ascending: false }),
      ctx.supabase
        .from("debt_payments")
        .select("*")
        .eq("user_id", ctx.userId)
        .order("payment_date", { ascending: false }),
    ]);
    if (debtsRes.error) return errResult(debtsRes.error.message);
    const debts = (debtsRes.data || []).map((d) => ({
      ...d,
      original_amount: Number(d.original_amount),
      remaining_amount: Number(d.remaining_amount),
      payments: (paysRes.data || [])
        .filter((p) => p.debt_id === d.id)
        .map((p) => ({ ...p, amount: Number(p.amount) })),
    }));
    return okResult({ debts });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  if (action === "create") {
    const direction = args.direction === "lent" || args.direction === "borrowed" ? args.direction : "";
    const counterparty =
      typeof args.counterparty_name === "string" ? args.counterparty_name.trim() : "";
    const originalAmt = Number(args.original_amount);
    if (!direction || !counterparty || !originalAmt || Number.isNaN(originalAmt) || originalAmt <= 0) {
      return errResult(
        "Los campos 'direction' ('lent'|'borrowed'), 'counterparty_name' y 'original_amount' (> 0) son obligatorios."
      );
    }

    const remainingAmt =
      typeof args.remaining_amount === "number" && args.remaining_amount >= 0
        ? args.remaining_amount
        : originalAmt;

    const { data, error } = await ctx.supabase
      .from("debts")
      .insert({
        user_id: ctx.userId,
        direction,
        counterparty_name: counterparty,
        original_amount: originalAmt,
        remaining_amount: remainingAmt,
        currency:
          typeof args.currency === "string" && args.currency.trim()
            ? args.currency.trim().toUpperCase()
            : "ARS",
        due_date: typeof args.due_date === "string" ? args.due_date.slice(0, 10) : null,
        status: remainingAmt <= 0 ? "settled" : "active",
        notes: typeof args.notes === "string" ? args.notes.trim() || null : null,
      })
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo crear la deuda.");
    return okResult({ created: true, debt: data });
  }

  const id = typeof args.id === "string" ? args.id.trim() : "";
  if (!id) return errResult("Debes indicar 'id' de la deuda.");

  if (action === "register_payment") {
    const payAmt = Number(args.payment_amount);
    if (!payAmt || Number.isNaN(payAmt) || payAmt <= 0) {
      return errResult("El campo 'payment_amount' debe ser un número mayor a 0.");
    }
    const { data: debt, error: findErr } = await ctx.supabase
      .from("debts")
      .select("*")
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .maybeSingle();
    if (findErr || !debt) return errResult(`No se encontró la deuda '${id}'.`);

    const paymentDate =
      typeof args.payment_date === "string" && args.payment_date.trim()
        ? parseIsoDate(args.payment_date) || new Date().toISOString()
        : new Date().toISOString();

    let createdTx: Record<string, unknown> | null = null;
    if (typeof args.account === "string" && args.account.trim()) {
      const acc = await resolveAccountRef(ctx, args.account, false);
      if (!acc) return errResult(`No se encontró la cuenta '${args.account}'.`);
      const txType = debt.direction === "lent" ? "income" : "expense";
      const { data: tx } = await ctx.supabase
        .from("transactions")
        .insert({
          user_id: ctx.userId,
          account_id: acc.id,
          amount: payAmt,
          currency: debt.currency,
          exchange_rate_to_base: 1,
          type: txType,
          description:
            debt.direction === "lent"
              ? `Cobro de deuda: ${debt.counterparty_name}`
              : `Pago de deuda: ${debt.counterparty_name}`,
          notes: typeof args.notes === "string" ? args.notes.trim() || null : null,
          transaction_date: paymentDate,
          status: "posted",
          source: "ai_api",
        })
        .select("*")
        .single();
      createdTx = tx;
    }

    const { data: payment, error: payErr } = await ctx.supabase
      .from("debt_payments")
      .insert({
        user_id: ctx.userId,
        debt_id: debt.id,
        transaction_id: (createdTx?.id as string | undefined) || null,
        amount: payAmt,
        payment_date: paymentDate,
        notes: typeof args.notes === "string" ? args.notes.trim() || null : null,
      })
      .select("*")
      .single();
    if (payErr || !payment) return errResult(payErr?.message || "No se pudo registrar el pago.");

    const newRemaining = Math.max(0, round2(Number(debt.remaining_amount) - payAmt));
    const { data: updatedDebt } = await ctx.supabase
      .from("debts")
      .update({
        remaining_amount: newRemaining,
        status: newRemaining <= 0 ? "settled" : "active",
      })
      .eq("id", debt.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();

    return okResult({
      payment_registered: true,
      payment,
      debt: updatedDebt,
      transaction: createdTx,
    });
  }

  if (action === "update") {
    const patch: Record<string, unknown> = {};
    if (args.direction === "lent" || args.direction === "borrowed") patch.direction = args.direction;
    if (typeof args.counterparty_name === "string" && args.counterparty_name.trim()) {
      patch.counterparty_name = args.counterparty_name.trim();
    }
    if (typeof args.original_amount === "number" && args.original_amount > 0) {
      patch.original_amount = args.original_amount;
    }
    if (typeof args.remaining_amount === "number" && args.remaining_amount >= 0) {
      patch.remaining_amount = args.remaining_amount;
    }
    if (typeof args.currency === "string" && args.currency.trim()) {
      patch.currency = args.currency.trim().toUpperCase();
    }
    if (args.due_date !== undefined) {
      patch.due_date = typeof args.due_date === "string" ? args.due_date.slice(0, 10) : null;
    }
    if (args.status === "active" || args.status === "settled") patch.status = args.status;
    if (args.notes !== undefined) patch.notes = args.notes;
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

    const { data, error } = await ctx.supabase
      .from("debts")
      .update(patch)
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar la deuda.");
    return okResult({ updated: true, debt: data });
  }

  if (action === "delete") {
    const { error } = await ctx.supabase
      .from("debts")
      .delete()
      .eq("id", id)
      .eq("user_id", ctx.userId);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, id });
  }

  return errResult(`Acción no soportada en finanzas_manage_debt: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 4. METAS DE AHORRO (GOALS + GOAL_CONTRIBUTIONS)
// -----------------------------------------------------------------------------
export async function handleManageGoal(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    const { data, error } = await ctx.supabase
      .from("goals")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("created_at", { ascending: false });
    if (error) return errResult(error.message);
    const goals = (data || []).map((g) => {
      const target = Number(g.target_amount);
      const current = Number(g.current_amount);
      return {
        ...g,
        target_amount: target,
        current_amount: current,
        remaining_amount: Math.max(0, round2(target - current)),
        progress_pct: target > 0 ? round2((current / target) * 100) : 0,
      };
    });
    return okResult({ goals });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  if (action === "create") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    const targetAmt = Number(args.target_amount);
    if (!name || !targetAmt || Number.isNaN(targetAmt) || targetAmt <= 0) {
      return errResult("Los campos 'name' y 'target_amount' (> 0) son obligatorios.");
    }
    let linkedAccountId: string | null = null;
    if (typeof args.linked_account === "string" && args.linked_account.trim()) {
      const acc = await resolveAccountRef(ctx, args.linked_account, true);
      if (!acc) return errResult(`No se encontró la cuenta vinculada '${args.linked_account}'.`);
      linkedAccountId = acc.id;
    }
    const currentAmt =
      typeof args.current_amount === "number" && args.current_amount >= 0 ? args.current_amount : 0;

    const { data, error } = await ctx.supabase
      .from("goals")
      .insert({
        user_id: ctx.userId,
        name,
        target_amount: targetAmt,
        current_amount: currentAmt,
        currency:
          typeof args.currency === "string" && args.currency.trim()
            ? args.currency.trim().toUpperCase()
            : "ARS",
        target_date: typeof args.target_date === "string" ? args.target_date.slice(0, 10) : null,
        linked_account_id: linkedAccountId,
        status: currentAmt >= targetAmt ? "completed" : "active",
        color: typeof args.color === "string" && args.color.trim() ? args.color.trim() : "#10b981",
        icon: typeof args.icon === "string" && args.icon.trim() ? args.icon.trim() : "target",
      })
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo crear la meta.");
    return okResult({ created: true, goal: data });
  }

  const id = typeof args.id === "string" ? args.id.trim() : "";
  if (!id) return errResult("Debes indicar 'id' de la meta.");

  if (action === "contribute") {
    const contrib = Number(args.contribution_amount);
    if (!contrib || Number.isNaN(contrib) || contrib <= 0) {
      return errResult("El campo 'contribution_amount' debe ser un número mayor a 0.");
    }
    const { data: goal, error: findErr } = await ctx.supabase
      .from("goals")
      .select("*")
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .maybeSingle();
    if (findErr || !goal) return errResult(`No se encontró la meta '${id}'.`);

    const { error: contribErr } = await ctx.supabase.from("goal_contributions").insert({
      user_id: ctx.userId,
      goal_id: goal.id,
      amount: contrib,
      notes: typeof args.notes === "string" ? args.notes.trim() || null : null,
    });
    if (contribErr) return errResult(contribErr.message);

    const newCurrent = round2(Number(goal.current_amount) + contrib);
    const { data: updatedGoal, error: updErr } = await ctx.supabase
      .from("goals")
      .update({
        current_amount: newCurrent,
        status: newCurrent >= Number(goal.target_amount) ? "completed" : goal.status,
      })
      .eq("id", goal.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (updErr || !updatedGoal) return errResult(updErr?.message || "No se pudo actualizar la meta.");

    return okResult({ contributed: true, amount: contrib, goal: updatedGoal });
  }

  if (action === "update") {
    const patch: Record<string, unknown> = {};
    if (typeof args.name === "string" && args.name.trim()) patch.name = args.name.trim();
    if (typeof args.target_amount === "number" && args.target_amount > 0) {
      patch.target_amount = args.target_amount;
    }
    if (typeof args.current_amount === "number" && args.current_amount >= 0) {
      patch.current_amount = args.current_amount;
    }
    if (typeof args.currency === "string" && args.currency.trim()) {
      patch.currency = args.currency.trim().toUpperCase();
    }
    if (args.target_date !== undefined) {
      patch.target_date = typeof args.target_date === "string" ? args.target_date.slice(0, 10) : null;
    }
    if (args.linked_account !== undefined) {
      if (args.linked_account === null || args.linked_account === "") patch.linked_account_id = null;
      else if (typeof args.linked_account === "string") {
        const acc = await resolveAccountRef(ctx, args.linked_account, true);
        if (!acc) return errResult(`No se encontró la cuenta '${args.linked_account}'.`);
        patch.linked_account_id = acc.id;
      }
    }
    if (args.status === "active" || args.status === "paused" || args.status === "completed") {
      patch.status = args.status;
    }
    if (typeof args.color === "string" && args.color.trim()) patch.color = args.color.trim();
    if (typeof args.icon === "string" && args.icon.trim()) patch.icon = args.icon.trim();
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

    const { data, error } = await ctx.supabase
      .from("goals")
      .update(patch)
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar la meta.");
    return okResult({ updated: true, goal: data });
  }

  if (action === "delete") {
    const { error } = await ctx.supabase
      .from("goals")
      .delete()
      .eq("id", id)
      .eq("user_id", ctx.userId);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, id });
  }

  return errResult(`Acción no soportada en finanzas_manage_goal: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 5. LISTAS DE COMPRAS E ÍTEMS (SHOPPING LISTS)
// -----------------------------------------------------------------------------
export async function handleManageShoppingList(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    let listsQ = ctx.supabase
      .from("shopping_lists")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("created_at", { ascending: false });
    if (!args.include_archived) listsQ = listsQ.eq("is_archived", false);

    const [listsRes, itemsRes] = await Promise.all([
      listsQ,
      ctx.supabase
        .from("shopping_list_items")
        .select("*")
        .eq("user_id", ctx.userId)
        .order("created_at", { ascending: true }),
    ]);
    if (listsRes.error) return errResult(listsRes.error.message);

    const lists = (listsRes.data || []).map((l) => {
      const items = (itemsRes.data || [])
        .filter((i) => i.shopping_list_id === l.id)
        .map((i) => ({ ...i, estimated_price: Number(i.estimated_price) }));
      return {
        ...l,
        items,
        estimated_total: round2(items.reduce((s, i) => s + i.estimated_price, 0)),
        pending_count: items.filter((i) => !i.is_purchased).length,
      };
    });
    return okResult({ shopping_lists: lists });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  const resolveListId = async (ref: string): Promise<string | null> => {
    const { data } = await ctx.supabase
      .from("shopping_lists")
      .select("id, name")
      .eq("user_id", ctx.userId);
    const list = data || [];
    const byId = list.find((l) => l.id === ref);
    if (byId) return byId.id;
    const norm = normalizeText(ref);
    return list.find((l) => normalizeText(l.name) === norm || normalizeText(l.name).includes(norm))?.id || null;
  };

  if (action === "create_list") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (!name) return errResult("El campo 'name' es obligatorio.");
    const { data, error } = await ctx.supabase
      .from("shopping_lists")
      .insert({
        user_id: ctx.userId,
        name,
        description: typeof args.description === "string" ? args.description.trim() || null : null,
      })
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo crear la lista de compras.");
    return okResult({ created: true, shopping_list: data });
  }

  if (action === "update_list" || action === "delete_list") {
    const ref = typeof args.list_id === "string" ? args.list_id.trim() : "";
    if (!ref) return errResult("Debes indicar 'list_id' (UUID o nombre de la lista).");
    const listId = await resolveListId(ref);
    if (!listId) return errResult(`No se encontró la lista '${ref}'.`);

    if (action === "delete_list") {
      const { error } = await ctx.supabase
        .from("shopping_lists")
        .delete()
        .eq("id", listId)
        .eq("user_id", ctx.userId);
      if (error) return errResult(error.message);
      return okResult({ deleted: true, list_id: listId });
    }

    const patch: Record<string, unknown> = {};
    if (typeof args.name === "string" && args.name.trim()) patch.name = args.name.trim();
    if (args.description !== undefined) patch.description = args.description;
    if (typeof args.is_archived === "boolean") patch.is_archived = args.is_archived;
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

    const { data, error } = await ctx.supabase
      .from("shopping_lists")
      .update(patch)
      .eq("id", listId)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar la lista.");
    return okResult({ updated: true, shopping_list: data });
  }

  if (action === "add_item") {
    const ref = typeof args.list_id === "string" ? args.list_id.trim() : "";
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (!ref || !name) return errResult("Los campos 'list_id' y 'name' son obligatorios.");
    const listId = await resolveListId(ref);
    if (!listId) return errResult(`No se encontró la lista '${ref}'.`);

    let categoryId: string | null = null;
    if (typeof args.category === "string" && args.category.trim()) {
      const cat = await resolveCategoryRef(ctx, args.category);
      if (cat) categoryId = cat.id;
    }

    const { data, error } = await ctx.supabase
      .from("shopping_list_items")
      .insert({
        user_id: ctx.userId,
        shopping_list_id: listId,
        name,
        estimated_price:
          typeof args.estimated_price === "number" && args.estimated_price >= 0
            ? args.estimated_price
            : 0,
        currency:
          typeof args.currency === "string" && args.currency.trim()
            ? args.currency.trim().toUpperCase()
            : "ARS",
        priority: typeof args.priority === "string" ? args.priority : "medium",
        category_id: categoryId,
        notes: typeof args.notes === "string" ? args.notes.trim() || null : null,
      })
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo agregar el ítem.");
    return okResult({ created: true, item: data });
  }

  const itemId = typeof args.item_id === "string" ? args.item_id.trim() : "";
  if (!itemId) return errResult("Debes indicar 'item_id' del ítem.");

  if (action === "update_item") {
    const patch: Record<string, unknown> = {};
    if (typeof args.name === "string" && args.name.trim()) patch.name = args.name.trim();
    if (typeof args.estimated_price === "number" && args.estimated_price >= 0) {
      patch.estimated_price = args.estimated_price;
    }
    if (typeof args.currency === "string" && args.currency.trim()) {
      patch.currency = args.currency.trim().toUpperCase();
    }
    if (typeof args.priority === "string") patch.priority = args.priority;
    if (typeof args.is_purchased === "boolean") patch.is_purchased = args.is_purchased;
    if (args.notes !== undefined) patch.notes = args.notes;
    if (args.category !== undefined) {
      if (args.category === null || args.category === "") patch.category_id = null;
      else if (typeof args.category === "string") {
        const cat = await resolveCategoryRef(ctx, args.category);
        if (!cat) return errResult(`No se encontró la categoría '${args.category}'.`);
        patch.category_id = cat.id;
      }
    }
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

    const { data, error } = await ctx.supabase
      .from("shopping_list_items")
      .update(patch)
      .eq("id", itemId)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar el ítem.");
    return okResult({ updated: true, item: data });
  }

  if (action === "delete_item") {
    const { error } = await ctx.supabase
      .from("shopping_list_items")
      .delete()
      .eq("id", itemId)
      .eq("user_id", ctx.userId);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, item_id: itemId });
  }

  if (action === "mark_purchased") {
    const { data: item, error: findErr } = await ctx.supabase
      .from("shopping_list_items")
      .select("*")
      .eq("id", itemId)
      .eq("user_id", ctx.userId)
      .maybeSingle();
    if (findErr || !item) return errResult(`No se encontró el ítem '${itemId}'.`);

    let createdTx: Record<string, unknown> | null = null;
    if (typeof args.account === "string" && args.account.trim()) {
      const acc = await resolveAccountRef(ctx, args.account, false);
      if (!acc) return errResult(`No se encontró la cuenta '${args.account}'.`);
      const price =
        typeof args.actual_price === "number" && args.actual_price > 0
          ? args.actual_price
          : Number(item.estimated_price);
      if (price > 0) {
        const { data: tx } = await ctx.supabase
          .from("transactions")
          .insert({
            user_id: ctx.userId,
            account_id: acc.id,
            category_id: item.category_id,
            amount: price,
            currency: item.currency || acc.currency,
            exchange_rate_to_base: 1,
            type: "expense",
            description: `Compra: ${item.name}`,
            notes: item.notes,
            transaction_date: new Date().toISOString(),
            status: "posted",
            source: "ai_api",
          })
          .select("*")
          .single();
        createdTx = tx;
      }
    }

    const { data: updatedItem, error: updErr } = await ctx.supabase
      .from("shopping_list_items")
      .update({
        is_purchased: true,
        purchased_transaction_id: (createdTx?.id as string | undefined) || item.purchased_transaction_id,
      })
      .eq("id", item.id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (updErr || !updatedItem) return errResult(updErr?.message || "No se pudo marcar como comprado.");
    return okResult({ purchased: true, item: updatedItem, transaction: createdTx });
  }

  return errResult(`Acción no soportada en finanzas_manage_shopping_list: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 6. REGLAS DE AUTOMATIZACIÓN (AUTOMATION RULES)
// -----------------------------------------------------------------------------
export async function handleManageAutomationRule(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    const { data, error } = await ctx.supabase
      .from("automation_rules")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("priority", { ascending: true });
    if (error) return errResult(error.message);
    return okResult({ rules: data || [] });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  if (action === "create") {
    const name = typeof args.name === "string" ? args.name.trim() : "";
    if (!name) return errResult("El campo 'name' es obligatorio.");
    const { data, error } = await ctx.supabase
      .from("automation_rules")
      .insert({
        user_id: ctx.userId,
        name,
        priority: typeof args.priority === "number" ? args.priority : 10,
        is_active: args.is_active !== false,
        trigger_event: typeof args.trigger_event === "string" ? args.trigger_event : "on_create",
        conditions_json:
          args.conditions_json && typeof args.conditions_json === "object" ? args.conditions_json : {},
        actions_json:
          args.actions_json && typeof args.actions_json === "object" ? args.actions_json : {},
      })
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo crear la regla.");
    return okResult({ created: true, rule: data });
  }

  const id = typeof args.id === "string" ? args.id.trim() : "";
  if (!id) return errResult("Debes indicar 'id' de la regla.");

  if (action === "update") {
    const patch: Record<string, unknown> = {};
    if (typeof args.name === "string" && args.name.trim()) patch.name = args.name.trim();
    if (typeof args.priority === "number") patch.priority = args.priority;
    if (typeof args.is_active === "boolean") patch.is_active = args.is_active;
    if (typeof args.trigger_event === "string") patch.trigger_event = args.trigger_event;
    if (args.conditions_json && typeof args.conditions_json === "object") {
      patch.conditions_json = args.conditions_json;
    }
    if (args.actions_json && typeof args.actions_json === "object") {
      patch.actions_json = args.actions_json;
    }
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

    const { data, error } = await ctx.supabase
      .from("automation_rules")
      .update(patch)
      .eq("id", id)
      .eq("user_id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar la regla.");
    return okResult({ updated: true, rule: data });
  }

  if (action === "delete") {
    const { error } = await ctx.supabase
      .from("automation_rules")
      .delete()
      .eq("id", id)
      .eq("user_id", ctx.userId);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, id });
  }

  return errResult(`Acción no soportada en finanzas_manage_automation_rule: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 7. TIPOS DE CAMBIO (EXCHANGE RATES)
// -----------------------------------------------------------------------------
export async function handleManageExchangeRate(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "list") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    const { data, error } = await ctx.supabase
      .from("exchange_rates")
      .select("*")
      .eq("user_id", ctx.userId)
      .order("from_currency");
    if (error) return errResult(error.message);
    return okResult({
      exchange_rates: (data || []).map((r) => ({ ...r, rate: Number(r.rate) })),
    });
  }

  const denied = requireWriteScope(ctx);
  if (denied) return denied;

  if (action === "upsert") {
    const fromCur =
      typeof args.from_currency === "string" ? args.from_currency.trim().toUpperCase() : "";
    const toCur = typeof args.to_currency === "string" ? args.to_currency.trim().toUpperCase() : "";
    const rate = Number(args.rate);
    if (!fromCur || !toCur || !rate || Number.isNaN(rate) || rate <= 0) {
      return errResult("Los campos 'from_currency', 'to_currency' y 'rate' (> 0) son obligatorios.");
    }

    const { data, error } = await ctx.supabase
      .from("exchange_rates")
      .upsert(
        {
          user_id: ctx.userId,
          from_currency: fromCur,
          to_currency: toCur,
          rate,
          source: typeof args.source === "string" && args.source.trim() ? args.source.trim() : "manual",
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,from_currency,to_currency" }
      )
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo guardar el tipo de cambio.");
    return okResult({ saved: true, exchange_rate: { ...data, rate: Number(data.rate) } });
  }

  if (action === "delete") {
    if (typeof args.id === "string" && args.id.trim()) {
      const { error } = await ctx.supabase
        .from("exchange_rates")
        .delete()
        .eq("id", args.id.trim())
        .eq("user_id", ctx.userId);
      if (error) return errResult(error.message);
      return okResult({ deleted: true, id: args.id.trim() });
    }
    const fromCur =
      typeof args.from_currency === "string" ? args.from_currency.trim().toUpperCase() : "";
    const toCur = typeof args.to_currency === "string" ? args.to_currency.trim().toUpperCase() : "";
    if (!fromCur || !toCur) {
      return errResult("Debes indicar 'id' o el par 'from_currency' y 'to_currency' para eliminar.");
    }
    const { error } = await ctx.supabase
      .from("exchange_rates")
      .delete()
      .eq("user_id", ctx.userId)
      .eq("from_currency", fromCur)
      .eq("to_currency", toCur);
    if (error) return errResult(error.message);
    return okResult({ deleted: true, from_currency: fromCur, to_currency: toCur });
  }

  return errResult(`Acción no soportada en finanzas_manage_exchange_rate: '${action}'.`);
}

// -----------------------------------------------------------------------------
// 8. PERFIL Y CONFIGURACIÓN (PROFILES)
// -----------------------------------------------------------------------------
export async function handleManageProfile(
  ctx: AuthenticatedApiContext,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const action = String(args.action || "");
  if (action === "get") {
    const denied = requireReadScope(ctx);
    if (denied) return denied;
    const { data, error } = await ctx.supabase
      .from("profiles")
      .select("*")
      .eq("id", ctx.userId)
      .maybeSingle();
    if (error) return errResult(error.message);
    return okResult({ profile: data });
  }

  if (action === "update") {
    const denied = requireWriteScope(ctx);
    if (denied) return denied;
    const patch: Record<string, unknown> = {};
    if (args.full_name !== undefined) patch.full_name = args.full_name;
    if (typeof args.base_currency === "string" && args.base_currency.trim()) {
      patch.base_currency = args.base_currency.trim().toUpperCase();
    }
    if (typeof args.financial_cycle_start_day === "number") {
      if (args.financial_cycle_start_day < 1 || args.financial_cycle_start_day > 28) {
        return errResult("'financial_cycle_start_day' debe estar entre 1 y 28.");
      }
      patch.financial_cycle_start_day = args.financial_cycle_start_day;
    }
    if (typeof args.hide_amounts === "boolean") patch.hide_amounts = args.hide_amounts;
    if (typeof args.timezone === "string" && args.timezone.trim()) patch.timezone = args.timezone.trim();
    if (args.theme === "dark" || args.theme === "light" || args.theme === "system") {
      patch.theme = args.theme;
    }
    if (Object.keys(patch).length === 0) return errResult("No se enviaron campos para actualizar.");

    const { data, error } = await ctx.supabase
      .from("profiles")
      .update(patch)
      .eq("id", ctx.userId)
      .select("*")
      .single();
    if (error || !data) return errResult(error?.message || "No se pudo actualizar el perfil.");
    return okResult({ updated: true, profile: data });
  }

  return errResult(`Acción no soportada en finanzas_manage_profile: '${action}'.`);
}
