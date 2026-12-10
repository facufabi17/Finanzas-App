-- ==============================================================================
-- FINANZASPRO - ESQUEMA COMPLETO PARA SUPABASE (PostgreSQL + RLS + Triggers)
-- Ejecutar íntegramente en el SQL Editor de tu proyecto Supabase.
-- ==============================================================================

-- Habilitar extensión para generación de UUIDs y hashing
create extension if not exists pgcrypto;

-- ==============================================================================
-- 1. FUNCIÓN AUXILIAR PARA ACTUALIZAR updated_at
-- ==============================================================================
create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ==============================================================================
-- 2. TABLA: profiles (Configuración personal del usuario)
-- ==============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  base_currency text not null default 'ARS',
  financial_cycle_start_day smallint not null default 1 check (financial_cycle_start_day between 1 and 28),
  hide_amounts boolean not null default false,
  timezone text not null default 'America/Argentina/Buenos_Aires',
  theme text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();

-- ==============================================================================
-- 3. TABLA: exchange_rates (Tipos de cambio configurables por el usuario)
-- ==============================================================================
create table if not exists public.exchange_rates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  from_currency text not null,
  to_currency text not null,
  rate numeric(18, 6) not null check (rate > 0),
  source text not null default 'manual',
  updated_at timestamptz not null default now(),
  unique (user_id, from_currency, to_currency)
);

-- ==============================================================================
-- 4. TABLA: accounts (Cuentas ilimitadas: bancos, billeteras, tarjetas, inversiones)
-- ==============================================================================
create table if not exists public.accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  account_type text not null check (account_type in ('bank', 'wallet', 'cash', 'credit_card', 'investment', 'receivable', 'other')),
  currency text not null default 'ARS',
  initial_balance numeric(18, 2) not null default 0,
  current_balance numeric(18, 2) not null default 0,
  credit_limit numeric(18, 2),
  closing_day smallint check (closing_day is null or (closing_day between 1 and 31)),
  due_day smallint check (due_day is null or (due_day between 1 and 31)),
  color text not null default '#10b981',
  icon text not null default 'wallet',
  is_archived boolean not null default false,
  include_in_net_worth boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_accounts_user on public.accounts(user_id);
create index if not exists idx_accounts_user_active on public.accounts(user_id, is_archived);

create trigger trg_accounts_updated_at
  before update on public.accounts
  for each row execute function public.handle_updated_at();

-- ==============================================================================
-- 5. TABLA: investment_holdings (Tenencias/activos dentro de cuentas de inversión)
-- ==============================================================================
create table if not exists public.investment_holdings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  symbol text not null,
  asset_name text not null,
  asset_type text not null default 'stock' check (asset_type in ('stock', 'cedear', 'bond', 'etf', 'crypto', 'fci', 'plazo_fijo', 'other')),
  quantity numeric(18, 6) not null default 0,
  avg_buy_price numeric(18, 4) not null default 0,
  current_price numeric(18, 4) not null default 0,
  currency text not null default 'USD',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_holdings_user_account on public.investment_holdings(user_id, account_id);

-- ==============================================================================
-- 6. TABLAS: categories y subcategories (Jerárquicas con naturaleza Necesito/Quiero/Debo)
-- ==============================================================================
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  nature text not null default 'need' check (nature in ('need', 'want', 'must')),
  flow_type text not null default 'expense' check (flow_type in ('expense', 'income', 'both')),
  icon text not null default 'tag',
  color text not null default '#6366f1',
  is_hidden boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_categories_user on public.categories(user_id);

create table if not exists public.subcategories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete cascade,
  name text not null,
  icon text not null default 'dot',
  color text,
  is_hidden boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_subcategories_user_cat on public.subcategories(user_id, category_id);

-- ==============================================================================
-- 7. TABLA: tags (Etiquetas flexibles)
-- ==============================================================================
create table if not exists public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#8b5cf6',
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create index if not exists idx_tags_user on public.tags(user_id);

