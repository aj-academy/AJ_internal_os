# GURU AI integration plan (AJ OS)

**Status:** audit and plan only. No provider connections, live messages, production SQL, or deploys in this phase.  
**Date:** 31 Dec 2026  
**Repo state audited:** `main` at `09925b8`, plus uncommitted GURU Knowledge Base files.  
**Related:** [GURU_KNOWLEDGE_BASE.md](./GURU_KNOWLEDGE_BASE.md)

AJ OS stays the source of truth for AJ leads and CRM records. Integrations must follow:

`AJ OS UI → authenticated AJ server API and business rules → integration adapter / event layer → provider or n8n → verified callback/webhook → AJ business service → existing CRM records and audit log`

n8n may orchestrate scheduled and multi-service workflows. AI may classify, draft, summarize, and recommend. AI must not receive database credentials or run SQL.

AJ and BB remain separate authentication and data systems. A CRM switcher that opens BB does not share login, session, or database with AJ.

---

## 1. Repository state

| Item | Finding |
|------|---------|
| Branch | `main`, tracking `origin/main` |
| Remote | `https://github.com/aj-academy/AJ_internal_os.git` |
| Open PRs | None (`gh pr list` returned only merged PR #1) |
| Other remote branch | `origin/feat/editable-settings-and-visited-by` has no diff vs `origin/main` |
| Stash | Empty |

### Uncommitted GURU Knowledge Base (preserve; do not rebuild)

These files exist only in the working tree:

- `AJ_Academy_SB/aj_guru_knowledge_schema.sql`
- `AJ_Academy_OS/app/admin/guru/*`
- `AJ_Academy_OS/app/api/admin/guru/*`
- `AJ_Academy_OS/components/guru/GuruKnowledgeWorkbench.tsx`
- `AJ_Academy_OS/lib/guru/*`
- `AJ_Academy_OS/types/guru-knowledge.ts`
- `AJ_Academy_OS/docs/GURU_KNOWLEDGE_BASE.md`
- Sidebar label in `AJ_Academy_OS/app/admin/layout.tsx` and icon mapping in `Sidebar.tsx`
- Setup notes in `SUPABASE_SETUP_GUIDE.md` and `AJ_Academy_SB/DATABASE_SETUP_ORDER.txt`

Knowledge Base behaviour already implemented: admin CRUD, draft/published/archived, revision checks, published-only view `aj_guru_knowledge_published`. No app code currently reads that view. No AI provider is connected.

### AJ/BB CRM switcher

No switcher implementation is present in this checkout. Searches for switcher/BB CRM files, layouts, and open PRs found nothing. This repo is AJ Academy OS only (`AJ_Academy_OS` + `AJ_Academy_SB`). Legacy BB SQL such as `rls-policies.sql` is documented as do-not-run.

Treat these as **coordination files** if switcher work appears later. Do not edit them for integrations without checking with that developer:

- `AJ_Academy_OS/app/admin/layout.tsx`
- `AJ_Academy_OS/components/layouts/Sidebar.tsx`
- `AJ_Academy_OS/components/layouts/Topbar.tsx`
- `AJ_Academy_OS/components/layouts/DashboardLayout.tsx`
- `AJ_Academy_OS/components/branding/*`
- `AJ_Academy_OS/middleware.ts`
- Login / role redirect: `lib/auth/roleRedirect.ts`, `app/login/*`

Integration work should add its own admin page and APIs. A later sidebar entry can be added after the switcher lands, or placed without rewriting switcher UI.

---

## 2. Feature audit

Legend: **Exists** = usable in current source. **Partial** = related UI/data exists but not an integration. **Missing** = no source found. **Blocked** = code could be written, live use needs credentials or a product decision.

| Area | Status | Evidence |
|------|--------|----------|
| Student leads (Student Master) | Exists | Table `public.clients`. Admin `/admin/student-master`, employee `/employee/student-master` and `/employee/lead-management`. Columns include `source`, `phone`, `whatsapp`, `email`, `assigned_to`, proposal fields, outreach flags. |
| Manual lead entry | Exists | Student Master workbench inserts/updates `clients` from the browser session, with RLS / owner isolation (`crm_owner_isolation.sql`). |
| Lead import / dedupe | Partial | CSV/XLSX import in Student Master. Client-side duplicate review by phone/email (`studentMasterCsv.ts`, `LeadImportConflictModal`). `POST /api/student-master/import` inserts chunks and does **not** re-check duplicates. Large files skip conflict UI and skip existing phone/email matches. No shared server-side upsert API for external intake. |
| Follow-ups | Exists | `lead_followups` + Student Master Follow-ups tab. Call complete writes follow-ups. College Visits store follow-up dates on `college_visits`. |
| Call workflow | Exists | `/api/leads/call/start\|complete\|pending\|live\|history`. Staff session + in-memory rate limit. |
| Tasks | Exists | Task Assignment, My Tasks, `tasks` table, lead/college/project links, `/api/tasks/linked-crm`. |
| Proposals | Exists | Student Master proposal fields on `clients`. College/student file APIs: `/api/proposals/upload`, `complete`, `list`, `remove`, `signed-url`. Private storage pattern. |
| Campaigns | Missing | No campaign table, UI, or API. Default CRM sources include `"Meta Ads"`, `"Google Ads"`, `"Website"` as labels only (`settingsDefaults.ts`). |
| Email outreach | Partial / blocked for live send | Staff `POST /api/outreach/send-email` uses Nodemailer. Zoho SMTP or OAuth, or Gmail app password. Rate limit 30/min. Client logs `lead_activities` after send. Counselling uses Resend (`/api/notifications/counselling-scheduled`). Attendance late mail exists. No inbound email webhook, no bulk approval queue, no consent check. Live send needs Zoho/Gmail/Resend secrets. |
| WhatsApp | Partial | Compose modal opens `https://wa.me/...`. Activity logged on the lead/college/task. Templates in CRM settings. **Not** WhatsApp Business Cloud API. No inbound webhook, no delivery receipts. |
| Meta Lead Ads | Missing / blocked | No Graph API, webhook, or lead-ad sync. `"Meta Ads"` is only a source label. Live connect needs Meta app, page token, webhook verify token. |
| Website enquiry / application forms | Missing | Company settings store a website URL. No public form route, no `/api` intake for anonymous enquiries. Student portal import creates enrolled students, not CRM leads. |
| Auth and roles | Exists | Supabase Auth. Roles: `super_admin`, `admin`, `employee`, `student`, `freelancer`, `mentor`. Layout `requireRole`. APIs `requireAdminApiSession` / `requireStaffApiSession`. Profile loaded from DB. Active-status check on pages via `requireRole`; GURU APIs also use `requireActiveAdminApi`. |
| Settings | Exists | `system_settings` keys: company, attendance, crm, college_visits, project, finance, notifications, security, preferences, hr_org. Admin `/api/admin/settings`. Staff read CRM lists via `/api/crm/lists`. No integration-provider settings key. |
| Database / RLS | Exists | SQL in `AJ_Academy_SB`. Helpers `is_admin()`, owner isolation. Service role used server-side after session checks. |
| Webhooks | Missing | No inbound provider webhooks. Outbound internal crons only: `/api/reminders/cron/process-alerts`, `/api/hr/payroll/cron/process`, scaffold `/api/push/cron/reminders`. Cron auth is `CRON_SECRET` bearer / `x-cron-secret`. |
| Audit log | Partial | `public.audit_logs` + `writeAuditLog()` used by HR, some auth, student import, GURU. CRM history is mostly `lead_activities` / `college_visit_activities` / `task_activities`. Integration runs are not recorded. |
| Rate limits | Partial | In-memory `enforceRateLimit` on selected APIs (email, calls, auth). Not durable across instances. |
| Idempotency | Partial | LMS publish, student portal import, payroll jobs. Not used for CRM intake or outreach. |
| Consent / opt-out | Missing | LMS proctoring consent exists. No WhatsApp/email marketing opt-out on leads. |
| GURU Knowledge Base | Exists (uncommitted) | `/admin/guru`, published view. Not wired to any model. |
| GURU bots / model providers | Missing | No OpenAI/Anthropic/Gemini/etc. client or env keys in app source. |
| n8n | Missing | No n8n URLs, secrets, or workflow hooks. |
| Lead research / enrichment | Missing | Nominatim reverse-geocode is attendance-only (`/api/location/reverse-geocode`). |
| LinkedIn / social official APIs | Missing | LinkedIn appears as a lead **source** label, employee profile URL, and student import field. Industry module is audit-only (`docs/industry/INDUSTRY_MODULE_AUDIT.md`) and not implemented. No LinkedIn/Meta posting APIs. |
| FCM / in-app notifications | Exists (internal) | Staff/student push. Not a CRM lead channel. Blocked without Firebase env. |
| Reminders calendar | Exists (internal) | `aj_reminders*`. Optional VAPID web push. |
| College Visits CRM | Exists | Separate from Student Master. Outreach email/WhatsApp reused. |
| Versioned integration API | Missing | Current APIs are session-based app routes, not `/api/v1` partner contracts. |
| Health checks | Partial | Admin `/api/health/supabase` and `supabase-admin`. No integration health board. |

### Existing modules to reuse (do not duplicate)

- Leads: `clients`, `lead_followups`, `lead_activities`
- College outreach: `college_visits`, `college_visit_activities`
- Import dedupe helpers: `studentMasterCsv.ts` phone/email match
- Outreach send: `/api/outreach/send-email`, WhatsApp compose + `lead_activities`
- Settings store: `system_settings` **or** a dedicated integrations table (preferred; see §6)
- Auth: existing session helpers
- Audit: `writeAuditLog`
- Knowledge: `aj_guru_knowledge_published` only
- Cron secret pattern for machine callers, extended with signed webhooks

Student Master UI currently writes many CRM rows from the **browser Supabase client**. External integrations must **not** copy that path. They go through server APIs that apply the same business rules.

---

## 3. Target architecture

```
[Admin / staff UI]
        |
        v
[AJ session APIs] ---- business rules (dedupe, consent, assignment, audit)
        |
        +--> [integration_outbox / adapter]
        |         |
        |         +--> n8n (optional orchestrator)
        |         +--> provider official API (Meta, WhatsApp Cloud, SMTP, LinkedIn)
        |
        v
[verified inbound webhook] --> [AJ integration service] --> clients / activities / audit_logs
```

Rules:

1. AJ DB credentials stay on the AJ server. n8n and models never get `SUPABASE_SERVICE_ROLE_KEY`.
2. Providers never write `clients` directly.
3. Every inbound event is signature-verified, idempotent, and correlated.
4. Outbound messages check consent/opt-out and, for bulk, human approval.
5. AJ vs BB: this app only uses the AJ Supabase project. No BB URLs, keys, or tables.

---

## 4. Implementation phases

Adjusted from the suggested list because Student Master, import, email SMTP, and WhatsApp deep links already exist. Switcher files are left alone.

| Phase | Work | Needs credentials? |
|-------|------|--------------------|
| 0 | This audit and plan | No |
| 1 | Integration settings + run log foundation (admin, test mode, pause). See §11. | No |
| 2 | Server lead-intake API + shared dedupe, used later by website/Meta/n8n. Reuse `clients`. | No |
| 3 | Website/manual intake adapter on that API. Public form can wait for CAPTCHA decision. | CAPTCHA optional |
| 4 | Meta Lead Ads webhook + Graph fetch into the same intake API | Yes — Meta |
| 5 | n8n: signed outbound events + authenticated AJ callbacks | Yes — n8n URL/secret |
| 6 | WhatsApp Business Cloud API alongside existing `wa.me` compose | Yes — Meta WhatsApp |
| 7 | Keep current Zoho/Gmail outreach; add inbound/status only if a provider supports it | Existing SMTP; inbound needs extra provider |
| 8 | AI orchestration using **published** Knowledge Base only; drafts for humans | Yes — model provider |
| 9 | Enrichment / LinkedIn official APIs if a workflow is approved | Yes |
| 10 | Provider test modes, then controlled production rollout | Yes |

Phase 1–2 can proceed before any vendor account exists.

---

## 5. API contracts (proposed)

Base path: `/api/v1/...`  
All machine APIs are AJ-only. JSON UTF-8. Include `X-Correlation-Id` (generate if absent).

### 5.1 Auth modes

| Caller | Auth |
|--------|------|
| Admin UI | Existing cookie session + `requireActiveAdminApi` |
| Staff UI | Existing `requireStaffApiSession` |
| n8n / website server / Meta callback processor | HMAC signature + timestamp, **or** scoped integration token hashed at rest. Never a user password. |
| Cron | Existing `CRON_SECRET` pattern, plus pause flag |

### 5.2 Lead intake (approved CRM write)

`POST /api/v1/integrations/leads/intake`

```json
{
  "idempotency_key": "meta:leadgen:123456",
  "source": "Meta Ads",
  "source_detail": "form_id=... campaign_id=...",
  "lead_name": "Asha",
  "phone": "98xxxxxxxx",
  "whatsapp": "98xxxxxxxx",
  "email": "asha@example.com",
  "city": "Bengaluru",
  "interested_program": "Full Stack Development",
  "notes": "Asked about weekend batch",
  "consent": { "whatsapp": false, "email": false, "captured_at": null },
  "raw_provider_id": "123456"
}
```

Response `200`:

```json
{
  "correlation_id": "…",
  "result": "created" | "duplicate_skipped" | "duplicate_updated",
  "client_id": "uuid",
  "matched_on": "phone" | "email" | null
}
```

Rules:

- Normalize phone the same way as Student Master import.
- Match existing `clients` by phone, WhatsApp, or email.
- Default duplicate policy: skip create, append `lead_activities` note. Update only if the integration setting allows it.
- `source` must be an allowed CRM source (settings list).
- Employee assignment: unassigned or a configured default owner; do not invent a BB owner.
- Write `audit_logs` (`module=integrations`) and `lead_activities`.

### 5.3 Read published knowledge (server-only, later AI phase)

`GET /api/v1/integrations/guru/knowledge?category=`

- Admin session or integration token with `knowledge.read`.
- Reads **`aj_guru_knowledge_published` only**.
- Never returns drafts/archived rows.

### 5.4 Integration admin

- `GET/PATCH /api/admin/integrations` — provider flags, test mode, pause. Secrets write-only; GET returns `configured: true/false`, never secret values.
- `GET /api/admin/integrations/runs` — recent runs, status, error, correlation id.

### 5.5 Existing APIs to keep

Do not replace `/api/outreach/send-email`, call workflow, Student Master import, or proposal upload. New adapters call shared server helpers; staff UI keeps working.

---

## 6. Data model (proposed, not created yet)

Prefer new tables over stuffing secrets into `system_settings.crm`.

`aj_integrations`

- `provider` unique (`website`, `meta_lead_ads`, `n8n`, `whatsapp_cloud`, `email_smtp`, `guru_ai`, `linkedin`, …)
- `enabled` boolean default false
- `paused` boolean default false
- `test_mode` boolean default true
- `config` jsonb (non-secret: page id, form ids, from-name)
- `secret_ref` text null (env var **name**, not the secret)
- `updated_by`, `updated_at`

`aj_integration_runs`

- `id`, `provider`, `direction` (`in`/`out`)
- `event_name`, `idempotency_key` unique per provider
- `correlation_id`
- `status` (`received`, `processed`, `duplicate`, `failed`, `paused`)
- `request_meta` jsonb (no secrets, truncated payload)
- `error_message`, `client_id` nullable
- `created_at`, `processed_at`

`aj_lead_consent` (phase 2/6)

- `client_id`, channel (`whatsapp`/`email`), `opted_in`, `opted_out_at`, `source`

RLS: active admin/super_admin only. Grants similar to GURU KB. Service role for webhook handlers after signature verification.

---

## 7. Webhook events and payloads

### 7.1 Outbound AJ → n8n (when enabled)

POST to the configured n8n URL. Headers:

- `X-AJ-Event`
- `X-AJ-Timestamp` (unix seconds)
- `X-AJ-Signature` = `sha256=` HMAC of `{timestamp}.{rawBody}` with the n8n signing secret
- `X-Correlation-Id`

Events:

| Event | When |
|-------|------|
| `lead.created` | Intake or staff create |
| `lead.updated` | Material field change |
| `lead.followup_due` | Follow-up date reached (cron) |
| `lead.outreach_requested` | Approved outbound WhatsApp/email |
| `guru.knowledge.published` | KB entry published |

Payload envelope:

```json
{
  "id": "evt_uuid",
  "event": "lead.created",
  "occurred_at": "2026-12-31T12:00:00.000Z",
  "correlation_id": "…",
  "data": { "client_id": "…", "source": "Website" }
}
```

Do not include full PII dumps. n8n that needs the lead calls back to AJ.

### 7.2 Inbound n8n → AJ

`POST /api/v1/integrations/n8n/callback`

Allowed actions (allow-list): `lead.intake`, `lead.add_activity`, `lead.create_followup`.  
Reject unknown actions. Same HMAC scheme. Idempotency key required.

### 7.3 Meta Lead Ads

- `GET /api/v1/integrations/meta/leadgen` — hub challenge verify (`hub.mode`, `hub.verify_token`, `hub.challenge`)
- `POST /api/v1/integrations/meta/leadgen` — verify `X-Hub-Signature-256` with app secret
- Fetch lead details from Graph API with page token (server-only)
- Map fields → intake API with `idempotency_key=meta:leadgen:{leadgen_id}`

### 7.4 WhatsApp Cloud

- Verify challenge + `X-Hub-Signature-256`
- Store inbound messages as `lead_activities` when the phone matches a lead
- Delivery status updates the integration run, not a new CRM

### 7.5 Website

Prefer a signed server-to-server POST from the AJ website backend. If a public browser form is required later: CAPTCHA, rate limit, origin allow-list, no service role in the browser.

---

## 8. Cross-cutting controls

| Control | Plan |
|---------|------|
| Signature verification | HMAC SHA-256, constant-time compare, max 5 minute skew |
| Idempotency | Unique `(provider, idempotency_key)`; replay returns the original result |
| Retries | Provider retries are safe because of idempotency. Outbox retries with backoff; max attempts then `failed` |
| Timeouts | Provider HTTP 10s default |
| Rate limits | Per-provider + IP; persist later if multi-instance |
| Failure visibility | `aj_integration_runs` + admin list; no secret values in errors |
| Correlation IDs | Generated at intake; copied to audit and activities |
| Audit | `writeAuditLog` for config changes, intake, outbound send, replay |
| Secrets | Server env only. Admin UI shows configured/not. Never `NEXT_PUBLIC_*` for provider secrets |
| Consent | No outbound WhatsApp/email unless opted in or an existing staff-initiated 1:1 compose (current behaviour). Bulk requires opt-in |
| Human approval | Bulk sends and enrichment writes queue for admin approval |
| Pause/resume | Per provider; inbound still stored as `paused` and can be replayed |
| Replay | Admin action, audited, idempotent |
| Test mode | Default on. Test mode writes AJ test leads only if `INTAKE_ALLOW_TEST_WRITES=true`; otherwise dry-run log |
| Rollback | Disable provider flag; do not delete CRM rows automatically |

---

## 9. Provider setup requirements

Use official APIs only. No scraping.

| Provider | Official surface | Credentials / scopes | Can develop before credentials? |
|----------|------------------|----------------------|----------------------------------|
| Website | AJ intake API | Shared HMAC secret; optional CAPTCHA keys | Yes — API + dedupe |
| Meta Lead Ads | Graph API + Lead Ads webhooks | App ID/secret, page token, verify token, `leads_retrieval`, page subscribe | Adapter + signature tests with fixtures |
| WhatsApp Business | Cloud API | WABA ID, phone number ID, permanent token, app secret, webhook verify | Yes — keep `wa.me` until then |
| Email | Existing Zoho SMTP/OAuth or Gmail app password; Resend for some notices | Current env vars in `SUPABASE_SETUP_GUIDE.md` | UI already exists; live send blocked without secrets |
| n8n | n8n webhook nodes | Base URL, signing secret | Contract + outbox without a live n8n |
| GURU / models | Vendor HTTPS API chosen later | Server API key; no DB access | Retrieval against published KB with a stub |
| LinkedIn | Official LinkedIn APIs only if a use case is approved | OAuth app, approved products | Do not start until product decision |
| Enrichment | Named vendor TBD | Vendor key | After intake exists |
| FCM | Already in AJ OS | Firebase env | Unrelated to lead intake |

Decisions still needed:

1. Model provider for GURU (and whether answers stay draft-only).
2. Whether website forms post from the public site or from a staff-only intake tool first.
3. Default owner for unattended inbound leads.
4. Duplicate policy: skip vs update.
5. WhatsApp: keep staff `wa.me` as the only send path until Cloud API templates are approved.
6. n8n hosting (cloud vs self-host) and callback URL allow-list.
7. Whether LinkedIn is in scope at all this year.

---

## 10. Security rules

- Browser code never imports `createAdminClient` or service-role keys.
- Webhook routes verify signatures **before** any DB write.
- Integration tokens stored hashed; rotate from admin settings.
- PII in logs truncated; no raw tokens.
- CSP `connect-src` today allows self, Supabase, Google/Firebase. Adding a model or n8n host requires a CSP update at that phase.
- Rate-limit public and webhook routes.
- Employees must not manage provider secrets.
- Inactive admins cannot change integration settings (`requireActiveAdminApi`).
- Do not apply new SQL to production in this planning phase.
- Do not send real WhatsApp/email/Meta traffic while building.

---

## 11. Proposed first implementation (implemented locally; SQL not applied)

Safe to do **after this plan is accepted**, without touching switcher files and without provider credentials.

**Goal:** admin can see integration providers as disabled/test-mode, pause them, and view empty run history. No outbound calls.

**New files**

- `AJ_Academy_SB/aj_integrations_schema.sql` — `aj_integrations`, `aj_integration_runs`, RLS, grants, seed rows with `enabled=false`, `test_mode=true`
- `AJ_Academy_OS/types/integrations.ts`
- `AJ_Academy_OS/lib/integrations/auth.ts` — reuse active-admin check
- `AJ_Academy_OS/app/api/admin/integrations/route.ts`
- `AJ_Academy_OS/app/api/admin/integrations/runs/route.ts`
- `AJ_Academy_OS/app/admin/integrations/page.tsx`
- `AJ_Academy_OS/components/integrations/IntegrationsWorkbench.tsx`
- `AJ_Academy_OS/docs/GURU_INTEGRATIONS_SETUP.md`

**Existing files, minimal**

- `AJ_Academy_SB/DATABASE_SETUP_ORDER.txt`
- `SUPABASE_SETUP_GUIDE.md`

**Avoid unless coordinated**

- `app/admin/layout.tsx`, `Sidebar.tsx`, Topbar, branding, middleware, login
- All GURU Knowledge Base files
- Student Master / College Visits workbenches
- Outreach send routes

Until a sidebar item is safe, the page can live at `/admin/integrations` and be opened by URL, or linked from Settings later.

Out of scope for that first slice: Meta, WhatsApp Cloud, n8n, model calls, website form, consent table, `/api/v1` intake.

---

## 12. Test plan

- Unit: HMAC verify, idempotency, phone normalize, published-KB filter.
- API: unauthenticated 401; employee 403 on admin integration routes; paused provider does not call out.
- Dedupe: same phone twice → one `clients` row.
- Signature fail → 401, run status `failed`, no CRM write.
- Replay same Meta `leadgen_id` → `duplicate`.
- Test mode does not call live provider APIs.
- Knowledge retrieval never returns draft/archived.
- Regression: Student Master import, `/api/outreach/send-email`, GURU KB save/publish.
- No production webhook subscriptions during development.

---

## 13. Deployment and rollout

1. Land schema on a **test** Supabase project only.
2. Deploy app with providers disabled.
3. Configure one provider in test mode.
4. Subscribe provider test webhooks to a staging URL.
5. Verify runs, dedupe, and audit.
6. Enable for a small admin-only pilot.
7. Production SQL and live webhooks only after sign-off.

Hobby Vercel cron is once daily. Frequent n8n/Meta work should be webhook-driven, not new dense Vercel crons.

---

## 14. Developer ownership

| Owner | Files / area |
|-------|----------------|
| GURU / integrations (this workstream) | Knowledge Base files listed in §1; future `lib/integrations`, `/api/admin/integrations`, `/api/v1/integrations`, `aj_integrations*` SQL, this plan |
| CRM switcher (Nikhilesh) | Not in this checkout. Layout, branding, login, middleware if that work starts. Do not mix switcher and integration edits in the same files without coordinating. |
| Existing CRM | Student Master, College Visits, tasks, outreach — change only through additive server helpers |

Preserve unrelated working-tree GURU KB changes. Do not revert `layout.tsx` GURU nav.

---

## 15. Checks run for this audit

- `git status`, `git diff --stat`, `git branch -a`, `git log`, `git stash list`
- `gh pr list`
- Source search and reads across CRM, outreach, settings, cron, auth, GURU KB, and API routes
- No lint, TypeScript, or build was run for this planning task
- No SQL applied, no messages sent, no provider consoles used
