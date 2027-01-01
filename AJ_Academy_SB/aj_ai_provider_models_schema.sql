-- =============================================================================
-- AJ Academy OS — Additive AI provider keys, discovered-model support, usage (AJ-ONLY)
-- File: aj_ai_provider_models_schema.sql
-- Safe to re-run. Does NOT modify CRM rows, existing secrets, or existing provider public_config.
-- Depends on: aj_integration_configuration_schema.sql
-- Confirm a recoverable backup before applying to the live AJ project.
-- =============================================================================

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
  ('groq', '{}'::jsonb, 'not_configured'),
  ('openrouter', '{}'::jsonb, 'not_configured'),
  ('anthropic', '{}'::jsonb, 'not_configured'),
  ('deepseek', '{}'::jsonb, 'not_configured'),
  ('mistral', '{}'::jsonb, 'not_configured'),
  ('nvidia', '{}'::jsonb, 'not_configured'),
  ('custom', '{}'::jsonb, 'not_configured')
on conflict (config_key) do nothing;

create table if not exists public.aj_ai_usage_events (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj' check (brand = 'aj'),
  user_id uuid,
  provider text not null,
  model_id text not null,
  task text not null,
  prompt_tokens integer,
  completion_tokens integer,
  estimated_cost_usd numeric,
  created_at timestamptz not null default now()
);

create index if not exists aj_ai_usage_events_user_created_idx
  on public.aj_ai_usage_events (user_id, created_at desc);

alter table public.aj_ai_usage_events enable row level security;

drop policy if exists aj_ai_usage_events_admin_select on public.aj_ai_usage_events;
create policy aj_ai_usage_events_admin_select
on public.aj_ai_usage_events
for select to authenticated
using (public.aj_integrations_is_active_admin() and brand = 'aj');

revoke all on table public.aj_ai_usage_events from anon, authenticated;
grant select on table public.aj_ai_usage_events to authenticated;
grant all on table public.aj_ai_usage_events to service_role;

comment on table public.aj_ai_usage_events is
  'AJ-only GURU AI usage counters. No prompts, transcripts, or API keys.';
