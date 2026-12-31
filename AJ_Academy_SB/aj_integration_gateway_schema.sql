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
  data_mode text not null default 'mock'
    check (data_mode in ('mock', 'live')),
  action text not null,
  idempotency_key text not null,
  claim_status text not null default 'completed'
    check (claim_status in ('pending', 'completed')),
  response_status integer,
  response_body jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (brand, data_mode, action, idempotency_key)
);

alter table public.aj_integration_idempotency
  add column if not exists data_mode text not null default 'mock';
alter table public.aj_integration_idempotency
  add column if not exists claim_status text not null default 'completed';
alter table public.aj_integration_idempotency
  drop constraint if exists aj_integration_idempotency_brand_action_idempotency_key_key;
alter table public.aj_integration_idempotency
  drop constraint if exists aj_integration_idempotency_mode_action_key;
alter table public.aj_integration_idempotency
  add constraint aj_integration_idempotency_mode_action_key
  unique (brand, data_mode, action, idempotency_key);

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
  data_mode text not null default 'mock'
    check (data_mode in ('mock', 'live')),
  correlation_id text,
  action text not null,
  status text not null
    check (status in ('processed', 'duplicate', 'failed', 'skipped', 'disabled')),
  safe_error text,
  credential_id text,
  created_at timestamptz not null default now()
);

alter table public.aj_integration_gateway_logs
  add column if not exists data_mode text not null default 'mock';

create table if not exists public.aj_integration_lead_keys (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  client_id uuid not null,
  key_type text not null
    check (key_type in ('phone', 'email')),
  key_value text not null,
  created_at timestamptz not null default now(),
  unique (brand, key_type, key_value)
);

create index if not exists aj_integration_gateway_logs_created_idx
  on public.aj_integration_gateway_logs (created_at desc);

alter table public.aj_integration_credentials enable row level security;
alter table public.aj_integration_idempotency enable row level security;
alter table public.aj_integration_nonces enable row level security;
alter table public.aj_integration_rate_limits enable row level security;
alter table public.aj_integration_gateway_logs enable row level security;
alter table public.aj_integration_lead_keys enable row level security;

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
revoke all on table public.aj_integration_lead_keys from anon, authenticated;

grant select on table public.aj_integration_credentials to authenticated;
grant select on table public.aj_integration_gateway_logs to authenticated;

comment on table public.aj_integration_credentials is
  'AJ-only hashed machine credentials. Credentials start disabled. No raw tokens.';
comment on table public.aj_integration_gateway_logs is
  'AJ gateway execution logs. safe_error must never contain secrets or raw tokens.';

create or replace function public.aj_integration_normalize_phone(raw text)
returns text
language sql
immutable
as $$
  select case
    when length(regexp_replace(coalesce(raw, ''), '\D', '', 'g')) > 10
      then right(regexp_replace(coalesce(raw, ''), '\D', '', 'g'), 10)
    else regexp_replace(coalesce(raw, ''), '\D', '', 'g')
  end;
$$;

