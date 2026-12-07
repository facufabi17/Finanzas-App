-- ==============================================================================
-- Migración: Soporte para cuentas 'receivable' ("Por cobrar / Terceros")
-- Ejecutar en Supabase -> SQL Editor -> New query -> Run (no borra datos)
-- ==============================================================================

alter table public.accounts
  drop constraint if exists accounts_account_type_check;

alter table public.accounts
  add constraint accounts_account_type_check
  check (
    account_type in (
      'bank',
      'wallet',
      'cash',
      'credit_card',
      'investment',
      'receivable',
      'other'
    )
  );
