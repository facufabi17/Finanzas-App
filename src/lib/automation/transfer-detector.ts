import type { Transaction } from "@/types/finance";
import { normalizeText } from "@/lib/utils/format";

// Candidato de par de movimientos que corresponden a una transferencia propia o DEBIN
export interface TransferPairSuggestion {
  outgoing: Transaction;
  incoming: Transaction;
  confidence: number;
  reason: string;
  daysDiff: number;
}

const TRANSFER_HINTS = [
  "debin",
  "transferencia",
  "transf",
  "propia",
  "traspaso",
  "envio de dinero",
  "ingreso de dinero",
  "cuenta propia",
  "mercado pago",
  "galicia",
  "brubank",
  "uala",
  "santander",
  "bbva",
  "nacion",
];

// Detecta pares gasto/ingreso de igual monto entre cuentas propias dentro de 0 a 3 días
export function detectTransferPairs(
  transactions: Transaction[],
  maxDaysDiff = 3
): TransferPairSuggestion[] {
  const expenses = transactions.filter(
    (t) => t.type === "expense" && !t.linked_transaction_id
  );
  const incomes = transactions.filter(
    (t) => t.type === "income" && !t.linked_transaction_id
  );

  const usedIncomeIds = new Set<string>();
  const suggestions: TransferPairSuggestion[] = [];

  for (const exp of expenses) {
    const expTime = new Date(exp.transaction_date).getTime();
    if (Number.isNaN(expTime)) continue;

    let bestMatch: { inc: Transaction; score: number; daysDiff: number; reason: string } | null = null;

    for (const inc of incomes) {
      if (usedIncomeIds.has(inc.id)) continue;
      if (inc.account_id === exp.account_id) continue;
      if (inc.currency !== exp.currency) continue;
      if (Math.abs(exp.amount - inc.amount) > 0.05) continue;

      const incTime = new Date(inc.transaction_date).getTime();
      if (Number.isNaN(incTime)) continue;

      const daysDiff = Math.abs(expTime - incTime) / (1000 * 60 * 60 * 24);
      if (daysDiff > maxDaysDiff) continue;

      const expText = normalizeText(`${exp.description} ${exp.merchant || ""} ${exp.notes || ""}`);
      const incText = normalizeText(`${inc.description} ${inc.merchant || ""} ${inc.notes || ""}`);

      let score = 0.72;
      const reasons: string[] = ["Mismo monto en cuentas distintas"];

      if (daysDiff <= 1) {
        score += 0.14;
        reasons.push("misma fecha o ±24h");
      } else {
        reasons.push(`diferencia de ${Math.round(daysDiff)} días`);
      }

      if (expText.includes("debin") || incText.includes("debin")) {
        score += 0.12;
        reasons.push("referencia DEBIN");
      } else if (TRANSFER_HINTS.some((h) => expText.includes(h) || incText.includes(h))) {
        score += 0.08;
        reasons.push("palabras clave de transferencia");
      }

      if (!bestMatch || score > bestMatch.score) {
        bestMatch = {
          inc,
          score: Math.min(0.99, score),
          daysDiff: Number(daysDiff.toFixed(1)),
          reason: reasons.join(" · "),
        };
      }
    }

    if (bestMatch) {
      usedIncomeIds.add(bestMatch.inc.id);
      suggestions.push({
        outgoing: exp,
        incoming: bestMatch.inc,
        confidence: bestMatch.score,
        reason: bestMatch.reason,
        daysDiff: bestMatch.daysDiff,
      });
    }
  }

  return suggestions.sort((a, b) => b.confidence - a.confidence);
}
