import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type {
  Account,
  AccountType,
  CategoryNature,
  ExchangeRate,
  Transaction,
  TransactionType,
} from "@/types/finance";

// Combina clases de Tailwind resolviendo conflictos automáticamente
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Redondeo exacto a 2 decimales evitando imprecisiones de punto flotante (IEEE 754)
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

// Formatea montos monetarios respetando siempre los centavos (sin redondear montos grandes)
export function formatCurrency(
  amount: number,
  currency = "ARS",
  hideAmounts = false
): string {
  if (hideAmounts) {
    return `${currency} ••••••`;
  }
  const safe = round2(Number(amount) || 0);
  const hasCents = Math.abs(safe - Math.trunc(safe)) > 0.0001;

  try {
    return new Intl.NumberFormat("es-AR", {
      style: "currency",
      currency,
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(safe);
  } catch {
    const sign = safe < 0 ? "-" : "";
    return `${sign}${currency} ${Math.abs(safe).toLocaleString("es-AR", {
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: 2,
    })}`;
  }
}

// Convierte un monto a la moneda base del usuario usando las tasas configuradas
export function convertToBase(
  amount: number,
  currency: string,
  baseCurrency: string,
  rates: ExchangeRate[],
  fallbackRate = 1
): number {
  if (!currency || currency === baseCurrency) return amount;
  const direct = rates.find(
    (r) =>
      r.from_currency.toUpperCase() === currency.toUpperCase() &&
      r.to_currency.toUpperCase() === baseCurrency.toUpperCase()
  );
  if (direct) return amount * direct.rate;

  const inverse = rates.find(
    (r) =>
      r.from_currency.toUpperCase() === baseCurrency.toUpperCase() &&
      r.to_currency.toUpperCase() === currency.toUpperCase()
  );
  if (inverse && inverse.rate > 0) return amount / inverse.rate;

  return amount * (fallbackRate || 1);
}

// Normaliza texto eliminando tildes y mayúsculas para búsqueda difusa y motor IA
export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
}

// Calcula el desglose exacto de una cuenta: inicial + ingresos - gastos + transf. entrantes - transf. salientes
export function computeAccountBreakdown(account: Account, transactions: Transaction[]) {
  let income = 0;
  let expense = 0;
  let transferIn = 0;
  let transferOut = 0;
  let txCount = 0;

  for (const tx of transactions) {
    if (tx.status !== "posted" && tx.status !== "reconciled") continue;
    const isFrom = tx.account_id === account.id;
    const isTo = tx.to_account_id === account.id && tx.type === "transfer";
    if (!isFrom && !isTo) continue;

    txCount++;
    const amt = Number(tx.amount) || 0;
    if (isFrom && tx.type === "income") income += amt;
    else if (isFrom && tx.type === "expense") expense += amt;
    else if (isFrom && tx.type === "transfer") transferOut += amt;
    if (isTo) transferIn += amt;
  }

  const netTransfers = round2(transferIn - transferOut);
  const computedBalance = round2(
    (Number(account.initial_balance) || 0) + income - expense + transferIn - transferOut
  );

  return {
    initial: round2(Number(account.initial_balance) || 0),
    income: round2(income),
    expense: round2(expense),
    transferIn: round2(transferIn),
    transferOut: round2(transferOut),
    netTransfers,
    computedBalance,
    txCount,
  };
}

// Metadatos conservados por compatibilidad con el esquema de base de datos
export const NATURE_META: Record<
  CategoryNature,
  { label: string; description: string; color: string; badgeClass: string }
> = {
  need: {
    label: "Esencial",
    description: "Gastos esenciales",
    color: "#10b981",
    badgeClass: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
  },
  want: {
    label: "Opcional",
    description: "Gastos opcionales",
    color: "#ec4899",
    badgeClass: "bg-pink-500/15 text-pink-400 border-pink-500/30",
  },
  must: {
    label: "Fijo",
    description: "Obligaciones fijas",
    color: "#f59e0b",
    badgeClass: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  },
};

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  bank: "Banco",
  wallet: "Billetera Virtual",
  cash: "Efectivo",
  credit_card: "Tarjeta de Crédito",
  investment: "Inversiones",
  receivable: "Por cobrar / Terceros",
  other: "Otra cuenta",
};

export const TX_TYPE_LABELS: Record<TransactionType, string> = {
  expense: "Gasto",
  income: "Ingreso",
  transfer: "Transferencia",
};

// Calcula inicio y fin del ciclo financiero actual según el día de corte configurado
export function getFinancialCycleRange(
  startDay: number,
  referenceDate = new Date()
): { start: Date; end: Date; label: string } {
  const safeDay = Math.min(Math.max(1, startDay || 1), 28);
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const day = referenceDate.getDate();

  let start: Date;
  let end: Date;

  if (day >= safeDay) {
    start = new Date(year, month, safeDay, 0, 0, 0, 0);
    end =
      safeDay === 1
        ? new Date(year, month + 1, 0, 23, 59, 59, 999)
        : new Date(year, month + 1, safeDay - 1, 23, 59, 59, 999);
  } else {
    start = new Date(year, month - 1, safeDay, 0, 0, 0, 0);
    end = new Date(year, month, safeDay - 1, 23, 59, 59, 999);
  }

  const fmt = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "short" });
  return {
    start,
    end,
    label: `${fmt.format(start)} - ${fmt.format(end)}`,
  };
}

export function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("es-AR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

// Devuelve fecha local YYYY-MM-DD (evita desfases de día por UTC-3 después de las 21:00)
export function formatDateInput(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Devuelve clave mensual local YYYY-MM
export function formatLocalMonthKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Genera un UUID v4 compatible en navegador y servidor
export function createId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
