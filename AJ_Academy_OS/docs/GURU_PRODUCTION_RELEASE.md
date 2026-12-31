# GURU AI production release sequence

Live app: `https://aj-internal-os.vercel.app`  
Live database: Supabase project `urgqnaxzeffgwfnlbixv`  
Feature branch: `feat/guru-knowledge-and-integrations`

Do not apply SQL, merge to `main`, or deploy until the remaining blockers in the latest readiness report are cleared and those steps are explicitly approved.

All providers must stay disabled. Do not send messages or trigger external automation.

Phase 2–3 CRM Integration Gateway work lives on `feat/crm-integration-api-gateway`, `feat/crm-integration-gateway-hardening`, and `feat/crm-integration-gateway-readiness`. It does not unblock this production release. Gateway access and live CRM writes stay disabled. Do not apply `aj_integration_gateway_schema.sql` until a recoverable backup exists. Apply the three GURU files only in the order in [GURU_RELEASE_SEQUENCE.md](./GURU_RELEASE_SEQUENCE.md).

## Preconditions

1. Feature branch contains latest `main`, including the CRM switcher and grouped sidebar.
2. `AJ_Academy_SB/aj_integrations_schema.sql` re-run preserves existing provider flags and connection history.
3. A recent recoverable backup of `urgqnaxzeffgwfnlbixv` is confirmed in the Supabase dashboard. As of 31 Dec 2026 the project is on the Free Plan: scheduled backups and PITR are unavailable, and the dashboard reports **No backups**. Do not apply production SQL until a recoverable backup exists.
4. TypeScript, production build, and security review of the GURU pages/APIs have passed.
5. Production env already has `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` for this same project. Do not put those values in git.

## Migration sequence (after approval)

Use the consolidated order in [GURU_RELEASE_SEQUENCE.md](./GURU_RELEASE_SEQUENCE.md). The three files are:

1. `aj_guru_knowledge_schema.sql`
2. `aj_integrations_schema.sql`
3. `aj_integration_gateway_schema.sql`

In the Supabase SQL Editor for `urgqnaxzeffgwfnlbixv`:

1. Read-only pre-check:

```sql
select to_regclass('public.aj_guru_knowledge_entries') as guru_entries,
       to_regclass('public.aj_integrations') as integrations,
       to_regclass('public.audit_logs') as audit_logs,
       to_regclass('public.profiles') as profiles;
```

2. Run `AJ_Academy_SB/aj_guru_knowledge_schema.sql`.
3. Confirm:

```sql
select count(*) as guru_rows from public.aj_guru_knowledge_entries;
select count(*) as published_rows from public.aj_guru_knowledge_published;
```

   Expect `0` rows on first apply. Existing CRM tables are not modified.

4. Run `AJ_Academy_SB/aj_integrations_schema.sql`.
5. Confirm:

```sql
select provider, enabled, paused, test_mode, connection_status,
       last_health_check_at, last_health_status
from public.aj_integrations
order by display_name;

select count(*) as run_rows from public.aj_integration_runs;
```

   Expect six providers, all `enabled=false`, `paused=false`, `test_mode=true`, `connection_status=not_connected`, and `run_rows = 0` on first apply.

6. If a later re-run is needed, run the same two files again. Do not edit provider flags by hand unless a rollback is required.

## Deployment sequence (after approval)

1. Merge `feat/guru-knowledge-and-integrations` into `main` only after the migrations above succeed, or immediately before deploy if the pages must not go live against missing tables. Preferred order: **SQL first, then deploy**, so `/admin/guru` and `/admin/integrations` do not load against missing tables.
2. Confirm Vercel project `aj-internal-os` still uses Root Directory `AJ_Academy_OS`.
3. Deploy `main` to `https://aj-internal-os.vercel.app`.
4. Sign in as an active admin. Open **Company Resources → GURU AI – Knowledge Base** and **Administration → Integrations**.
5. Confirm all six providers are Disabled, Test mode On, Not connected.
6. Confirm an employee cannot open those pages or APIs.
7. Do not click Enable until a later connection phase is approved. Enabling in this phase still must not send messages.

## Recovery

If a GURU migration fails, drop only the new GURU objects listed at the bottom of `aj_integrations_schema.sql` and the matching Knowledge Base objects:

- `aj_guru_knowledge_published`
- `aj_guru_knowledge_entries`
- `aj_guru_knowledge_before_write()`
- `aj_guru_is_active_admin()`

Use a full database restore only if CRM data was actually changed. These migrations are not supposed to change CRM rows.
