# GURU Knowledge Base and Integrations — verification

The live AJ project is `urgqnaxzeffgwfnlbixv`. Apply SQL only after a recoverable backup is confirmed and production migration is explicitly approved. Do not connect providers, send messages, or enable live automation.

Related setup:

- Knowledge Base: [GURU_KNOWLEDGE_BASE.md](./GURU_KNOWLEDGE_BASE.md)
- Integrations: [GURU_INTEGRATIONS_SETUP.md](./GURU_INTEGRATIONS_SETUP.md)
- SQL order: `AJ_Academy_SB/DATABASE_SETUP_ORDER.txt`

## 1. Confirm the environment is test, not production

A project name containing `test`, `staging`, or `dev` is **not** enough.

Before any SQL:

1. Record the **configured** `NEXT_PUBLIC_SUPABASE_URL` host/ref from `AJ_Academy_OS/.env.local`. If `.env.local` is missing, stop. This workspace currently has no configured project.
2. In the Supabase dashboard, open that same project ref. Confirm URL, anon key, and service-role key all belong to **one** project (`/api/health/supabase` after admin login can report `projectRef` and `keysMatchProject`; it never returns secret values).
3. Confirm it is a **separate** project from the live AJ OS database. Live signals already documented in this repo include host `aj-academy.vercel.app` and the production-classified project ref in `docs/testing/PHASE_6B_PROFILES_RLS_FIX_REPORT.md`. If the configured ref matches a known live project, **stop**.
4. Confirm the project has no real students, no production Auth users you do not control, and no production SMTP/FCM.
5. Confirm staging criteria in `docs/testing/STAGING_SETUP_GUIDE.md`. If any answer is no or unsure, treat the project as production and **do not apply SQL**.

Required local files/accounts (none of these are in git):

- `AJ_Academy_OS/.env.local` with test `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
- Optional Playwright: `AJ_Academy_OS/.env.e2e` with `E2E_BASE_URL` (localhost or confirmed staging; never `aj-academy.vercel.app`)
- Test users on that same project: one **active** admin or super-admin, one employee, optionally an inactive admin
- `schema.sql` (and login helpers such as `profiles_rls_fix.sql`) already applied on the test project
- `audit_logs` available if audit rows should be checked

## 2. Apply migrations (test project only)

In the test project's SQL Editor, after `schema.sql`:

1. `AJ_Academy_SB/aj_guru_knowledge_schema.sql`
2. `AJ_Academy_SB/aj_integrations_schema.sql`

Both scripts are additive and documented as safe to re-run. Then confirm:

```sql
select provider, enabled, paused, test_mode, connection_status
from public.aj_integrations
order by display_name;

select count(*) from public.aj_guru_knowledge_entries;
select count(*) from public.aj_guru_knowledge_published;
```

Expected integration seed: six rows (`n8n`, `meta_lead_ads`, `whatsapp`, `email`, `website`, `ai`), all `enabled=false`, `paused=false`, `test_mode=true`, `connection_status=not_connected`.

## 3. Run the app against the test project

```text
cd AJ_Academy_OS
npm run dev
```

Open `http://localhost:3000`. Sign in with the test admin.

### Knowledge Base — `/admin/guru`

1. Create a draft with title, category, and content. Expect success and the new row in the list.
2. Edit the draft and **Save draft**. Expect the updated title/content.
3. **Publish**. Expect published status. Confirm the row appears in `aj_guru_knowledge_published` and drafts do not.
4. **Archive**. Expect archived status and that the published view no longer returns it.
5. Optional: two tabs, save in one, then save the stale copy. Expect HTTP 409 / conflict message, no silent overwrite.
6. Check `audit_logs` for `guru_knowledge_create`, `guru_knowledge_update`, `guru_knowledge_publish`, `guru_knowledge_archive`.

### Integrations — `/admin/integrations`

1. Six cards: n8n, Meta Lead Ads, WhatsApp, Email, Website leads, AI providers.
2. Each card starts **Disabled**, **Test mode On**, **Not connected**, health check **Not implemented**.
3. Enable one provider. Status becomes **Enabled · test mode**. Connection stays **Not connected**.
4. **Pause**, then **Resume**, then **Disable**. After disable, pause is cleared and status is **Disabled**.
5. Repeat for a second provider if needed. Test mode must stay on. No secret fields should appear.
6. Run history should list admin events (`integration_enable`, `integration_pause`, `integration_resume`, `integration_disable`) with time, provider, status (`processed` or `paused`), and Details `—` when there is no error.
7. Check `audit_logs` module `integrations` for the same actions. `old_data` / `new_data` should contain flags only, never keys or tokens.

Safe-error display: admin flag changes currently write `safe_error = null`. To verify redaction later, a test-only failed run can be inserted on the **test** project with a dummy `safe_error` such as `token=abc123 timeout`. The API/UI must show `token=[redacted]` (see `sanitizeSafeError`). Do not insert real provider secrets.

### Access control

| Actor | `/admin/guru` and `/admin/integrations` | `/api/admin/guru` and `/api/admin/integrations` |
|---|---|---|
| Signed out | Redirect to `/login` | `401` Unauthorized |
| Employee (or other non-admin) | Redirect to that role's dashboard | `403` Forbidden |
| Inactive admin | Redirect to login (`inactive`) | `403` Forbidden |
| Active admin / super-admin | Page loads | `200` |

Also call the APIs with no cookie:

```text
GET /api/admin/integrations
GET /api/admin/integrations/runs
GET /api/admin/guru
PATCH /api/admin/integrations  {"provider":"n8n","enabled":true}
```

### No provider traffic

While enabling/pausing:

- Browser Network tab: only same-origin `/api/admin/integrations*` (and page assets). No n8n, Meta Graph, WhatsApp Cloud, SMTP, or model hosts.
- Existing staff tools stay separate: Student Master / College Visits email send and WhatsApp `wa.me` compose are unchanged and must not fire from this page.
- Do not paste provider keys into this UI; `PATCH` rejects `secret`, `api_key`, `token`, and `config`.

## 4. Local checks that do not need the database

From `AJ_Academy_OS`:

```text
npx tsc --noEmit
npx eslint <guru and integrations files>
npm run build
npm run lint
npm run test:e2e:smoke
```

Playwright smoke requires `E2E_BASE_URL`. Role smokes also need test credentials in `.env.e2e`.

## 5. Out of scope

- Production SQL
- Deploy / Vercel env changes
- Connecting n8n, Meta, WhatsApp Cloud, email automation, website intake, or AI models
- Sending real messages
- Turning test mode off or marking a provider connected
