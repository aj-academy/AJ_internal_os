-- =============================================================================
-- AJ Academy OS — GURU AI Command Centre (ADDITIVE ONLY, AJ-ONLY)
-- File: aj_guru_command_centre_schema.sql
-- Safe to re-run. Does NOT modify CRM, Knowledge Base, Integrations, or gateway tables.
-- Does NOT create BB tables or query BB data.
-- Depends on: schema.sql, aj_guru_knowledge_schema.sql
-- Confirm a recoverable backup before applying to the live AJ project.
--
-- Stores command sessions, messages, proposed actions, approvals, and execution
-- records. No provider API keys. Live CRM writes and outbound messages stay off.
-- =============================================================================

create extension if not exists pgcrypto;

create table if not exists public.aj_guru_command_sessions (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  title text not null default 'New command',
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.aj_guru_command_messages (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  session_id uuid not null references public.aj_guru_command_sessions (id) on delete cascade,
  role text not null
    check (role in ('user', 'assistant', 'system')),
  content text not null,
  capability text,
  mocked boolean not null default true,
  provider text,
  created_at timestamptz not null default now()
);

create table if not exists public.aj_guru_command_actions (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  session_id uuid not null references public.aj_guru_command_sessions (id) on delete cascade,
  message_id uuid references public.aj_guru_command_messages (id) on delete set null,
  capability text not null,
  title text not null,
  preview jsonb not null default '{}'::jsonb,
  risk text not null
    check (risk in ('read', 'draft', 'crm_write', 'external_communication', 'workflow')),
  requires_approval boolean not null default true,
  status text not null default 'proposed'
    check (status in ('proposed', 'approved', 'rejected', 'cancelled', 'executed', 'blocked')),
  decided_by uuid references public.profiles (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.aj_guru_command_executions (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  session_id uuid not null references public.aj_guru_command_sessions (id) on delete cascade,
  action_id uuid references public.aj_guru_command_actions (id) on delete set null,
  status text not null
    check (status in ('completed', 'blocked', 'failed')),
  mocked boolean not null default true,
  live_writes boolean not null default false,
  outbound_communication boolean not null default false,
  workflow_triggered boolean not null default false,
  result jsonb not null default '{}'::jsonb,
  safe_error text,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists aj_guru_command_sessions_updated_idx
  on public.aj_guru_command_sessions (updated_at desc);
create index if not exists aj_guru_command_messages_session_idx
  on public.aj_guru_command_messages (session_id, created_at);
create index if not exists aj_guru_command_actions_session_idx
  on public.aj_guru_command_actions (session_id, created_at desc);
create index if not exists aj_guru_command_executions_session_idx
  on public.aj_guru_command_executions (session_id, created_at desc);

alter table public.aj_guru_command_sessions enable row level security;
alter table public.aj_guru_command_messages enable row level security;
alter table public.aj_guru_command_actions enable row level security;
alter table public.aj_guru_command_executions enable row level security;

drop policy if exists aj_guru_command_sessions_admin_all on public.aj_guru_command_sessions;
drop policy if exists aj_guru_command_messages_admin_all on public.aj_guru_command_messages;
drop policy if exists aj_guru_command_actions_admin_all on public.aj_guru_command_actions;
drop policy if exists aj_guru_command_executions_admin_select on public.aj_guru_command_executions;

create policy aj_guru_command_sessions_admin_all
on public.aj_guru_command_sessions
for all to authenticated
using (public.aj_guru_is_active_admin() and brand = 'aj')
with check (public.aj_guru_is_active_admin() and brand = 'aj');

create policy aj_guru_command_messages_admin_all
on public.aj_guru_command_messages
for all to authenticated
using (public.aj_guru_is_active_admin() and brand = 'aj')
with check (public.aj_guru_is_active_admin() and brand = 'aj');

create policy aj_guru_command_actions_admin_all
on public.aj_guru_command_actions
for all to authenticated
using (public.aj_guru_is_active_admin() and brand = 'aj')
with check (public.aj_guru_is_active_admin() and brand = 'aj');

create policy aj_guru_command_executions_admin_select
on public.aj_guru_command_executions
for select to authenticated
using (public.aj_guru_is_active_admin() and brand = 'aj');

revoke all on table public.aj_guru_command_sessions from anon, authenticated;
revoke all on table public.aj_guru_command_messages from anon, authenticated;
revoke all on table public.aj_guru_command_actions from anon, authenticated;
revoke all on table public.aj_guru_command_executions from anon, authenticated;

grant select, insert, update on table public.aj_guru_command_sessions to authenticated;
grant select, insert on table public.aj_guru_command_messages to authenticated;
grant select, insert, update on table public.aj_guru_command_actions to authenticated;
grant select on table public.aj_guru_command_executions to authenticated;

grant all on table public.aj_guru_command_sessions to service_role;
grant all on table public.aj_guru_command_messages to service_role;
grant all on table public.aj_guru_command_actions to service_role;
grant all on table public.aj_guru_command_executions to service_role;

comment on table public.aj_guru_command_sessions is
  'AJ-only GURU Command Centre sessions. No BB data.';
comment on table public.aj_guru_command_executions is
  'Command execution records. This phase stores dry-run results only. No outbound send or live CRM write.';

-- Recovery (only after sign-off):
--   drop table if exists public.aj_guru_command_executions;
--   drop table if exists public.aj_guru_command_actions;
--   drop table if exists public.aj_guru_command_messages;
--   drop table if exists public.aj_guru_command_sessions;
