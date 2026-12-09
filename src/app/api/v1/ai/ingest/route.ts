import { NextResponse, type NextRequest } from "next/server";
import { authenticateApiKey } from "@/lib/api/auth";
import {
  findAccountByReference,
  parseNaturalLanguageTransaction,
} from "@/lib/ai-parser/natural-language";
import { applyAutomationRules } from "@/lib/automation/rules-engine";
import { formatCurrency, TX_TYPE_LABELS } from "@/lib/utils/format";
import type { Account, AutomationRule, Category, Subcategory, Tag } from "@/types/finance";

// Construye un resumen legible en español del movimiento interpretado o guardado
function buildReadableSummary(
  mov: {
    type: "income" | "expense" | "transfer";
    amount: number;
    currency: string;
    account_name: string | null;
    to_account_name: string | null;
    category_name: string | null;
    subcategory_name: string | null;
  },
  dryRun: boolean,
  updatedBalance?: { name: string; currency: string; current_balance: number } | null
): string {
  const prefix = dryRun ? "Simulación (dry_run):" : "Registrado:";
  const tipo = TX_TYPE_LABELS[mov.type] || mov.type;
  const monto = formatCurrency(mov.amount, mov.currency, false);
  const cuenta =
    mov.type === "transfer" && mov.to_account_name
      ? `${mov.account_name || "Origen"} → ${mov.to_account_name}`
      : mov.account_name || "Cuenta";
  const cat =
    mov.type !== "transfer" && mov.category_name
      ? ` (${mov.category_name}${mov.subcategory_name ? ` › ${mov.subcategory_name}` : ""})`
      : "";
  const saldoTxt = updatedBalance
    ? ` Nuevo saldo de ${updatedBalance.name}: ${formatCurrency(Number(updatedBalance.current_balance), updatedBalance.currency, false)}.`
    : "";
  return `${prefix} ${tipo} de ${monto} en ${cuenta}${cat}.${saldoTxt}`;
}

