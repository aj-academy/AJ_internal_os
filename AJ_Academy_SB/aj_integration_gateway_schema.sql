-- =============================================================================
-- AJ Academy OS — CRM Integration Gateway persistence (ADDITIVE ONLY, AJ-ONLY)
-- File: aj_integration_gateway_schema.sql
-- Safe to re-run. Does NOT modify existing CRM / Knowledge Base / provider tables.
-- Stores hashed machine credentials only. No raw tokens or HMAC keys.
-- Depends on: schema.sql, aj_integrations_schema.sql
-- Confirm a recoverable backup before applying to the live AJ project.
--
-- First-run defaults: no credentials are inserted. Gateway remains disabled
-- until AJ_INTEGRATION_GATEWAY_ENABLED=true. Live CRM writes stay off.
-- =============================================================================

create extension if not exists pgcrypto;

create table if not exists public.aj_integration_credentials (
  id text primary key,
  brand text not null default 'aj'
    check (brand = 'aj'),
  display_name text not null,
  token_sha256 text not null unique,
  scopes text[] not null default '{}',
  enabled boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.aj_integration_idempotency (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  action text not null,
  idempotency_key text not null,
  response_status integer not null,
  response_body jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (brand, action, idempotency_key)
);

create table if not exists public.aj_integration_nonces (
  nonce text primary key,
  brand text not null default 'aj'
    check (brand = 'aj'),
  credential_id text,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists aj_integration_nonces_expires_idx
  on public.aj_integration_nonces (expires_at);

create table if not exists public.aj_integration_rate_limits (
  bucket_key text primary key,
  brand text not null default 'aj'
    check (brand = 'aj'),
  window_started_at timestamptz not null,
  hit_count integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.aj_integration_gateway_logs (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  correlation_id text,
  action text not null,
  status text not null
    check (status in ('processed', 'duplicate', 'failed', 'skipped', 'disabled')),
  safe_error text,
  credential_id text,
  created_at timestamptz not null default now()
);

create index if not exists aj_integration_gateway_logs_created_idx
  on public.aj_integration_gateway_logs (created_at desc);

alter table public.aj_integration_credentials enable row level security;
alter table public.aj_integration_idempotency enable row level security;
alter table public.aj_integration_nonces enable row level security;
alter table public.aj_integration_rate_limits enable row level security;
alter table public.aj_integration_gateway_logs enable row level security;

drop policy if exists aj_integration_credentials_admin_select on public.aj_integration_credentials;
drop policy if exists aj_integration_gateway_logs_admin_select on public.aj_integration_gateway_logs;

create policy aj_integration_credentials_admin_select
on public.aj_integration_credentials
for select to authenticated
using (public.aj_integrations_is_active_admin() and brand = 'aj');

create policy aj_integration_gateway_logs_admin_select
on public.aj_integration_gateway_logs
for select to authenticated
using (public.aj_integrations_is_active_admin() and brand = 'aj');

revoke all on table public.aj_integration_credentials from anon, authenticated;
revoke all on table public.aj_integration_idempotency from anon, authenticated;
revoke all on table public.aj_integration_nonces from anon, authenticated;
revoke all on table public.aj_integration_rate_limits from anon, authenticated;
revoke all on table public.aj_integration_gateway_logs from anon, authenticated;

grant select on table public.aj_integration_credentials to authenticated;
grant select on table public.aj_integration_gateway_logs to authenticated;

comment on table public.aj_integration_credentials is
  'AJ-only hashed machine credentials. Credentials start disabled. No raw tokens.';
comment on table public.aj_integration_gateway_logs is
  'AJ gateway execution logs. safe_error must never contain secrets or raw tokens.';

-- Recovery (only after sign-off):
--   drop table if exists public.aj_integration_gateway_logs;
--   drop table if exists public.aj_integration_rate_limits;
--   drop table if exists public.aj_integration_nonces;
--   drop table if exists public.aj_integration_idempotency;
--   drop table if exists public.aj_integration_credentials;
