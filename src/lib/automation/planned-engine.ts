import type {
  Account,
  ExchangeRate,
  PlannedPayment,
  RecurrenceFrequency,
} from "@/types/finance";
import { convertToBase } from "@/lib/utils/format";

// Calcula la próxima fecha de vencimiento según la frecuencia de recurrencia
export function computeNextDueDate(
  currentIsoDate: string,
  frequency: RecurrenceFrequency
): string {
  const [y, m, d] = currentIsoDate.slice(0, 10).split("-").map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);

  switch (frequency) {
    case "daily":
      date.setDate(date.getDate() + 1);
      break;
    case "weekly":
      date.setDate(date.getDate() + 7);
      break;
    case "biweekly":
      date.setDate(date.getDate() + 14);
      break;
    case "monthly":
      date.setMonth(date.getMonth() + 1);
      break;
    case "yearly":
      date.setFullYear(date.getFullYear() + 1);
      break;
    case "once":
    default:
      return currentIsoDate.slice(0, 10);
  }

  const ny = date.getFullYear();
  const nm = String(date.getMonth() + 1).padStart(2, "0");
  const nd = String(date.getDate()).padStart(2, "0");
  return `${ny}-${nm}-${nd}`;
}

export interface ForecastPoint {
  date: string;
  label: string;
  projectedBalance: number;
  dailyNet: number;
  events: string[];
}

// Genera una proyección diaria del saldo total a N días (30/60/90) integrando pagos planificados
export function buildBalanceForecast(
  accounts: Account[],
  plannedPayments: PlannedPayment[],
  baseCurrency: string,
  rates: ExchangeRate[],
  days = 30
): ForecastPoint[] {
  const startingBalance = accounts
    .filter((a) => !a.is_archived && a.include_in_net_worth)
    .reduce(
      (sum, acc) =>
        sum + convertToBase(acc.current_balance, acc.currency, baseCurrency, rates),
      0
    );

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const horizonEnd = new Date(today);
  horizonEnd.setDate(horizonEnd.getDate() + days);

  const dailyMap = new Map<string, { delta: number; events: string[] }>();

  for (const pp of plannedPayments) {
    if (!pp.is_active || pp.type === "transfer") continue;

    let cursor = pp.next_due_date.slice(0, 10);
    let safety = 0;

    while (safety < 120) {
      safety++;
      const [y, m, d] = cursor.split("-").map(Number);
      const dt = new Date(y, (m || 1) - 1, d || 1);
      if (dt > horizonEnd) break;
      if (pp.end_date && cursor > pp.end_date.slice(0, 10)) break;

      if (dt >= today) {
        const baseAmount = convertToBase(pp.amount, pp.currency, baseCurrency, rates);
        const signed = pp.type === "income" ? baseAmount : -baseAmount;
        const entry = dailyMap.get(cursor) || { delta: 0, events: [] };
        entry.delta += signed;
        entry.events.push(`${pp.title} (${pp.type === "income" ? "+" : "-"}${Math.round(baseAmount)})`);
        dailyMap.set(cursor, entry);
      }

      if (pp.frequency === "once") break;
      const next = computeNextDueDate(cursor, pp.frequency);
      if (next === cursor) break;
      cursor = next;
    }
  }

  const points: ForecastPoint[] = [];
  let running = startingBalance;
  const labelFmt = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "short" });

  for (let i = 0; i <= days; i++) {
    const dt = new Date(today);
    dt.setDate(today.getDate() + i);
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    const item = dailyMap.get(key);
    const dailyNet = item ? item.delta : 0;
    running += dailyNet;

    points.push({
      date: key,
      label: labelFmt.format(dt),
      projectedBalance: Math.round(running),
      dailyNet: Math.round(dailyNet),
      events: item ? item.events : [],
    });
  }

  return points;
}