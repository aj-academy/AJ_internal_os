-- =============================================================================
-- AJ Academy OS — GURU AI Knowledge Base (ADDITIVE ONLY, AJ-ONLY)
-- File: aj_guru_knowledge_schema.sql
-- Safe to re-run. Does NOT modify, drop, truncate, or alter any existing tables.
-- Does NOT create BB tables or query BB data.
-- Depends on: schema.sql (profiles, is_admin). Recommended after profiles helpers.
-- Confirm a recoverable backup before applying to the live AJ project.
-- Re-running does not update or delete existing knowledge rows.
--
-- Application usage:
--   Admin UI /admin/guru and /api/admin/guru — active admin + super_admin only.
--   Future AI retrieval must read public.aj_guru_knowledge_published only
--   (published AJ rows). No AI model is connected in this phase.
-- =============================================================================

create extension if not exists pgcrypto;

-- Active admin / super-admin (role + status). Does not replace public.is_admin().
create or replace function public.aj_guru_is_active_admin()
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

grant execute on function public.aj_guru_is_active_admin() to authenticated;

create table if not exists public.aj_guru_knowledge_entries (
  id uuid primary key default gen_random_uuid(),
  brand text not null default 'aj'
    check (brand = 'aj'),
  title text not null,
  category text not null
    check (category in (
      'company_profile',
      'courses_and_services',
      'pricing',
      'faqs',
      'sales_scripts',
      'templates',
      'brand_guidelines',
      'business_rules'
    )),
  content text not null default '',
  status text not null default 'draft'
    check (status in ('draft', 'published', 'archived')),
  revision integer not null default 1
    check (revision >= 1),
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  archived_at timestamptz,
  constraint aj_guru_knowledge_title_len check (char_length(btrim(title)) between 1 and 200),
  constraint aj_guru_knowledge_content_len check (char_length(content) <= 50000)
);

create index if not exists aj_guru_knowledge_status_updated_idx
  on public.aj_guru_knowledge_entries (status, updated_at desc);

create index if not exists aj_guru_knowledge_category_idx
  on public.aj_guru_knowledge_entries (category, updated_at desc);

create index if not exists aj_guru_knowledge_brand_status_idx
  on public.aj_guru_knowledge_entries (brand, status);

create index if not exists aj_guru_knowledge_updated_by_idx
  on public.aj_guru_knowledge_entries (updated_by);

create index if not exists aj_guru_knowledge_title_idx
  on public.aj_guru_knowledge_entries (title);

-- Keep brand AJ-only, bump revision, and stamp updated_at on every update.
create or replace function public.aj_guru_knowledge_before_write()
returns trigger
language plpgsql
as $$
begin
  new.brand := 'aj';
  new.title := btrim(new.title);
  if tg_op = 'UPDATE' then
    new.revision := old.revision + 1;
    new.updated_at := now();
    if new.status = 'published' and (old.status is distinct from 'published') then
      new.published_at := coalesce(new.published_at, now());
      new.archived_at := null;
    elsif new.status = 'archived' and (old.status is distinct from 'archived') then
      new.archived_at := coalesce(new.archived_at, now());
    elsif new.status = 'draft' then
      new.archived_at := null;
    end if;
  elsif tg_op = 'INSERT' then
    new.revision := 1;
    if new.status = 'published' then
      new.published_at := coalesce(new.published_at, now());
    end if;
    if new.status = 'archived' then
      new.archived_at := coalesce(new.archived_at, now());
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists aj_guru_knowledge_before_write_trg on public.aj_guru_knowledge_entries;
create trigger aj_guru_knowledge_before_write_trg
before insert or update on public.aj_guru_knowledge_entries
for each row
execute function public.aj_guru_knowledge_before_write();

alter table public.aj_guru_knowledge_entries enable row level security;

drop policy if exists aj_guru_knowledge_admin_select on public.aj_guru_knowledge_entries;
drop policy if exists aj_guru_knowledge_admin_insert on public.aj_guru_knowledge_entries;
drop policy if exists aj_guru_knowledge_admin_update on public.aj_guru_knowledge_entries;
drop policy if exists aj_guru_knowledge_admin_delete on public.aj_guru_knowledge_entries;

create policy aj_guru_knowledge_admin_select
on public.aj_guru_knowledge_entries
for select
to authenticated
using (public.aj_guru_is_active_admin() and brand = 'aj');

create policy aj_guru_knowledge_admin_insert
on public.aj_guru_knowledge_entries
for insert
to authenticated
with check (public.aj_guru_is_active_admin() and brand = 'aj');

create policy aj_guru_knowledge_admin_update
on public.aj_guru_knowledge_entries
for update
to authenticated
using (public.aj_guru_is_active_admin() and brand = 'aj')
with check (public.aj_guru_is_active_admin() and brand = 'aj');

-- No DELETE policy: archive instead of hard-delete.

revoke all on table public.aj_guru_knowledge_entries from anon, authenticated;
grant select, insert, update on table public.aj_guru_knowledge_entries to authenticated;

-- Future AI retrieval contract: published AJ rows only.
-- security_invoker keeps RLS on the base table for authenticated callers.
create or replace view public.aj_guru_knowledge_published
with (security_invoker = true)
as
select
  id,
  brand,
  title,
  category,
  content,
  status,
  revision,
  created_at,
  updated_at,
  published_at
from public.aj_guru_knowledge_entries
where brand = 'aj'
  and status = 'published';

revoke all on table public.aj_guru_knowledge_published from anon, authenticated;
grant select on table public.aj_guru_knowledge_published to authenticated;

comment on table public.aj_guru_knowledge_entries is
  'AJ Academy GURU AI knowledge entries. AJ-only (brand=aj). Draft/archived rows are not for AI retrieval.';

comment on view public.aj_guru_knowledge_published is
  'Published AJ GURU knowledge only. Future AI retrieval must read this view, never drafts or archived rows. No BB data.';

comment on function public.aj_guru_is_active_admin() is
  'True when the current user is an active admin or super_admin. Used by GURU Knowledge Base RLS.';

-- Recovery (only after sign-off to undo; drops GURU knowledge data):
--   drop view if exists public.aj_guru_knowledge_published;
--   drop table if exists public.aj_guru_knowledge_entries;
--   drop function if exists public.aj_guru_knowledge_before_write();
--   drop function if exists public.aj_guru_is_active_admin();
