import type { AuthenticatedApiContext } from "@/lib/api/auth";
import { normalizeText } from "@/lib/utils/format";
import type {
  Account,
  ApiKeyScope,
  Category,
  RecurrenceFrequency,
  Subcategory,
  Tag,
} from "@/types/finance";

export interface McpToolResult {
  content: Array<{ type: "text"; text: string }>;
  isError: boolean;
}

export function okResult(data: unknown): McpToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    isError: false,
  };
}

export function errResult(message: string, details?: unknown): McpToolResult {
  const payload = details !== undefined ? { error: message, details } : { error: message };
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    isError: true,
  };
}

// Verifica si el contexto autenticado cuenta con al menos uno de los scopes permitidos
export function hasAnyScope(ctx: AuthenticatedApiContext, allowed: ApiKeyScope[]): boolean {
  if (!ctx.scopes || ctx.scopes.length === 0) return false;
  return allowed.some((s) => ctx.scopes.includes(s));
}

export function requireWriteScope(ctx: AuthenticatedApiContext): McpToolResult | null {
  if (!hasAnyScope(ctx, ["write:transactions"])) {
    return errResult(
      "Permisos insuficientes: se requiere el scope 'write:transactions' para crear, modificar o eliminar registros."
    );
  }
  return null;
}

export function requireReadScope(ctx: AuthenticatedApiContext): McpToolResult | null {
  if (!hasAnyScope(ctx, ["read:context", "read:summary", "read:transactions"])) {
    return errResult(
      "Permisos insuficientes: se requiere al menos un scope de lectura ('read:context', 'read:summary' o 'read:transactions')."
    );
  }
  return null;
}

// Resuelve una cuenta por UUID, nombre exacto normalizado o coincidencia parcial
export async function resolveAccountRef(
  ctx: AuthenticatedApiContext,
  ref: string,
  includeArchived = true
): Promise<Account | null> {
  const trimmed = ref.trim();
  if (!trimmed) return null;

  let query = ctx.supabase.from("accounts").select("*").eq("user_id", ctx.userId);
  if (!includeArchived) query = query.eq("is_archived", false);
  const { data } = await query;
  const list = (data || []) as Account[];

  const byId = list.find((a) => a.id === trimmed);
  if (byId) return byId;

  const norm = normalizeText(trimmed);
  const byExact = list.find((a) => normalizeText(a.name) === norm);
  if (byExact) return byExact;

  const byContains = list.find((a) => {
    const an = normalizeText(a.name);
    return an.includes(norm) || norm.includes(an);
  });
  return byContains || null;
}

// Resuelve una categoría por UUID, nombre exacto o coincidencia parcial
export async function resolveCategoryRef(
  ctx: AuthenticatedApiContext,
  ref: string
): Promise<Category | null> {
  const trimmed = ref.trim();
  if (!trimmed) return null;

  const { data } = await ctx.supabase
    .from("categories")
    .select("*")
    .eq("user_id", ctx.userId);
  const list = (data || []) as Category[];

  const byId = list.find((c) => c.id === trimmed);
  if (byId) return byId;

  const norm = normalizeText(trimmed);
  const byExact = list.find((c) => normalizeText(c.name) === norm);
  if (byExact) return byExact;

  return list.find((c) => normalizeText(c.name).includes(norm)) || null;
}

// Resuelve una subcategoría por UUID, nombre exacto o coincidencia parcial (priorizando categoría padre)
export async function resolveSubcategoryRef(
  ctx: AuthenticatedApiContext,
  ref: string,
  preferredCategoryId?: string | null
): Promise<Subcategory | null> {
  const trimmed = ref.trim();
  if (!trimmed) return null;

  const { data } = await ctx.supabase
    .from("subcategories")
    .select("*")
    .eq("user_id", ctx.userId);
  const list = (data || []) as Subcategory[];

  const byId = list.find((s) => s.id === trimmed);
  if (byId) return byId;

  const norm = normalizeText(trimmed);
  const pool = preferredCategoryId
    ? list.filter((s) => s.category_id === preferredCategoryId)
    : list;

  const search = (items: Subcategory[]) =>
    items.find((s) => normalizeText(s.name) === norm) ||
    items.find((s) => normalizeText(s.name).includes(norm)) ||
    null;

  return search(pool) || (preferredCategoryId ? search(list) : null);
}

// Resuelve una lista de etiquetas (IDs o nombres) devolviendo sus UUIDs; si createMissing=true las crea
export async function resolveTagRefs(
  ctx: AuthenticatedApiContext,
  refs: string[],
  createMissing = false
): Promise<Tag[]> {
  if (!refs.length) return [];

  const { data } = await ctx.supabase.from("tags").select("*").eq("user_id", ctx.userId);
  const existing = (data || []) as Tag[];
  const resolved: Tag[] = [];
  const seen = new Set<string>();

  for (const raw of refs) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const norm = normalizeText(trimmed);
    let found = existing.find((t) => t.id === trimmed || normalizeText(t.name) === norm) || null;
    if (!found && createMissing) {
      const { data: created } = await ctx.supabase
        .from("tags")
        .insert({ user_id: ctx.userId, name: trimmed, color: "#8b5cf6" })
        .select("*")
        .single();
      if (created) {
        found = created as Tag;
        existing.push(found);
      }
    }
    if (found && !seen.has(found.id)) {
      seen.add(found.id);
      resolved.push(found);
    }
  }
  return resolved;
}

// Convierte una fecha string (YYYY-MM-DD o ISO) a ISO válido
export function parseIsoDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  // Si viene como YYYY-MM-DD puro, fijar mediodía UTC para evitar corrimiento de día por zona horaria
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T12:00:00.000Z`;
  }
  const d = new Date(trimmed);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

// Calcula la siguiente fecha YYYY-MM-DD según frecuencia de recurrencia
export function advanceDueDate(currentDateStr: string, frequency: RecurrenceFrequency): string {
  const base = new Date(`${currentDateStr.slice(0, 10)}T12:00:00.000Z`);
  if (Number.isNaN(base.getTime())) return currentDateStr.slice(0, 10);

  if (frequency === "daily") base.setUTCDate(base.getUTCDate() + 1);
  else if (frequency === "weekly") base.setUTCDate(base.getUTCDate() + 7);
  else if (frequency === "biweekly") base.setUTCDate(base.getUTCDate() + 14);
  else if (frequency === "monthly") base.setUTCMonth(base.getUTCMonth() + 1);
  else if (frequency === "yearly") base.setUTCFullYear(base.getUTCFullYear() + 1);

  return base.toISOString().slice(0, 10);
}

// Consulta los saldos actualizados de un conjunto de cuentas tras una operación
export async function fetchAccountBalances(
  ctx: AuthenticatedApiContext,
  accountIds: Array<string | null | undefined>
) {
  const uniqueIds = Array.from(new Set(accountIds.filter((x): x is string => Boolean(x))));
  if (uniqueIds.length === 0) return [];
  const { data } = await ctx.supabase
    .from("accounts")
    .select("id, name, account_type, currency, current_balance")
    .eq("user_id", ctx.userId)
    .in("id", uniqueIds);
  return (data || []).map((a) => ({
    ...a,
    current_balance: Number(a.current_balance),
  }));
}
