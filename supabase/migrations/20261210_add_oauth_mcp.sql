-- Migración: Tablas OAuth 2.0 para Conector MCP Remoto (Gemini Web / clientes MCP Streamable HTTP)
-- Ejecutar en el SQL Editor de Supabase si la base ya existe.

-- 1. Clientes OAuth (client_id + client_secret hasheado con SHA-256)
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

-- 2. Códigos de autorización OAuth 2.0 (un solo uso, expiración corta, soporte PKCE S256)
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

-- 3. Tokens OAuth 2.0 (access_token y refresh_token hasheados con SHA-256)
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

-- 4. Row Level Security (RLS) estricta por user_id
alter table public.oauth_clients enable row level security;
alter table public.oauth_codes enable row level security;
alter table public.oauth_tokens enable row level security;

do $$
declare
  tbl text;
  tables text[] := array['oauth_clients', 'oauth_codes', 'oauth_tokens'];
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
