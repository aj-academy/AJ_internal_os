-- =============================================================================
-- AJ Academy OS — Integration settings + run log (ADDITIVE ONLY, AJ-ONLY)
-- File: aj_integrations_schema.sql
-- Safe to re-run. Does NOT modify existing CRM / Knowledge Base tables.
-- Re-running inserts only missing providers. Existing enabled/paused flags,
-- connection_status, health-check fields, and aj_integration_runs history are preserved.
-- Does NOT store provider API keys or secrets.
-- Depends on: schema.sql (profiles). Independent of aj_guru_knowledge_schema.sql.
-- Confirm a recoverable backup before applying to the live AJ project.
--
-- First-run defaults: every provider enabled=false, paused=false, test_mode=true,
-- connection_status='not_connected'.
-- =============================================================================

create extension if not exists pgcrypto;

create or replace function public.aj_integrations_is_active_admin()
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
      and lower(btrim(coalesce(p.role, ''))) in ('admin', 'super_admin')
      and (
        p.status is null
        or btrim(p.status) = ''
        or lower(btrim(p.status)) = 'active'
      )
  );
$$;

grant execute on function public.aj_integrations_is_active_admin() to authenticated;

create table if not exists public.aj_integrations (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  provider text not null unique
    check (provider in (
      'n8n',
      'meta_lead_ads',
      'whatsapp',
      'email',
      'website',
      'ai'
    )),
  display_name text not null,
  enabled boolean not null default false,
  paused boolean not null default false,
  test_mode boolean not null default true,
  connection_status text not null default 'not_connected'
    check (connection_status in ('not_connected', 'pending', 'connected', 'error')),
  last_health_check_at timestamptz,
  last_health_status text,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint aj_integrations_test_mode_locked check (test_mode = true),
  constraint aj_integrations_not_connected_until_health check (
    connection_status = 'not_connected'
    or last_health_check_at is not null
  )
);

create index if not exists aj_integrations_provider_idx
  on public.aj_integrations (provider);

create table if not exists public.aj_integration_runs (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  provider text not null
    references public.aj_integrations (provider) on delete cascade,
  direction text not null
    check (direction in ('in', 'out', 'admin')),
  event_name text not null,
  idempotency_key text,
  correlation_id text,
  status text not null
    check (status in ('received', 'processed', 'duplicate', 'failed', 'paused', 'skipped')),
  safe_error text,
  request_meta jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  processed_at timestamptz,
  unique (provider, idempotency_key)
);

create index if not exists aj_integration_runs_created_idx
  on public.aj_integration_runs (created_at desc);

create index if not exists aj_integration_runs_provider_idx
  on public.aj_integration_runs (provider, created_at desc);

create or replace function public.aj_integrations_before_write()
returns trigger
language plpgsql
as $$
begin
  new.brand := 'aj';
  new.updated_at := now();
  -- This phase still locks test mode on. Do not clear connection history here:
  -- later connection/health-check writes, and migration re-runs, must keep
  -- connection_status, last_health_check_at, and last_health_status.
  new.test_mode := true;
  if tg_op = 'INSERT' then
    new.enabled := coalesce(new.enabled, false);
    new.paused := coalesce(new.paused, false);
    new.connection_status := coalesce(new.connection_status, 'not_connected');
  end if;
  if new.enabled is not true then
    new.paused := false;
  end if;
  return new;
end;
$$;

drop trigger if exists aj_integrations_before_write_trg on public.aj_integrations;
create trigger aj_integrations_before_write_trg
before insert or update on public.aj_integrations
for each row
execute function public.aj_integrations_before_write();

alter table public.aj_integrations enable row level security;
alter table public.aj_integration_runs enable row level security;

drop policy if exists aj_integrations_admin_select on public.aj_integrations;
drop policy if exists aj_integrations_admin_insert on public.aj_integrations;
drop policy if exists aj_integrations_admin_update on public.aj_integrations;
drop policy if exists aj_integration_runs_admin_select on public.aj_integration_runs;
drop policy if exists aj_integration_runs_admin_insert on public.aj_integration_runs;

create policy aj_integrations_admin_select
on public.aj_integrations
for select to authenticated
using (public.aj_integrations_is_active_admin() and brand = 'aj');

create policy aj_integrations_admin_insert
on public.aj_integrations
for insert to authenticated
with check (public.aj_integrations_is_active_admin() and brand = 'aj');

create policy aj_integrations_admin_update
on public.aj_integrations
for update to authenticated
using (public.aj_integrations_is_active_admin() and brand = 'aj')
with check (public.aj_integrations_is_active_admin() and brand = 'aj');

create policy aj_integration_runs_admin_select
on public.aj_integration_runs
for select to authenticated
using (public.aj_integrations_is_active_admin() and brand = 'aj');

create policy aj_integration_runs_admin_insert
on public.aj_integration_runs
for insert to authenticated
with check (public.aj_integrations_is_active_admin() and brand = 'aj');

revoke all on table public.aj_integrations from anon, authenticated;
revoke all on table public.aj_integration_runs from anon, authenticated;
grant select, insert, update on table public.aj_integrations to authenticated;
grant select, insert on table public.aj_integration_runs to authenticated;

insert into public.aj_integrations (provider, display_name, enabled, paused, test_mode, connection_status)
values
  ('n8n', 'n8n', false, false, true, 'not_connected'),
  ('meta_lead_ads', 'Meta Lead Ads', false, false, true, 'not_connected'),
  ('whatsapp', 'WhatsApp', false, false, true, 'not_connected'),
  ('email', 'Email', false, false, true, 'not_connected'),
  ('website', 'Website leads', false, false, true, 'not_connected'),
  ('ai', 'AI providers', false, false, true, 'not_connected')
on conflict (provider) do nothing;

comment on table public.aj_integrations is
  'AJ-only integration provider flags. No secrets. All providers start disabled, paused=false, test_mode=true, not_connected.';

comment on table public.aj_integration_runs is
  'AJ integration run history. safe_error and request_meta must never contain secrets or raw provider tokens.';

-- Recovery (only after sign-off to undo; drops GURU integration data):
--   drop table if exists public.aj_integration_runs;
--   drop table if exists public.aj_integrations;
--   drop function if exists public.aj_integrations_before_write();
--   drop function if exists public.aj_integrations_is_active_admin();