-- ==============================================================================
-- 8. TABLA: templates (Plantillas rápidas de movimientos)
-- ==============================================================================
create table if not exists public.templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  account_id uuid references public.accounts(id) on delete set null,
  to_account_id uuid references public.accounts(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  subcategory_id uuid references public.subcategories(id) on delete set null,
  amount numeric(18, 2),
  type text not null check (type in ('income', 'expense', 'transfer')),
  description text,
  merchant text,
  tag_ids uuid[] not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists idx_templates_user on public.templates(user_id);

-- ==============================================================================
-- 9. TABLA: transactions (Registro principal de movimientos)
-- ==============================================================================
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id uuid not null references public.accounts(id) on delete cascade,
  to_account_id uuid references public.accounts(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  subcategory_id uuid references public.subcategories(id) on delete set null,
  amount numeric(18, 2) not null check (amount > 0),
  currency text not null default 'ARS',
  exchange_rate_to_base numeric(18, 6) not null default 1 check (exchange_rate_to_base > 0),
  type text not null check (type in ('income', 'expense', 'transfer')),
  description text not null default '',
  merchant text,
  notes text,
  transaction_date timestamptz not null default now(),
  status text not null default 'posted' check (status in ('posted', 'planned', 'reconciled')),
  linked_transaction_id uuid references public.transactions(id) on delete set null,
  source text not null default 'manual' check (source in ('manual', 'csv_import', 'automation', 'ai_api')),
  external_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (type <> 'transfer' or to_account_id is null or to_account_id <> account_id)
);

create index if not exists idx_transactions_user_date on public.transactions(user_id, transaction_date desc);
create index if not exists idx_transactions_account on public.transactions(account_id);
create index if not exists idx_transactions_to_account on public.transactions(to_account_id) where to_account_id is not null;
create index if not exists idx_transactions_category on public.transactions(category_id);
create index if not exists idx_transactions_type on public.transactions(user_id, type);
create unique index if not exists idx_transactions_user_external_ref
  on public.transactions(user_id, external_ref)
  where external_ref is not null;

create trigger trg_transactions_updated_at
  before update on public.transactions
  for each row execute function public.handle_updated_at();

-- Relación muchos a muchos entre movimientos y etiquetas
create table if not exists public.transaction_tags (
  transaction_id uuid not null references public.transactions(id) on delete cascade,
  tag_id uuid not null references public.tags(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  primary key (transaction_id, tag_id)
);

create index if not exists idx_transaction_tags_user on public.transaction_tags(user_id, tag_id);

-- ==============================================================================
-- 10. TRIGGERS DE CONSISTENCIA AUTOMÁTICA DE SALDOS DE CUENTAS
-- ==============================================================================
create or replace function public.recalculate_account_balance(p_account_id uuid)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  v_initial numeric(18, 2);
  v_delta numeric(18, 2);
  v_new_balance numeric(18, 2);
begin
  if p_account_id is null then
    return null;
  end if;

  select initial_balance into v_initial
  from public.accounts
  where id = p_account_id;

  if not found then
    return null;
  end if;

  select coalesce(sum(
    case
      when status not in ('posted', 'reconciled') then 0
      when account_id = p_account_id and type = 'income' then amount
      when account_id = p_account_id and type = 'expense' then -amount
      when account_id = p_account_id and type = 'transfer' then -amount
      when to_account_id = p_account_id and type = 'transfer' then amount
      else 0
    end
  ), 0)
  into v_delta
  from public.transactions
  where account_id = p_account_id or to_account_id = p_account_id;

  v_new_balance := coalesce(v_initial, 0) + coalesce(v_delta, 0);

  update public.accounts
  set current_balance = v_new_balance,
      updated_at = now()
  where id = p_account_id;

  return v_new_balance;
end;
$$;

create or replace function public.sync_account_balances_on_transaction()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    perform public.recalculate_account_balance(new.account_id);
    if new.to_account_id is not null then
      perform public.recalculate_account_balance(new.to_account_id);
    end if;
    return new;
  elsif tg_op = 'UPDATE' then
    perform public.recalculate_account_balance(old.account_id);
    if old.to_account_id is not null then
      perform public.recalculate_account_balance(old.to_account_id);
    end if;
    if new.account_id is distinct from old.account_id then
      perform public.recalculate_account_balance(new.account_id);
    end if;
    if new.to_account_id is not null and new.to_account_id is distinct from old.to_account_id then
      perform public.recalculate_account_balance(new.to_account_id);
    end if;
    return new;
  elsif tg_op = 'DELETE' then
    perform public.recalculate_account_balance(old.account_id);
    if old.to_account_id is not null then
      perform public.recalculate_account_balance(old.to_account_id);
    end if;
    return old;
  end if;
  return null;
end;
$$;

drop trigger if exists trg_transactions_sync_balance on public.transactions;
create trigger trg_transactions_sync_balance
  after insert or update or delete on public.transactions
  for each row execute function public.sync_account_balances_on_transaction();

-- También recalcular cuando cambia el initial_balance de una cuenta
create or replace function public.sync_balance_on_initial_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.current_balance := coalesce(new.initial_balance, 0);
    return new;
  elsif tg_op = 'UPDATE' and new.initial_balance is distinct from old.initial_balance then
    new.current_balance := coalesce(old.current_balance, 0) + (coalesce(new.initial_balance, 0) - coalesce(old.initial_balance, 0));
    return new;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_accounts_initial_balance on public.accounts;
create trigger trg_accounts_initial_balance
  before insert or update on public.accounts
  for each row execute function public.sync_balance_on_initial_change();

-- ==============================================================================
-- 11. TABLA: budgets (Presupuestos mensuales o periódicos)
-- ==============================================================================
create table if not exists public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  category_id uuid references public.categories(id) on delete cascade,
  subcategory_id uuid references public.subcategories(id) on delete set null,
  account_id uuid references public.accounts(id) on delete set null,
  amount_limit numeric(18, 2) not null check (amount_limit > 0),
  currency text not null default 'ARS',
  period text not null default 'monthly' check (period in ('weekly', 'monthly', 'yearly')),
  alert_threshold_pct smallint not null default 80 check (alert_threshold_pct between 1 and 100),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_budgets_user on public.budgets(user_id);

-- ==============================================================================
-- 12. TABLA: planned_payments (Pagos y cobros recurrentes/programados)
-- ==============================================================================
create table if not exists public.planned_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  account_id uuid not null references public.accounts(id) on delete cascade,
  to_account_id uuid references public.accounts(id) on delete set null,
  category_id uuid references public.categories(id) on delete set null,
  subcategory_id uuid references public.subcategories(id) on delete set null,
  amount numeric(18, 2) not null check (amount > 0),
  currency text not null default 'ARS',
  type text not null check (type in ('income', 'expense', 'transfer')),
  frequency text not null default 'monthly' check (frequency in ('once', 'daily', 'weekly', 'biweekly', 'monthly', 'yearly')),
  next_due_date date not null,
  end_date date,
  auto_post boolean not null default false,
  is_active boolean not null default true,
  notes text,
  last_posted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_planned_payments_user_due on public.planned_payments(user_id, next_due_date);

-- ==============================================================================
-- 13. TABLA: debts y debt_payments (Dinero prestado o pedido a terceros)
-- ==============================================================================
create table if not exists public.debts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  direction text not null check (direction in ('lent', 'borrowed')),
  counterparty_name text not null,
  original_amount numeric(18, 2) not null check (original_amount > 0),
  remaining_amount numeric(18, 2) not null check (remaining_amount >= 0),
  currency text not null default 'ARS',
  due_date date,
  status text not null default 'active' check (status in ('active', 'settled')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_debts_user_status on public.debts(user_id, status);

create table if not exists public.debt_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  debt_id uuid not null references public.debts(id) on delete cascade,
  transaction_id uuid references public.transactions(id) on delete set null,
  amount numeric(18, 2) not null check (amount > 0),
  payment_date timestamptz not null default now(),
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_debt_payments_debt on public.debt_payments(debt_id);

-- ==============================================================================
-- 14. TABLA: goals y goal_contributions (Metas de ahorro)
-- ==============================================================================
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  target_amount numeric(18, 2) not null check (target_amount > 0),
  current_amount numeric(18, 2) not null default 0 check (current_amount >= 0),
  currency text not null default 'ARS',
  target_date date,
  linked_account_id uuid references public.accounts(id) on delete set null,
  status text not null default 'active' check (status in ('active', 'paused', 'completed')),
  color text not null default '#10b981',
  icon text not null default 'target',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_goals_user on public.goals(user_id);

create table if not exists public.goal_contributions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  goal_id uuid not null references public.goals(id) on delete cascade,
  transaction_id uuid references public.transactions(id) on delete set null,
  amount numeric(18, 2) not null check (amount > 0),
  contribution_date timestamptz not null default now(),
  notes text
);

-- ==============================================================================
-- 15. TABLAS: shopping_lists y shopping_list_items (Listas de compras previas)
-- ==============================================================================
create table if not exists public.shopping_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  is_archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_shopping_lists_user on public.shopping_lists(user_id);

create table if not exists public.shopping_list_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  shopping_list_id uuid not null references public.shopping_lists(id) on delete cascade,
  name text not null,
  estimated_price numeric(18, 2) not null default 0 check (estimated_price >= 0),
  currency text not null default 'ARS',
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  category_id uuid references public.categories(id) on delete set null,
  is_purchased boolean not null default false,
  purchased_transaction_id uuid references public.transactions(id) on delete set null,
  notes text,
  created_at timestamptz not null default now()
);

create index if not exists idx_shopping_items_list on public.shopping_list_items(shopping_list_id);

-- ==============================================================================
-- 16. TABLA: automation_rules (Motor de reglas automáticas)
-- ==============================================================================
create table if not exists public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  priority integer not null default 10,
  is_active boolean not null default true,
  trigger_event text not null default 'on_create' check (trigger_event in ('on_create', 'on_import', 'on_ai_ingest')),
  conditions_json jsonb not null default '{}'::jsonb,
  actions_json jsonb not null default '{}'::jsonb,
  match_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_automation_rules_user_priority on public.automation_rules(user_id, is_active, priority);

-- ==============================================================================
-- 17. TABLA: api_keys (Claves de API con hash SHA-256 y scopes granulares)
-- ==============================================================================
create table if not exists public.api_keys (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  key_prefix text not null,
  key_hash text not null unique,
  scopes text[] not null default array['read:summary', 'write:transactions', 'ai:ingest'],
  last_used_at timestamptz,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_api_keys_user on public.api_keys(user_id);
create index if not exists idx_api_keys_hash on public.api_keys(key_hash) where is_active = true;

-- ==============================================================================
-- 18. TABLA: ai_ingestion_logs (Auditoría de llamadas desde IA / API)
-- ==============================================================================
create table if not exists public.ai_ingestion_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  api_key_id uuid references public.api_keys(id) on delete set null,
  endpoint text not null default '/api/v1/ai/ingest',
  raw_text text,
  request_payload jsonb not null default '{}'::jsonb,
  parsed_result jsonb,
  created_transaction_id uuid references public.transactions(id) on delete set null,
  status text not null default 'success' check (status in ('success', 'dry_run', 'error', 'duplicate')),
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_logs_user_date on public.ai_ingestion_logs(user_id, created_at desc);

-- ==============================================================================
-- 18b. TABLAS OAuth 2.0: oauth_clients, oauth_codes y oauth_tokens (MCP Remoto)
-- ==============================================================================
create table if not exists public.oauth_clients (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'Conector MCP Remoto',
  client_id text not null unique,
  client_secret_prefix text not null,
  client_secret_hash text not null,
  allowed_redirect_uris text[] not null default array[]::text[],
  scopes text[] not null default array['read:context', 'read:summary', 'read:transactions', 'write:transactions', 'ai:ingest'],
  is_active boolean not null default true,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_oauth_clients_user on public.oauth_clients(user_id);
create index if not exists idx_oauth_clients_client_id on public.oauth_clients(client_id) where is_active = true;

create table if not exists public.oauth_codes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  oauth_client_id uuid not null references public.oauth_clients(id) on delete cascade,
  code_hash text not null unique,
  redirect_uri text not null,
  scopes text[] not null default array['read:context', 'read:summary', 'read:transactions', 'write:transactions', 'ai:ingest'],
  code_challenge text,
  code_challenge_method text,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_oauth_codes_hash on public.oauth_codes(code_hash) where used_at is null;

create table if not exists public.oauth_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  oauth_client_id uuid not null references public.oauth_clients(id) on delete cascade,
  access_token_hash text not null unique,
  refresh_token_hash text unique,
  scopes text[] not null default array['read:context', 'read:summary', 'read:transactions', 'write:transactions', 'ai:ingest'],
  expires_at timestamptz not null,
  refresh_expires_at timestamptz,
  is_revoked boolean not null default false,
  last_used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_oauth_tokens_access on public.oauth_tokens(access_token_hash) where is_revoked = false;
create index if not exists idx_oauth_tokens_refresh on public.oauth_tokens(refresh_token_hash) where is_revoked = false;
create index if not exists idx_oauth_tokens_client on public.oauth_tokens(oauth_client_id);

-- ==============================================================================
-- 19. ROW LEVEL SECURITY (RLS) ESTRICTA POR user_id EN TODAS LAS TABLAS
-- ==============================================================================
alter table public.profiles enable row level security;
alter table public.exchange_rates enable row level security;
alter table public.accounts enable row level security;
alter table public.investment_holdings enable row level security;
alter table public.categories enable row level security;
alter table public.subcategories enable row level security;
alter table public.tags enable row level security;
alter table public.templates enable row level security;
alter table public.transactions enable row level security;
alter table public.transaction_tags enable row level security;
alter table public.budgets enable row level security;
alter table public.planned_payments enable row level security;
alter table public.debts enable row level security;
alter table public.debt_payments enable row level security;
alter table public.goals enable row level security;
alter table public.goal_contributions enable row level security;
alter table public.shopping_lists enable row level security;
alter table public.shopping_list_items enable row level security;
alter table public.automation_rules enable row level security;
alter table public.api_keys enable row level security;
alter table public.ai_ingestion_logs enable row level security;
alter table public.oauth_clients enable row level security;
alter table public.oauth_codes enable row level security;
alter table public.oauth_tokens enable row level security;

-- Políticas de profiles (id = auth.uid())
create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
create policy "profiles_insert_own" on public.profiles for insert with check (auth.uid() = id);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id) with check (auth.uid() = id);

-- Helper macro conceptual aplicado explícitamente a cada tabla con user_id
do $$
declare
  tbl text;
  tables text[] := array[
    'exchange_rates',
    'accounts',
    'investment_holdings',
    'categories',
    'subcategories',
    'tags',
    'templates',
    'transactions',
    'transaction_tags',
    'budgets',
    'planned_payments',
    'debts',
    'debt_payments',
    'goals',
    'goal_contributions',
    'shopping_lists',
    'shopping_list_items',
    'automation_rules',
    'api_keys',
    'ai_ingestion_logs',
    'oauth_clients',
    'oauth_codes',
    'oauth_tokens'
  ];
begin
  foreach tbl in array tables loop
    execute format('drop policy if exists "%s_select_own" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_insert_own" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_update_own" on public.%I', tbl, tbl);
    execute format('drop policy if exists "%s_delete_own" on public.%I', tbl, tbl);

    execute format('create policy "%s_select_own" on public.%I for select using (auth.uid() = user_id)', tbl, tbl);
    execute format('create policy "%s_insert_own" on public.%I for insert with check (auth.uid() = user_id)', tbl, tbl);
    execute format('create policy "%s_update_own" on public.%I for update using (auth.uid() = user_id) with check (auth.uid() = user_id)', tbl, tbl);
    execute format('create policy "%s_delete_own" on public.%I for delete using (auth.uid() = user_id)', tbl, tbl);
  end loop;
end $$;

-- ==============================================================================
-- 20. ONBOARDING AUTOMÁTICO AL REGISTRAR UN USUARIO NUEVO
-- Crea perfil + árbol completo Wallet (11 categorías y todas sus subcategorías) + etiquetas útiles
-- ==============================================================================
-- ==============================================================================
-- FUNCIÓN IDEMPOTENTE: seed_default_categories_for_user(p_user_id)
-- Inserta las 11 categorías estilo Wallet by BudgetBakers y todas sus subcategorías
-- sin duplicar registros existentes (ON CONFLICT DO NOTHING).
-- ==============================================================================
create unique index if not exists idx_categories_user_name_unique
  on public.categories(user_id, name);

create unique index if not exists idx_subcategories_user_cat_name_unique
  on public.subcategories(user_id, category_id, name);

create or replace function public.seed_default_categories_for_user(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cat_id uuid;
begin
  -- 1. Comida y bebidas
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Comida y bebidas', 'need', 'expense', 'Utensils', '#F97316', 1)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Comida y bebidas'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Bar, cafetería', 'Utensils', '#F97316'),
    (p_user_id, v_cat_id, 'Comestibles', 'Utensils', '#F97316'),
    (p_user_id, v_cat_id, 'Restaurante, comida rápida', 'Utensils', '#F97316')
  on conflict (user_id, category_id, name) do nothing;

  -- 2. Compras
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Compras', 'want', 'expense', 'ShoppingBag', '#38BDF8', 2)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Compras'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Droguería, farmacia', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Electrónica, accesorios', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Hogar, jardín', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Joyería, accesorios', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Mascotas, animales', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Niños', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Papelería, herramientas', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Regalos, alegrías', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Ropa y calzado', 'ShoppingBag', '#38BDF8'),
    (p_user_id, v_cat_id, 'Tiempo libre', 'ShoppingBag', '#38BDF8')
  on conflict (user_id, category_id, name) do nothing;

  -- 3. Vivienda
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Vivienda', 'must', 'expense', 'Home', '#F59E0B', 3)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Vivienda'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Alquiler', 'Home', '#F59E0B'),
    (p_user_id, v_cat_id, 'Energía, servicios públicos', 'Home', '#F59E0B'),
    (p_user_id, v_cat_id, 'Hipoteca', 'Home', '#F59E0B'),
    (p_user_id, v_cat_id, 'Mantenimiento, reparaciones', 'Home', '#F59E0B'),
    (p_user_id, v_cat_id, 'Seguro de propiedad', 'Home', '#F59E0B'),
    (p_user_id, v_cat_id, 'Servicios', 'Home', '#F59E0B')
  on conflict (user_id, category_id, name) do nothing;

  -- 4. Transporte
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Transporte', 'need', 'expense', 'Bus', '#64748B', 4)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Transporte'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Larga distancia', 'Bus', '#64748B'),
    (p_user_id, v_cat_id, 'Taxi', 'Bus', '#64748B'),
    (p_user_id, v_cat_id, 'Transporte público', 'Bus', '#64748B'),
    (p_user_id, v_cat_id, 'Viajes de negocios', 'Bus', '#64748B')
  on conflict (user_id, category_id, name) do nothing;

  -- 5. Vehículo
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Vehículo', 'need', 'expense', 'Car', '#9333EA', 5)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Vehículo'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Alquileres', 'Car', '#9333EA'),
    (p_user_id, v_cat_id, 'Combustible', 'Car', '#9333EA'),
    (p_user_id, v_cat_id, 'Estacionamiento', 'Car', '#9333EA'),
    (p_user_id, v_cat_id, 'Leasing', 'Car', '#9333EA'),
    (p_user_id, v_cat_id, 'Mantenimiento de vehículos', 'Car', '#9333EA'),
    (p_user_id, v_cat_id, 'Seguro de vehículo', 'Car', '#9333EA')
  on conflict (user_id, category_id, name) do nothing;

  -- 6. Vida y entretenimiento
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Vida y entretenimiento', 'want', 'expense', 'User', '#22C55E', 6)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Vida y entretenimiento'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Alcohol, tabaco', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Bienestar, belleza', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Caridad, donaciones', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Cuidado de salud, doctor', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Cultura, eventos deportivos', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Deporte activo, fitness', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Educación, desarrollo personal', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Eventos de la vida', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Libros, audio, suscripciones', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Lotería, apuestas', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Pasatiempos', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'TV, Streaming', 'User', '#22C55E'),
    (p_user_id, v_cat_id, 'Vacaciones, viajes, hoteles', 'User', '#22C55E')
  on conflict (user_id, category_id, name) do nothing;

  -- 7. Comunicación, PC
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Comunicación, PC', 'need', 'expense', 'Monitor', '#2563EB', 7)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Comunicación, PC'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Internet', 'Monitor', '#2563EB'),
    (p_user_id, v_cat_id, 'Servicios postales', 'Monitor', '#2563EB'),
    (p_user_id, v_cat_id, 'Software, apps, juegos', 'Monitor', '#2563EB'),
    (p_user_id, v_cat_id, 'Teléfono, móvil', 'Monitor', '#2563EB')
  on conflict (user_id, category_id, name) do nothing;

  -- 8. Gastos financieros
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Gastos financieros', 'must', 'expense', 'Coins', '#0D9488', 8)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Gastos financieros'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Asesoramiento', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Cargos, comisiones', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Impuestos', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Multas', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Pensión alimenticia', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Préstamos, intereses', 'Coins', '#0D9488'),
    (p_user_id, v_cat_id, 'Seguros', 'Coins', '#0D9488')
  on conflict (user_id, category_id, name) do nothing;

  -- 9. Inversiones
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Inversiones', 'want', 'both', 'TrendingUp', '#EC4899', 9)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Inversiones'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Ahorros', 'TrendingUp', '#EC4899'),
    (p_user_id, v_cat_id, 'Bienes raíces', 'TrendingUp', '#EC4899'),
    (p_user_id, v_cat_id, 'Colecciones', 'TrendingUp', '#EC4899'),
    (p_user_id, v_cat_id, 'Inversiones financieras', 'TrendingUp', '#EC4899'),
    (p_user_id, v_cat_id, 'Vehículos, bienes muebles', 'TrendingUp', '#EC4899')
  on conflict (user_id, category_id, name) do nothing;

  -- 10. Ingreso
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Ingreso', 'need', 'income', 'CircleDollarSign', '#EAB308', 10)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Ingreso'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Salario, facturas', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Becas y asignaciones', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Cheques, cupones, vale de comida', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Cuotas y subvenciones', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Ingresos por alquiler', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Intereses, dividendos', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Lotería, apuestas', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Pensión alimenticia', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Reembolsos y devoluciones', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Regalos recibidos', 'CircleDollarSign', '#EAB308'),
    (p_user_id, v_cat_id, 'Ventas', 'CircleDollarSign', '#EAB308')
  on conflict (user_id, category_id, name) do nothing;

  -- 11. Otros
  insert into public.categories (user_id, name, nature, flow_type, icon, color, sort_order)
  values (p_user_id, 'Otros', 'want', 'both', 'MoreHorizontal', '#71717A', 11)
  on conflict (user_id, name) do update
    set nature = excluded.nature,
        flow_type = excluded.flow_type,
        icon = excluded.icon,
        color = excluded.color,
        sort_order = excluded.sort_order;

  select id into v_cat_id
  from public.categories
  where user_id = p_user_id and name = 'Otros'
  limit 1;

  insert into public.subcategories (user_id, category_id, name, icon, color)
  values
    (p_user_id, v_cat_id, 'Faltante', 'MoreHorizontal', '#71717A'),
    (p_user_id, v_cat_id, 'Préstamos a terceros / Familia', 'MoreHorizontal', '#71717A')
  on conflict (user_id, category_id, name) do nothing;

end;
$$;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;

  -- Cargar árbol completo de 11 categorías Wallet + subcategorías
  perform public.seed_default_categories_for_user(new.id);

  -- Etiquetas iniciales útiles (Argentina, facultad, familia, reembolsos)
  insert into public.tags (user_id, name, color) values
    (new.id, 'reembolso', '#06b6d4'),
    (new.id, 'familia', '#ec4899'),
    (new.id, 'cuotas', '#f59e0b'),
    (new.id, 'debin', '#6366f1'),
    (new.id, 'regalo', '#a855f7'),
    (new.id, 'facultad', '#3b82f6'),
    (new.id, 'maquetas', '#14b8a6')
  on conflict do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
