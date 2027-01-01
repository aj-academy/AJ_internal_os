-- =============================================================================
-- AJ Academy OS — Integration configuration + encrypted secrets (ADDITIVE, AJ-ONLY)
-- File: aj_integration_configuration_schema.sql
-- Safe to re-run. Does NOT modify CRM rows, Knowledge Base, Command Centre, or gateway tables.
-- Depends on: schema.sql, aj_integrations_schema.sql
-- Confirm a recoverable backup before applying to the live AJ project.
--
-- Public provider settings live in aj_integration_provider_configs.
-- Secrets are stored only as ciphertext in aj_integration_provider_secrets.
-- The encryption key stays outside the database (AJ_INTEGRATION_SECRETS_KEY).
-- Authenticated users cannot read or write the secrets table.
-- =============================================================================

create extension if not exists pgcrypto;

create or replace function public.aj_integrations_is_active_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
set row_security = off
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and lower(btrim(coalesce(p.role, ''))) = 'super_admin'
      and (
        p.status is null
        or btrim(p.status) = ''
        or lower(btrim(p.status)) = 'active'
      )
  );
$$;

revoke all on function public.aj_integrations_is_active_super_admin() from public, anon;
grant execute on function public.aj_integrations_is_active_super_admin() to authenticated;

alter table public.aj_integrations
  drop constraint if exists aj_integrations_connection_status_check;
alter table public.aj_integrations
  drop constraint if exists aj_integrations_not_connected_until_health;
alter table public.aj_integrations
  drop constraint if exists aj_integrations_health_required_when_tested;

alter table public.aj_integrations
  add constraint aj_integrations_connection_status_check
  check (connection_status in (
    'not_connected',
    'not_configured',
    'configured',
    'pending',
    'connected',
    'connection_failed',
    'error'
  ));

alter table public.aj_integrations
  add constraint aj_integrations_health_required_when_tested
  check (
    connection_status in ('not_connected', 'not_configured', 'configured', 'pending')
    or last_health_check_at is not null
  );

create table if not exists public.aj_integration_provider_configs (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  config_key text not null unique
    check (config_key in (
      'openai',
      'grok',
      'gemini',
      'groq',
      'openrouter',
      'anthropic',
      'deepseek',
      'mistral',
      'nvidia',
      'custom',
      'ai',
      'n8n',
      'whatsapp',
      'email',
      'meta_lead_ads',
      'website'
    )),
  public_config jsonb not null default '{}'::jsonb,
  connection_status text not null default 'not_configured'
    check (connection_status in (
      'not_configured',
      'configured',
      'connected',
      'connection_failed'
    )),
  last_test_at timestamptz,
  last_test_status text,
  last_test_error text,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.aj_integration_provider_secrets (
  config_key text primary key
    references public.aj_integration_provider_configs (config_key) on delete cascade,
  brand text not null default 'aj'
    check (brand = 'aj'),
  ciphertext text not null,
  iv text not null,
  auth_tag text not null,
  masks jsonb not null default '{}'::jsonb,
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);

create index if not exists aj_integration_provider_configs_status_idx
  on public.aj_integration_provider_configs (connection_status);

alter table public.aj_integration_provider_configs enable row level security;
alter table public.aj_integration_provider_secrets enable row level security;

drop policy if exists aj_integration_provider_configs_admin_select on public.aj_integration_provider_configs;
create policy aj_integration_provider_configs_admin_select
on public.aj_integration_provider_configs
for select to authenticated
using (public.aj_integrations_is_active_admin() and brand = 'aj');

revoke all on table public.aj_integration_provider_configs from anon, authenticated;
revoke all on table public.aj_integration_provider_secrets from anon, authenticated;
grant select on table public.aj_integration_provider_configs to authenticated;

grant all on table public.aj_integration_provider_configs to service_role;
grant all on table public.aj_integration_provider_secrets to service_role;

alter table public.aj_integration_provider_configs
  drop constraint if exists aj_integration_provider_configs_config_key_check;
alter table public.aj_integration_provider_configs
  add constraint aj_integration_provider_configs_config_key_check
  check (config_key in (
    'openai',
    'grok',
    'gemini',
    'groq',
    'openrouter',
    'anthropic',
    'deepseek',
    'mistral',
    'nvidia',
    'custom',
    'ai',
    'n8n',
    'whatsapp',
    'email',
    'meta_lead_ads',
    'website'
  ));

insert into public.aj_integration_provider_configs (config_key, public_config, connection_status)
values
  ('openai', '{}'::jsonb, 'not_configured'),
  ('grok', '{}'::jsonb, 'not_configured'),
  ('gemini', '{}'::jsonb, 'not_configured'),
  ('groq', '{}'::jsonb, 'not_configured'),
  ('openrouter', '{}'::jsonb, 'not_configured'),
  ('anthropic', '{}'::jsonb, 'not_configured'),
  ('deepseek', '{}'::jsonb, 'not_configured'),
  ('mistral', '{}'::jsonb, 'not_configured'),
  ('nvidia', '{}'::jsonb, 'not_configured'),
  ('custom', '{}'::jsonb, 'not_configured'),
  ('ai', '{"default_provider":"mock"}'::jsonb, 'not_configured'),
  ('n8n', '{}'::jsonb, 'not_configured'),
  ('whatsapp', '{}'::jsonb, 'not_configured'),
  ('email', '{}'::jsonb, 'not_configured'),
  ('meta_lead_ads', '{}'::jsonb, 'not_configured'),
  ('website', '{}'::jsonb, 'not_configured')
on conflict (config_key) do nothing;

comment on table public.aj_integration_provider_configs is
  'AJ-only non-secret integration settings. No API keys or tokens.';
comment on table public.aj_integration_provider_secrets is
  'AES-GCM ciphertext for provider secrets. Readable only by service_role. Encryption key is not stored here.';

-- Recovery (only after sign-off):
--   drop table if exists public.aj_integration_provider_secrets;
--   drop table if exists public.aj_integration_provider_configs;
--   drop function if exists public.aj_integrations_is_active_super_admin();
