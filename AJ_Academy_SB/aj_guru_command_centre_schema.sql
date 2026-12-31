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

-- One execution record per proposed action. Concurrent approvals cannot insert a second row.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'aj_guru_command_executions_action_id_key'
      and conrelid = 'public.aj_guru_command_executions'::regclass
  ) then
    alter table public.aj_guru_command_executions
      add constraint aj_guru_command_executions_action_id_key unique (action_id);
  end if;
end
$$;

alter table public.aj_guru_command_sessions enable row level security;
alter table public.aj_guru_command_messages enable row level security;
alter table public.aj_guru_command_actions enable row level security;
alter table public.aj_guru_command_executions enable row level security;

drop policy if exists aj_guru_command_sessions_admin_all on public.aj_guru_command_sessions;
drop policy if exists aj_guru_command_messages_admin_all on public.aj_guru_command_messages;
drop policy if exists aj_guru_command_actions_admin_all on public.aj_guru_command_actions;
drop policy if exists aj_guru_command_actions_admin_select on public.aj_guru_command_actions;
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

-- Action and execution writes go through the guarded server-side service role only.
create policy aj_guru_command_actions_admin_select
on public.aj_guru_command_actions
for select to authenticated
using (public.aj_guru_is_active_admin() and brand = 'aj');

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
grant select on table public.aj_guru_command_actions to authenticated;
grant select on table public.aj_guru_command_executions to authenticated;

grant all on table public.aj_guru_command_sessions to service_role;
grant all on table public.aj_guru_command_messages to service_role;
grant all on table public.aj_guru_command_actions to service_role;
grant all on table public.aj_guru_command_executions to service_role;

create or replace function public.aj_guru_command_decide_action(
  p_action_id uuid,
  p_decision text,
  p_actor_id uuid,
  p_result jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_action public.aj_guru_command_actions%rowtype;
  v_execution public.aj_guru_command_executions%rowtype;
  v_target text;
  v_message text;
  v_idempotent boolean := false;
begin
  if p_decision is null or p_decision not in ('approve', 'reject', 'cancel') then
    return jsonb_build_object('ok', false, 'status', 400, 'error', 'Choose approve, reject, or cancel.');
  end if;

  select *
    into v_action
  from public.aj_guru_command_actions
  where id = p_action_id
    and brand = 'aj'
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'status', 404, 'error', 'Proposed action not found.');
  end if;

  if p_decision = 'approve' and v_action.status in ('approved', 'executed') then
    v_idempotent := true;
  elsif p_decision = 'reject' and v_action.status = 'rejected' then
    v_idempotent := true;
  elsif p_decision = 'cancel' and v_action.status = 'cancelled' then
    v_idempotent := true;
  elsif v_action.status <> 'proposed' then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'This action is no longer waiting for a decision.');
  elsif p_decision = 'approve' and v_action.requires_approval is not true then
    return jsonb_build_object('ok', false, 'status', 409, 'error', 'This action does not require approval.');
  end if;

  if not v_idempotent then
    v_target := case p_decision
      when 'approve' then 'executed'
      when 'reject' then 'rejected'
      else 'cancelled'
    end;

    update public.aj_guru_command_actions
    set status = v_target,
        decided_by = p_actor_id,
        decided_at = now()
    where id = p_action_id
      and brand = 'aj'
      and status = 'proposed'
    returning * into v_action;

    if not found then
      return jsonb_build_object('ok', false, 'status', 409, 'error', 'This action is no longer waiting for a decision.');
    end if;

    v_message := case p_decision
      when 'approve' then
        'Mock result: action approved and recorded as a dry-run. No CRM write, WhatsApp, email, social post, or n8n workflow was executed.'
      when 'reject' then
        'Action rejected. Nothing was executed.'
      else
        'Action cancelled. Nothing was executed.'
    end;

    insert into public.aj_guru_command_messages (
      brand, session_id, role, content, capability, mocked, provider
    ) values (
      'aj', v_action.session_id, 'system', v_message, v_action.capability, true, 'mock'
    );
  end if;

  if p_decision = 'approve' then
    insert into public.aj_guru_command_executions (
      brand,
      session_id,
      action_id,
      status,
      mocked,
      live_writes,
      outbound_communication,
      workflow_triggered,
      result,
      created_by
    ) values (
      'aj',
      v_action.session_id,
      v_action.id,
      'completed',
      true,
      false,
      false,
      false,
      coalesce(p_result, '{}'::jsonb),
      p_actor_id
    )
    on conflict (action_id) do nothing;

    select *
      into v_execution
    from public.aj_guru_command_executions
    where action_id = v_action.id
    limit 1;

    if v_action.status <> 'executed' then
      update public.aj_guru_command_actions
      set status = 'executed'
      where id = v_action.id
        and brand = 'aj'
      returning * into v_action;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'idempotent', v_idempotent,
    'session_id', v_action.session_id,
    'action', to_jsonb(v_action),
    'execution', case when v_execution.id is null then null else to_jsonb(v_execution) end
  );
end;
$$;

revoke all on function public.aj_guru_command_decide_action(uuid, text, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.aj_guru_command_decide_action(uuid, text, uuid, jsonb) to service_role;

comment on table public.aj_guru_command_sessions is
  'AJ-only GURU Command Centre sessions. No BB data.';
comment on table public.aj_guru_command_executions is
  'Command execution records. This phase stores dry-run results only. No outbound send or live CRM write.';
comment on function public.aj_guru_command_decide_action(uuid, text, uuid, jsonb) is
  'Atomically approve, reject, or cancel a Command Centre action. Idempotent for the same decision. Executable only by service_role.';

-- Recovery (only after sign-off):
--   drop function if exists public.aj_guru_command_decide_action(uuid, text, uuid, jsonb);
--   drop table if exists public.aj_guru_command_executions;
--   drop table if exists public.aj_guru_command_actions;
--   drop table if exists public.aj_guru_command_messages;
--   drop table if exists public.aj_guru_command_sessions;