// POST /api/v1/ai/ingest - Ingesta inteligente desde texto natural en español para Google Antigravity, bots o n8n/Make
export async function POST(request: NextRequest) {
  const auth = await authenticateApiKey(request, "ai:ingest");
  if (!auth.ok) return auth.response;

  const { userId, apiKeyId, supabase } = auth.ctx;

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "INVALID_JSON", message: "Cuerpo JSON inválido." }, { status: 400 });
  }

  const rawText = typeof body.text === "string" ? body.text.trim() : "";
  if (!rawText) {
    return NextResponse.json(
      { error: "MISSING_TEXT", message: "El campo 'text' es obligatorio y debe contener la instrucción en lenguaje natural." },
      { status: 400 }
    );
  }

  const defaultAccount = typeof body.default_account === "string" ? body.default_account.trim() || undefined : undefined;
  const forceAccountId = typeof body.account_id === "string" ? body.account_id.trim() || undefined : undefined;
  const forceAccount = body.force_account === true || Boolean(forceAccountId);
  const rawType = typeof body.type === "string" ? body.type.trim().toLowerCase() : "";
  const overrideType: "expense" | "income" | "transfer" | undefined =
    rawType === "expense" || rawType === "income" || rawType === "transfer" ? rawType : undefined;
  const overrideToAccountRef =
    typeof body.to_account_id === "string" ? body.to_account_id.trim() || undefined : undefined;
  const overrideCategoryId = typeof body.category_id === "string" ? body.category_id.trim() || undefined : undefined;
  const overrideSubcategoryId = typeof body.subcategory_id === "string" ? body.subcategory_id.trim() || undefined : undefined;
  const autoApplyRules = body.auto_apply_rules !== false;
  const dryRun = body.dry_run === true;
  const overrideDate = typeof body.date === "string" && body.date.trim() ? new Date(body.date).toISOString() : null;
  const externalRef = typeof body.external_ref === "string" && body.external_ref.trim()
    ? body.external_ref.trim()
    : null;

  // Verifica idempotencia antes de duplicar en modo real
  if (!dryRun && externalRef) {
    const { data: existing } = await supabase
      .from("transactions")
      .select("*")
      .eq("user_id", userId)
      .eq("external_ref", externalRef)
      .maybeSingle();

    if (existing) {
      const { data: accBal } = await supabase
        .from("accounts")
        .select("id, name, currency, current_balance")
        .eq("id", existing.account_id)
        .maybeSingle();

      await supabase.from("ai_ingestion_logs").insert({
        user_id: userId,
        api_key_id: apiKeyId,
        endpoint: "/api/v1/ai/ingest",
        raw_text: rawText,
        request_payload: body,
        parsed_result: { idempotent: true, transaction_id: existing.id },
        created_transaction_id: existing.id,
        status: "duplicate",
      });
      return NextResponse.json({
        dry_run: false,
        idempotent: true,
        summary: `Movimiento ya existente para external_ref="${externalRef}". No se creó un duplicado.`,
        transaction: existing,
        account_balance: accBal,
      });
    }
  }

  // Carga el catálogo del usuario para matching exacto y aplicación de reglas
  const [profileRes, accountsRes, categoriesRes, subcategoriesRes, tagsRes, rulesRes] =
    await Promise.all([
      supabase.from("profiles").select("*").eq("id", userId).maybeSingle(),
      supabase.from("accounts").select("*").eq("user_id", userId).eq("is_archived", false),
      supabase.from("categories").select("*").eq("user_id", userId),
      supabase.from("subcategories").select("*").eq("user_id", userId),
      supabase.from("tags").select("*").eq("user_id", userId),
      supabase.from("automation_rules").select("*").eq("user_id", userId).eq("is_active", true),
    ]);

  const accounts = (accountsRes.data || []) as Account[];
  const categories = (categoriesRes.data || []) as Category[];
  const subcategories = (subcategoriesRes.data || []) as Subcategory[];
  const tags = (tagsRes.data || []) as Tag[];
  const rules = (rulesRes.data || []) as AutomationRule[];

  const parsed = parseNaturalLanguageTransaction(
    rawText,
    {
      accounts,
      categories,
      subcategories,
      tags,
      baseCurrency: profileRes.data?.base_currency || "ARS",
      timezone: profileRes.data?.timezone || "America/Argentina/Buenos_Aires",
    },
    {
      defaultAccountHint: defaultAccount,
      forceAccountId,
      forceAccount,
    }
  );

  // Resuelve overrides explícitos de cuentas (aceptando ID o nombre de cuenta)
  const forcedFromAccount = forceAccountId
    ? findAccountByReference(accounts, forceAccountId)
    : null;
  const forcedToAccount = overrideToAccountRef
    ? findAccountByReference(accounts, overrideToAccountRef)
    : null;

  // Aplica overrides explícitos (tipo, cuentas origen/destino, fecha, categoría/subcategoría) y reglas automáticas
  const movements = [parsed.primary, ...parsed.additional_movements].map((rawMov) => {
    const forcedCat = overrideCategoryId
      ? categories.find((c) => c.id === overrideCategoryId) || null
      : null;
    const forcedSub = overrideSubcategoryId
      ? subcategories.find((s) => s.id === overrideSubcategoryId) || null
      : null;
    const resolvedForcedCat =
      forcedCat ||
      (forcedSub ? categories.find((c) => c.id === forcedSub.category_id) || null : null);

    const effectiveType = overrideType || rawMov.type;
    const effectiveFromAccId = forcedFromAccount ? forcedFromAccount.id : rawMov.account_id;
    const effectiveFromAccName = forcedFromAccount ? forcedFromAccount.name : rawMov.account_name;
    const effectiveToAccId =
      effectiveType === "transfer"
        ? forcedToAccount
          ? forcedToAccount.id
          : rawMov.to_account_id
        : null;
    const effectiveToAccName =
      effectiveType === "transfer"
        ? forcedToAccount
          ? forcedToAccount.name
          : rawMov.to_account_name
        : null;

    const mov = {
      ...rawMov,
      type: effectiveType,
      account_id: effectiveFromAccId,
      account_name: effectiveFromAccName,
      to_account_id: effectiveToAccId,
      to_account_name: effectiveToAccName,
      ...(overrideDate ? { transaction_date: overrideDate } : {}),
      ...(effectiveType === "transfer"
        ? {
            category_id: null,
            category_name: null,
            subcategory_id: null,
            subcategory_name: null,
          }
        : resolvedForcedCat
          ? {
              category_id: resolvedForcedCat.id,
              category_name: resolvedForcedCat.name,
              subcategory_id: forcedSub ? forcedSub.id : rawMov.subcategory_id,
              subcategory_name: forcedSub ? forcedSub.name : rawMov.subcategory_name,
            }
          : {}),
    };
    if (!autoApplyRules || !mov.account_id) {
      return { movement: mov, matchedRules: [] as string[] };
    }
    const res = applyAutomationRules(
      {
        account_id: mov.account_id,
        to_account_id: mov.to_account_id,
        category_id: mov.category_id,
        subcategory_id: mov.subcategory_id,
        amount: mov.amount,
        type: mov.type,
        description: mov.description,
        merchant: mov.merchant,
        notes: mov.notes,
        tag_ids: mov.tag_ids,
      },
      rules,
      "on_ai_ingest",
      tags
    );
    // Preserva overrides explícitos del caller por encima de las reglas automáticas
    const finalType = overrideType || res.candidate.type;
    const finalToAccId =
      finalType === "transfer"
        ? forcedToAccount
          ? forcedToAccount.id
          : (res.candidate.to_account_id ?? mov.to_account_id)
        : null;
    const toAcc = finalToAccId ? accounts.find((a) => a.id === finalToAccId) || null : null;
    const finalCategoryId =
      finalType === "transfer"
        ? null
        : resolvedForcedCat
          ? resolvedForcedCat.id
          : (res.candidate.category_id ?? null);
    const finalSubcategoryId =
      finalType === "transfer"
        ? null
        : forcedSub
          ? forcedSub.id
          : (res.candidate.subcategory_id ?? null);
    const cat = finalCategoryId ? categories.find((c) => c.id === finalCategoryId) || null : null;
    const sub = finalSubcategoryId
      ? subcategories.find((s) => s.id === finalSubcategoryId) || null
      : null;

    return {
      movement: {
        ...mov,
        type: finalType,
        account_id: forcedFromAccount ? forcedFromAccount.id : mov.account_id,
        account_name: forcedFromAccount ? forcedFromAccount.name : mov.account_name,
        to_account_id: finalToAccId,
        to_account_name: finalType === "transfer" ? (toAcc?.name || mov.to_account_name) : null,
        category_id: finalCategoryId,
        category_name: cat?.name || null,
        subcategory_id: finalSubcategoryId,
        subcategory_name: sub?.name || null,
        merchant: res.candidate.merchant ?? mov.merchant,
        tag_ids: res.candidate.tag_ids || [],
        tag_names: (res.candidate.tag_ids || [])
          .map((id) => tags.find((t) => t.id === id)?.name)
          .filter(Boolean) as string[],
      },
      matchedRules: res.matchedRuleNames,
    };
  });

  if (dryRun) {
    await supabase.from("ai_ingestion_logs").insert({
      user_id: userId,
      api_key_id: apiKeyId,
      endpoint: "/api/v1/ai/ingest",
      raw_text: rawText,
      request_payload: body,
      parsed_result: { movements, warnings: parsed.warnings },
      status: "dry_run",
    });

    return NextResponse.json({
      dry_run: true,
      idempotent: false,
      summary: buildReadableSummary(movements[0].movement, true),
      proposal: movements[0].movement,
      additional_proposals: movements.slice(1).map((m) => m.movement),
      matched_rules: movements.flatMap((m) => m.matchedRules),
      warnings: parsed.warnings,
    });
  }

  if (movements[0].movement.amount <= 0 || !movements[0].movement.account_id) {
    const errMsg = parsed.warnings.join(" ") || "No se pudo interpretar monto o cuenta válida.";
    await supabase.from("ai_ingestion_logs").insert({
      user_id: userId,
      api_key_id: apiKeyId,
      endpoint: "/api/v1/ai/ingest",
      raw_text: rawText,
      request_payload: body,
      parsed_result: { movements },
      status: "error",
      error_message: errMsg,
    });
    return NextResponse.json(
      { error: "PARSE_INCOMPLETE", message: errMsg, proposal: movements[0].movement },
      { status: 422 }
    );
  }

  const createdTransactions = [];
  const touchedAccountIds = new Set<string>();

  for (let idx = 0; idx < movements.length; idx++) {
    const { movement } = movements[idx];
    if (movement.amount <= 0 || !movement.account_id) continue;

    const { data: inserted, error: insertErr } = await supabase
      .from("transactions")
      .insert({
        user_id: userId,
        account_id: movement.account_id,
        to_account_id: movement.type === "transfer" ? movement.to_account_id : null,
        category_id: movement.type === "transfer" ? null : movement.category_id,
        subcategory_id: movement.type === "transfer" ? null : movement.subcategory_id,
        amount: movement.amount,
        currency: movement.currency,
        exchange_rate_to_base: 1,
        type: movement.type,
        description: movement.description,
        merchant: movement.merchant,
        notes: movement.notes || `Ingerido por IA: "${rawText}"`,
        transaction_date: movement.transaction_date,
        status: "posted",
        source: "ai_api",
        external_ref: externalRef ? (idx === 0 ? externalRef : `${externalRef}-${idx + 1}`) : null,
      })
      .select("*")
      .single();

    if (insertErr || !inserted) {
      await supabase.from("ai_ingestion_logs").insert({
        user_id: userId,
        api_key_id: apiKeyId,
        endpoint: "/api/v1/ai/ingest",
        raw_text: rawText,
        request_payload: body,
        parsed_result: { movement },
        status: "error",
        error_message: insertErr?.message || "Error al insertar movimiento",
      });
      return NextResponse.json({ error: "INSERT_FAILED", message: insertErr?.message }, { status: 500 });
    }

    touchedAccountIds.add(inserted.account_id);
    if (inserted.to_account_id) touchedAccountIds.add(inserted.to_account_id);

    if (movement.tag_ids.length > 0) {
      await supabase.from("transaction_tags").insert(
        movement.tag_ids.map((tid) => ({
          transaction_id: inserted.id,
          tag_id: tid,
          user_id: userId,
        }))
      );
    }

    createdTransactions.push(inserted);
  }

  const primaryCreated = createdTransactions[0];
  const { data: updatedAccounts } = await supabase
    .from("accounts")
    .select("id, name, currency, current_balance")
    .in("id", Array.from(touchedAccountIds));

  const primaryBalance =
    (updatedAccounts || []).find((a) => a.id === primaryCreated.account_id) || null;

  await supabase.from("ai_ingestion_logs").insert({
    user_id: userId,
    api_key_id: apiKeyId,
    endpoint: "/api/v1/ai/ingest",
    raw_text: rawText,
    request_payload: body,
    parsed_result: { movements },
    created_transaction_id: primaryCreated.id,
    status: "success",
  });

  return NextResponse.json(
    {
      dry_run: false,
      idempotent: false,
      summary: buildReadableSummary(movements[0].movement, false, primaryBalance),
      proposal: movements[0].movement,
      transaction: primaryCreated,
      created_transactions: createdTransactions,
      matched_rules: movements.flatMap((m) => m.matchedRules),
      account_balance: primaryBalance,
      account_balances: updatedAccounts || [],
      warnings: parsed.warnings,
    },
    { status: 201 }
  );
}
