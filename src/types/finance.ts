// Tipos principales del modelo de datos de FinanzasPro (alineados con supabase/schema.sql)

export type AccountType =
  | "bank"
  | "wallet"
  | "cash"
  | "credit_card"
  | "investment"
  | "receivable"
  | "other";

export type CategoryNature = "need" | "want" | "must";
export type FlowType = "expense" | "income" | "both";
export type TransactionType = "income" | "expense" | "transfer";
export type TransactionStatus = "posted" | "planned" | "reconciled";
export type TransactionSource = "manual" | "csv_import" | "automation" | "ai_api";
export type RecurrenceFrequency =
  | "once"
  | "daily"
  | "weekly"
  | "biweekly"
  | "monthly"
  | "yearly";
export type DebtDirection = "lent" | "borrowed";
export type DebtStatus = "active" | "settled";
export type GoalStatus = "active" | "paused" | "completed";
export type ShoppingPriority = "low" | "medium" | "high";
export type AutomationTrigger = "on_create" | "on_import" | "on_ai_ingest";
export type ApiKeyScope =
  | "read:context"
  | "read:summary"
  | "read:transactions"
  | "write:transactions"
  | "ai:ingest";

export interface Profile {
  id: string;
  full_name: string | null;
  base_currency: string;
  financial_cycle_start_day: number;
  hide_amounts: boolean;
  timezone: string;
  theme: "dark" | "light" | "system";
  created_at?: string;
}

export interface ExchangeRate {
  id: string;
  user_id: string;
  from_currency: string;
  to_currency: string;
  rate: number;
  source: string;
  updated_at: string;
}

export interface Account {
  id: string;
  user_id: string;
  name: string;
  account_type: AccountType;
  currency: string;
  initial_balance: number;
  current_balance: number;
  credit_limit: number | null;
  closing_day: number | null;
  due_day: number | null;
  color: string;
  icon: string;
  is_archived: boolean;
  include_in_net_worth: boolean;
  created_at: string;
}

export interface InvestmentHolding {
  id: string;
  user_id: string;
  account_id: string;
  symbol: string;
  asset_name: string;
  asset_type: "stock" | "cedear" | "bond" | "etf" | "crypto" | "fci" | "plazo_fijo" | "other";
  quantity: number;
  avg_buy_price: number;
  current_price: number;
  currency: string;
  updated_at: string;
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  nature: CategoryNature;
  flow_type: FlowType;
  icon: string;
  color: string;
  is_hidden: boolean;
  sort_order: number;
}

export interface Subcategory {
  id: string;
  user_id: string;
  category_id: string;
  name: string;
  icon: string;
  color: string | null;
  is_hidden: boolean;
}

export interface Tag {
  id: string;
  user_id: string;
  name: string;
  color: string;
}

export interface TransactionTemplate {
  id: string;
  user_id: string;
  name: string;
  account_id: string | null;
  to_account_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  amount: number | null;
  type: TransactionType;
  description: string | null;
  merchant: string | null;
  tag_ids: string[];
}

export interface Transaction {
  id: string;
  user_id: string;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  amount: number;
  currency: string;
  exchange_rate_to_base: number;
  type: TransactionType;
  description: string;
  merchant: string | null;
  notes: string | null;
  transaction_date: string;
  status: TransactionStatus;
  linked_transaction_id: string | null;
  source: TransactionSource;
  external_ref: string | null;
  tag_ids: string[];
  created_at: string;
}

export interface Budget {
  id: string;
  user_id: string;
  name: string;
  category_id: string | null;
  subcategory_id: string | null;
  account_id: string | null;
  amount_limit: number;
  currency: string;
  period: "weekly" | "monthly" | "yearly";
  alert_threshold_pct: number;
  is_active: boolean;
}

export interface PlannedPayment {
  id: string;
  user_id: string;
  title: string;
  account_id: string;
  to_account_id: string | null;
  category_id: string | null;
  subcategory_id: string | null;
  amount: number;
  currency: string;
  type: TransactionType;
  frequency: RecurrenceFrequency;
  next_due_date: string;
  end_date: string | null;
  auto_post: boolean;
  is_active: boolean;
  notes: string | null;
  last_posted_at: string | null;
}

export interface DebtPayment {
  id: string;
  debt_id: string;
  transaction_id: string | null;
  amount: number;
  payment_date: string;
  notes: string | null;
}

export interface Debt {
  id: string;
  user_id: string;
  direction: DebtDirection;
  counterparty_name: string;
  original_amount: number;
  remaining_amount: number;
  currency: string;
  due_date: string | null;
  status: DebtStatus;
  notes: string | null;
  payments?: DebtPayment[];
  created_at: string;
}

export interface Goal {
  id: string;
  user_id: string;
  name: string;
  target_amount: number;
  current_amount: number;
  currency: string;
  target_date: string | null;
  linked_account_id: string | null;
  status: GoalStatus;
  color: string;
  icon: string;
  created_at: string;
}

export interface ShoppingList {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  is_archived: boolean;
  created_at: string;
}

export interface ShoppingListItem {
  id: string;
  user_id: string;
  shopping_list_id: string;
  name: string;
  estimated_price: number;
  currency: string;
  priority: ShoppingPriority;
  category_id: string | null;
  is_purchased: boolean;
  purchased_transaction_id: string | null;
  notes: string | null;
}

export interface AutomationConditions {
  text_contains?: string;
  text_regex?: string;
  text_equals?: string;
  min_amount?: number;
  max_amount?: number;
  type?: TransactionType;
  account_id?: string;
}

export interface AutomationActions {
  set_category_id?: string;
  set_subcategory_id?: string;
  add_tag_ids?: string[];
  add_tag_names?: string[];
  set_type?: TransactionType;
  set_to_account_id?: string;
  set_status?: TransactionStatus;
  set_merchant?: string;
}

export interface AutomationRule {
  id: string;
  user_id: string;
  name: string;
  priority: number;
  is_active: boolean;
  trigger_event: AutomationTrigger;
  conditions_json: AutomationConditions;
  actions_json: AutomationActions;
  match_count: number;
  created_at: string;
}

export interface ApiKeyRecord {
  id: string;
  user_id: string;
  name: string;
  key_prefix: string;
  scopes: ApiKeyScope[];
  last_used_at: string | null;
  is_active: boolean;
  created_at: string;
}

export interface AiIngestionLog {
  id: string;
  user_id: string;
  api_key_id: string | null;
  endpoint: string;
  raw_text: string | null;
  request_payload: Record<string, unknown>;
  parsed_result: Record<string, unknown> | null;
  created_transaction_id: string | null;
  status: "success" | "dry_run" | "error" | "duplicate";
  error_message: string | null;
  created_at: string;
}

export interface FinanceDataset {
  profile: Profile;
  accounts: Account[];
  holdings: InvestmentHolding[];
  categories: Category[];
  subcategories: Subcategory[];
  tags: Tag[];
  templates: TransactionTemplate[];
  transactions: Transaction[];
  budgets: Budget[];
  plannedPayments: PlannedPayment[];
  debts: Debt[];
  goals: Goal[];
  shoppingLists: ShoppingList[];
  shoppingListItems: ShoppingListItem[];
  automationRules: AutomationRule[];
  apiKeys: ApiKeyRecord[];
  aiLogs: AiIngestionLog[];
  exchangeRates: ExchangeRate[];
}