create or replace function public.aj_integration_find_duplicate_lead(p_phone text, p_email text)
returns table (id uuid, matched_on text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  phone_key text := public.aj_integration_normalize_phone(p_phone);
  email_key text := lower(btrim(coalesce(p_email, '')));
begin
  if phone_key <> '' then
    return query
    select c.id, 'phone'::text
    from public.clients c
    where public.aj_integration_normalize_phone(c.phone) = phone_key
       or public.aj_integration_normalize_phone(c.whatsapp) = phone_key
    limit 1;
    if found then
      return;
    end if;
  end if;

  if email_key <> '' then
    return query
    select c.id, 'email'::text
    from public.clients c
    where lower(btrim(coalesce(c.email, ''))) = email_key
    limit 1;
  end if;
end;
$$;

create or replace function public.aj_integration_daily_report(p_date date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'date', p_date,
    'brand', 'aj',
    'mocked', false,
    'leads_total', (select count(*) from public.clients),
    'leads_created_on_date', (select count(*) from public.clients where created_at::date = p_date),
    'followups_due', (
      select count(*) from public.lead_followups
      where follow_up_date = p_date and status = 'Pending'
    ),
    'tasks_open', (select count(*) from public.tasks where status <> 'Completed'),
    'activities_on_date', (select count(*) from public.lead_activities where created_at::date = p_date)
  );
$$;

create or replace function public.aj_integration_consume_nonce(p_nonce text, p_expires_at timestamptz)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  delete from public.aj_integration_nonces where expires_at <= now();
  insert into public.aj_integration_nonces (nonce, brand, expires_at)
  values (p_nonce, 'aj', p_expires_at);
  return true;
exception
  when unique_violation then
    return false;
end;
$$;

create or replace function public.aj_integration_hit_rate_limit(p_bucket_key text, p_limit integer, p_window_ms integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.aj_integration_rate_limits%rowtype;
  next_count integer;
  retry_ms integer;
begin
  insert into public.aj_integration_rate_limits (bucket_key, brand, window_started_at, hit_count, updated_at)
  values (p_bucket_key, 'aj', now(), 1, now())
  on conflict (bucket_key) do update
    set hit_count = case
          when public.aj_integration_rate_limits.window_started_at <= now() - make_interval(secs => p_window_ms / 1000.0)
            then 1
          else public.aj_integration_rate_limits.hit_count + 1
        end,
        window_started_at = case
          when public.aj_integration_rate_limits.window_started_at <= now() - make_interval(secs => p_window_ms / 1000.0)
            then now()
          else public.aj_integration_rate_limits.window_started_at
        end,
        updated_at = now()
  returning * into rec;

  next_count := rec.hit_count;
  if next_count > p_limit then
    retry_ms := greatest(0, p_window_ms - floor(extract(epoch from (now() - rec.window_started_at)) * 1000)::integer);
    return jsonb_build_object('ok', false, 'retryAfterMs', retry_ms);
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.aj_integration_claim_idempotency(
  p_data_mode text,
  p_action text,
  p_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  rec public.aj_integration_idempotency%rowtype;
begin
  insert into public.aj_integration_idempotency (
    brand, data_mode, action, idempotency_key, claim_status, response_status, response_body
  )
  values ('aj', p_data_mode, p_action, p_key, 'pending', null, '{}'::jsonb)
  on conflict (brand, data_mode, action, idempotency_key) do nothing
  returning * into rec;

  if rec.id is not null then
    return jsonb_build_object('state', 'claimed');
  end if;

  select * into rec
  from public.aj_integration_idempotency
  where brand = 'aj' and data_mode = p_data_mode and action = p_action and idempotency_key = p_key
  for update;

  if rec.claim_status = 'completed' then
    return jsonb_build_object(
      'state', 'replay',
      'status', rec.response_status,
      'body', rec.response_body
    );
  end if;

  -- Write finished, process crashed before complete_idempotency.
  if rec.claim_status = 'pending'
     and coalesce(rec.response_body->>'recovery', '') = 'true' then
    return jsonb_build_object(
      'state', 'replay',
      'status', rec.response_status,
      'body', rec.response_body
    );
  end if;

  -- Abandoned in-flight claim with no recorded write.
  if rec.claim_status = 'pending'
     and rec.created_at < now() - interval '2 minutes' then
    update public.aj_integration_idempotency
      set created_at = now()
      where id = rec.id;
    return jsonb_build_object('state', 'claimed');
  end if;

  return jsonb_build_object('state', 'pending');
end;
$$;

create or replace function public.aj_integration_record_pending_result(
  p_data_mode text,
  p_action text,
  p_key text,
  p_status integer,
  p_body jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if coalesce(p_data_mode, '') = '' or coalesce(p_action, '') = '' or coalesce(p_key, '') = '' then
    return;
  end if;
  update public.aj_integration_idempotency
    set response_status = p_status,
        response_body = coalesce(p_body, '{}'::jsonb)
    where brand = 'aj'
      and data_mode = p_data_mode
      and action = p_action
      and idempotency_key = p_key
      and claim_status = 'pending';
end;
$$;

create or replace function public.aj_integration_complete_idempotency(
  p_data_mode text,
  p_action text,
  p_key text,
  p_status integer,
  p_body jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.aj_integration_idempotency
    set claim_status = 'completed',
        response_status = p_status,
        response_body = coalesce(p_body, '{}'::jsonb)
    where brand = 'aj'
      and data_mode = p_data_mode
      and action = p_action
      and idempotency_key = p_key;
end;
$$;

drop function if exists public.aj_integration_create_lead_txn(text, text, text, text, text, uuid, text);

create or replace function public.aj_integration_create_lead_txn(
  p_lead_name text,
  p_phone text,
  p_email text,
  p_source text,
  p_status text,
  p_assigned_to uuid,
  p_notes text,
  p_data_mode text default null,
  p_action text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  duplicate_id uuid;
  duplicate_on text;
  inserted public.clients%rowtype;
  phone_key text := public.aj_integration_normalize_phone(p_phone);
  email_key text := lower(btrim(coalesce(p_email, '')));
  result jsonb;
begin
  select d.id, d.matched_on into duplicate_id, duplicate_on
  from public.aj_integration_find_duplicate_lead(p_phone, p_email) d
  limit 1;
  if duplicate_id is not null then
    result := jsonb_build_object('ok', false, 'duplicate', true, 'id', duplicate_id, 'matched_on', duplicate_on);
    perform public.aj_integration_record_pending_result(
      p_data_mode, p_action, p_idempotency_key, 200,
      jsonb_build_object('recovery', true, 'kind', 'lead', 'duplicate', true, 'id', duplicate_id, 'matched_on', duplicate_on)
    );
    return result;
  end if;

  insert into public.clients (name, lead_name, phone, email, source, status, assigned_to, requirement)
  values (
    p_lead_name,
    p_lead_name,
    nullif(btrim(coalesce(p_phone, '')), ''),
    nullif(email_key, ''),
    p_source,
    coalesce(nullif(p_status, ''), 'New'),
    p_assigned_to,
    nullif(p_notes, '')
  )
  returning * into inserted;

  if phone_key <> '' then
    insert into public.aj_integration_lead_keys (brand, client_id, key_type, key_value)
    values ('aj', inserted.id, 'phone', phone_key);
  end if;
  if email_key <> '' then
    insert into public.aj_integration_lead_keys (brand, client_id, key_type, key_value)
    values ('aj', inserted.id, 'email', email_key);
  end if;

  result := jsonb_build_object('ok', true, 'duplicate', false, 'lead', to_jsonb(inserted));
  perform public.aj_integration_record_pending_result(
    p_data_mode, p_action, p_idempotency_key, 201,
    jsonb_build_object('recovery', true, 'kind', 'lead', 'duplicate', false, 'id', inserted.id, 'lead', to_jsonb(inserted))
  );
  return result;
exception
  when unique_violation then
    select d.id, d.matched_on into duplicate_id, duplicate_on
    from public.aj_integration_find_duplicate_lead(p_phone, p_email) d
    limit 1;
    result := jsonb_build_object(
      'ok', false,
      'duplicate', true,
      'id', duplicate_id,
      'matched_on', coalesce(duplicate_on, case when phone_key <> '' then 'phone' else 'email' end)
    );
    perform public.aj_integration_record_pending_result(
      p_data_mode, p_action, p_idempotency_key, 200,
      jsonb_build_object(
        'recovery', true,
        'kind', 'lead',
        'duplicate', true,
        'id', duplicate_id,
        'matched_on', coalesce(duplicate_on, case when phone_key <> '' then 'phone' else 'email' end)
      )
    );
    return result;
end;
$$;

create or replace function public.aj_integration_claim_lead_keys(p_client_id uuid, p_phone text, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  phone_key text := public.aj_integration_normalize_phone(p_phone);
  email_key text := lower(btrim(coalesce(p_email, '')));
begin
  if phone_key <> '' then
    insert into public.aj_integration_lead_keys (brand, client_id, key_type, key_value)
    values ('aj', p_client_id, 'phone', phone_key);
  end if;
  if email_key <> '' then
    insert into public.aj_integration_lead_keys (brand, client_id, key_type, key_value)
    values ('aj', p_client_id, 'email', email_key);
  end if;
  return jsonb_build_object('ok', true);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'duplicate');
end;
$$;

drop function if exists public.aj_integration_create_followup_txn(uuid, date, text, text);

create or replace function public.aj_integration_create_followup_txn(
  p_lead_id uuid,
  p_follow_up_date date,
  p_follow_up_type text,
  p_notes text,
  p_data_mode text default null,
  p_action text default null,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  followup_row public.lead_followups%rowtype;
begin
  insert into public.lead_followups (client_id, follow_up_date, follow_up_type, status, notes)
  values (p_lead_id, p_follow_up_date, p_follow_up_type, 'Pending', nullif(p_notes, ''))
  returning * into followup_row;

  update public.clients
    set follow_up_date = p_follow_up_date,
        follow_up_type = p_follow_up_type
    where id = p_lead_id;

  insert into public.lead_activities (client_id, activity_type, notes)
  values (
    p_lead_id,
    'Follow-up Added',
    coalesce(nullif(p_notes, ''), 'Scheduled ' || p_follow_up_date::text || ' · ' || p_follow_up_type)
  );

  perform public.aj_integration_record_pending_result(
    p_data_mode, p_action, p_idempotency_key, 201,
    jsonb_build_object('recovery', true, 'kind', 'followup', 'followup', to_jsonb(followup_row))
  );

  return to_jsonb(followup_row);
end;
$$;

revoke all on function public.aj_integration_normalize_phone(text) from public, anon, authenticated;
revoke all on function public.aj_integration_find_duplicate_lead(text, text) from public, anon, authenticated;
revoke all on function public.aj_integration_daily_report(date) from public, anon, authenticated;
revoke all on function public.aj_integration_consume_nonce(text, timestamptz) from public, anon, authenticated;
revoke all on function public.aj_integration_hit_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke all on function public.aj_integration_claim_idempotency(text, text, text) from public, anon, authenticated;
revoke all on function public.aj_integration_complete_idempotency(text, text, text, integer, jsonb) from public, anon, authenticated;
revoke all on function public.aj_integration_record_pending_result(text, text, text, integer, jsonb) from public, anon, authenticated;
revoke all on function public.aj_integration_claim_lead_keys(uuid, text, text) from public, anon, authenticated;
revoke all on function public.aj_integration_create_lead_txn(text, text, text, text, text, uuid, text, text, text, text) from public, anon, authenticated;
revoke all on function public.aj_integration_create_followup_txn(uuid, date, text, text, text, text, text) from public, anon, authenticated;

grant execute on function public.aj_integration_normalize_phone(text) to service_role;
grant execute on function public.aj_integration_find_duplicate_lead(text, text) to service_role;
grant execute on function public.aj_integration_daily_report(date) to service_role;
grant execute on function public.aj_integration_consume_nonce(text, timestamptz) to service_role;
grant execute on function public.aj_integration_hit_rate_limit(text, integer, integer) to service_role;
grant execute on function public.aj_integration_claim_idempotency(text, text, text) to service_role;
grant execute on function public.aj_integration_complete_idempotency(text, text, text, integer, jsonb) to service_role;
grant execute on function public.aj_integration_record_pending_result(text, text, text, integer, jsonb) to service_role;
grant execute on function public.aj_integration_claim_lead_keys(uuid, text, text) to service_role;
grant execute on function public.aj_integration_create_lead_txn(text, text, text, text, text, uuid, text, text, text, text) to service_role;
grant execute on function public.aj_integration_create_followup_txn(uuid, date, text, text, text, text, text) to service_role;

grant all on table public.aj_integration_credentials to service_role;
grant all on table public.aj_integration_idempotency to service_role;
grant all on table public.aj_integration_nonces to service_role;
grant all on table public.aj_integration_rate_limits to service_role;
grant all on table public.aj_integration_gateway_logs to service_role;
grant all on table public.aj_integration_lead_keys to service_role;

-- Recovery (only after sign-off):
--   drop function if exists public.aj_integration_create_followup_txn(uuid, date, text, text, text, text, text);
--   drop function if exists public.aj_integration_create_lead_txn(text, text, text, text, text, uuid, text, text, text, text);
--   drop function if exists public.aj_integration_claim_lead_keys(uuid, text, text);
--   drop function if exists public.aj_integration_record_pending_result(text, text, text, integer, jsonb);
--   drop function if exists public.aj_integration_complete_idempotency(text, text, text, integer, jsonb);
--   drop function if exists public.aj_integration_claim_idempotency(text, text, text);
--   drop function if exists public.aj_integration_hit_rate_limit(text, integer, integer);
--   drop function if exists public.aj_integration_consume_nonce(text, timestamptz);
--   drop function if exists public.aj_integration_daily_report(date);
--   drop function if exists public.aj_integration_find_duplicate_lead(text, text);
--   drop function if exists public.aj_integration_normalize_phone(text);
--   drop table if exists public.aj_integration_lead_keys;
--   drop table if exists public.aj_integration_gateway_logs;
--   drop table if exists public.aj_integration_rate_limits;
--   drop table if exists public.aj_integration_nonces;
--   drop table if exists public.aj_integration_idempotency;
--   drop table if exists public.aj_integration_credentials;
