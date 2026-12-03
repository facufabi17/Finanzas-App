import type {
  AutomationRule,
  AutomationTrigger,
  Tag,
  TransactionStatus,
  TransactionType,
} from "@/types/finance";
import { normalizeText } from "@/lib/utils/format";

// Borrador de movimiento sobre el que se aplican las reglas automáticas
export interface RuleTransactionCandidate {
  account_id: string;
  to_account_id?: string | null;
  category_id?: string | null;
  subcategory_id?: string | null;
  amount: number;
  type: TransactionType;
  description: string;
  merchant?: string | null;
  notes?: string | null;
  status?: TransactionStatus;
  tag_ids?: string[];
}

export interface AppliedRuleResult {
  candidate: RuleTransactionCandidate;
  matchedRuleIds: string[];
  matchedRuleNames: string[];
}

// Evalúa si un movimiento cumple todas las condiciones configuradas en una regla
export function matchesAutomationRule(
  candidate: RuleTransactionCandidate,
  rule: AutomationRule
): boolean {
  const c = rule.conditions_json || {};
  const haystack = normalizeText(
    [candidate.description, candidate.merchant || "", candidate.notes || ""].join(" ")
  );

  if (c.type && candidate.type !== c.type) return false;
  if (c.account_id && candidate.account_id !== c.account_id) return false;

  if (typeof c.min_amount === "number" && !Number.isNaN(c.min_amount)) {
    if (candidate.amount < c.min_amount) return false;
  }
  if (typeof c.max_amount === "number" && !Number.isNaN(c.max_amount)) {
    if (candidate.amount > c.max_amount) return false;
  }

  if (c.text_contains && c.text_contains.trim()) {
    const terms = c.text_contains
      .split(",")
      .map((t) => normalizeText(t))
      .filter(Boolean);
    if (!terms.some((term) => haystack.includes(term))) return false;
  }

  if (c.text_equals && c.text_equals.trim()) {
    const target = normalizeText(c.text_equals);
    const descNorm = normalizeText(candidate.description || "");
    const merchNorm = normalizeText(candidate.merchant || "");
    if (descNorm !== target && merchNorm !== target) return false;
  }

  if (c.text_regex && c.text_regex.trim()) {
    try {
      const regex = new RegExp(c.text_regex, "i");
      const rawText = [
        candidate.description,
        candidate.merchant || "",
        candidate.notes || "",
      ].join(" ");
      if (!regex.test(rawText)) return false;
    } catch {
      return false;
    }
  }

  return true;
}

// Ejecuta todas las reglas activas ordenadas por prioridad para un evento dado
export function applyAutomationRules(
  input: RuleTransactionCandidate,
  rules: AutomationRule[],
  trigger: AutomationTrigger,
  availableTags: Tag[] = []
): AppliedRuleResult {
  const candidate: RuleTransactionCandidate = {
    ...input,
    tag_ids: [...(input.tag_ids || [])],
  };

  const activeRules = [...rules]
    .filter((r) => r.is_active && (r.trigger_event === trigger || r.trigger_event === "on_create"))
    .sort((a, b) => a.priority - b.priority);

  const matchedRuleIds: string[] = [];
  const matchedRuleNames: string[] = [];

  for (const rule of activeRules) {
    if (!matchesAutomationRule(candidate, rule)) continue;

    matchedRuleIds.push(rule.id);
    matchedRuleNames.push(rule.name);

    const a = rule.actions_json || {};
    if (a.set_category_id) candidate.category_id = a.set_category_id;
    if (a.set_subcategory_id) candidate.subcategory_id = a.set_subcategory_id;
    if (a.set_type) candidate.type = a.set_type;
    if (a.set_to_account_id && a.set_to_account_id !== candidate.account_id) {
      candidate.to_account_id = a.set_to_account_id;
    }
    if (a.set_status) candidate.status = a.set_status;
    if (a.set_merchant) candidate.merchant = a.set_merchant;

    const currentTags = new Set(candidate.tag_ids || []);
    if (Array.isArray(a.add_tag_ids)) {
      a.add_tag_ids.forEach((id) => currentTags.add(id));
    }
    if (Array.isArray(a.add_tag_names)) {
      for (const name of a.add_tag_names) {
        const found = availableTags.find(
          (t) => normalizeText(t.name) === normalizeText(name)
        );
        if (found) currentTags.add(found.id);
      }
    }
    candidate.tag_ids = Array.from(currentTags);
  }

  return { candidate, matchedRuleIds, matchedRuleNames };
}
