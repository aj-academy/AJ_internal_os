-- =============================================================================
-- AJ Academy OS — GURU Command Centre release fixes (ADDITIVE ONLY, AJ-ONLY)
-- File: aj_guru_command_release_fixes_schema.sql
-- Safe to re-run. Does NOT modify CRM, Knowledge Base, Integrations, or gateway tables.
-- Does NOT create BB tables or query BB data.
-- Depends on: aj_guru_command_centre_schema.sql
-- Confirm a recoverable backup before applying to the live AJ project.
--
-- Adds persistent, atomic n8n workflow idempotency for Command Centre executions.
-- No provider secrets. Live CRM writes and outbound automation stay off.
-- =============================================================================

create table if not exists public.aj_guru_workflow_idempotency (
  idempotency_key text primary key,
  brand text not null default 'aj'
    check (brand = 'aj'),
  action_id uuid,
  workflow_key text not null,
  claim_status text not null default 'pending'
    check (claim_status in ('pending', 'completed', 'failed', 'blocked')),
  workflow_triggered boolean not null default false,
  result jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.aj_guru_workflow_idempotency enable row level security;

revoke all on table public.aj_guru_workflow_idempotency from anon, authenticated;
grant all on table public.aj_guru_workflow_idempotency to service_role;

create or replace function public.aj_guru_claim_workflow_idempotency(
  p_key text,
  p_workflow_key text,
  p_action_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.aj_guru_workflow_idempotency%rowtype;
begin
  if p_key is null or length(btrim(p_key)) = 0 then
    return jsonb_build_object('ok', false, 'error', 'idempotency key is required');
  end if;

  insert into public.aj_guru_workflow_idempotency (
    idempotency_key, brand, action_id, workflow_key, claim_status
  ) values (
    p_key, 'aj', p_action_id, coalesce(p_workflow_key, ''), 'pending'
  )
  on conflict (idempotency_key) do nothing
  returning * into rec;

  if rec.idempotency_key is not null then
    return jsonb_build_object(
      'ok', true,
      'claimed', true,
      'duplicate', false,
      'status', rec.claim_status,
      'result', rec.result
    );
  end if;

  select * into rec
  from public.aj_guru_workflow_idempotency
  where idempotency_key = p_key
  for update;

  return jsonb_build_object(
    'ok', true,
    'claimed', false,
    'duplicate', true,
    'status', rec.claim_status,
    'workflow_triggered', rec.workflow_triggered,
    'result', rec.result
  );
end;
$$;

create or replace function public.aj_guru_complete_workflow_idempotency(
  p_key text,
  p_status text,
  p_workflow_triggered boolean,
  p_result jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.aj_guru_workflow_idempotency%rowtype;
begin
  if p_status not in ('completed', 'failed', 'blocked') then
    return jsonb_build_object('ok', false, 'error', 'invalid workflow status');
  end if;

  update public.aj_guru_workflow_idempotency
  set claim_status = p_status,
      workflow_triggered = coalesce(p_workflow_triggered, false),
      result = coalesce(p_result, '{}'::jsonb),
      updated_at = now()
  where idempotency_key = p_key
    and claim_status = 'pending'
  returning * into rec;

  if rec.idempotency_key is null then
    select * into rec
    from public.aj_guru_workflow_idempotency
    where idempotency_key = p_key;
  end if;

  if rec.idempotency_key is null then
    return jsonb_build_object('ok', false, 'error', 'workflow claim not found');
  end if;

  return jsonb_build_object(
    'ok', true,
    'status', rec.claim_status,
    'workflow_triggered', rec.workflow_triggered,
    'result', rec.result
  );
end;
$$;

revoke all on function public.aj_guru_claim_workflow_idempotency(text, text, uuid) from public, anon, authenticated;
revoke all on function public.aj_guru_complete_workflow_idempotency(text, text, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.aj_guru_claim_workflow_idempotency(text, text, uuid) to service_role;
grant execute on function public.aj_guru_complete_workflow_idempotency(text, text, boolean, jsonb) to service_role;

comment on table public.aj_guru_workflow_idempotency is
  'Persistent n8n workflow idempotency claims. service_role only. Does not store secrets or CRM rows.';

-- Recovery (only after sign-off):
--   drop function if exists public.aj_guru_complete_workflow_idempotency(text, text, boolean, jsonb);
--   drop function if exists public.aj_guru_claim_workflow_idempotency(text, text, uuid);
--   drop table if exists public.aj_guru_workflow_idempotency;
