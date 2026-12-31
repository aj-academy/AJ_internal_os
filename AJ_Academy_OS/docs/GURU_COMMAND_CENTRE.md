# GURU AI Command Centre (AJ only)

Admin conversational workspace at `/admin/guru/command-center`. This phase orchestrates drafts, analysis, and proposed actions. It does **not** rebuild the Knowledge Base, Integrations dashboard, CRM API Gateway, AJ/BB CRM switcher, or n8n workflows.

## Database setup

1. Confirm the target is the AJ project `urgqnaxzeffgwfnlbixv` and that a recent recoverable backup exists.
2. After `schema.sql` and `aj_guru_knowledge_schema.sql`, run **`AJ_Academy_SB/aj_guru_command_centre_schema.sql`**.
3. Confirm tables exist: `aj_guru_command_sessions`, `aj_guru_command_messages`, `aj_guru_command_actions`, `aj_guru_command_executions`.
4. Confirm `aj_guru_command_decide_action` is executable only by `service_role`.
5. Do **not** apply this SQL until production migration is explicitly approved.

The script is additive and AJ-only (`brand = 'aj'`). RLS allows **active** `admin` / `super_admin` users to read Command Centre rows. Action and execution writes are limited to the guarded server-side service role. Approval decisions are atomic and idempotent: concurrent approvals cannot create duplicate executions. No BB tables are created.

## Open locally

1. Configure the AJ Supabase keys in `AJ_Academy_OS/.env.local`.
2. `npm run dev`.
3. Sign in as an **active** admin or super-admin.
4. Open **Company Resources → GURU AI – Command Centre**, or go to [http://localhost:3000/admin/guru/command-center](http://localhost:3000/admin/guru/command-center).

## Behaviour

- Capabilities: lead generation, CRM lead analysis, follow-up planning, WhatsApp drafting, email drafting, proposal preparation, daily business reports, and social media content planning.
- A capability registry maps those commands to existing CRM APIs and separately hosted n8n workflow names. n8n is not rebuilt or triggered here.
- Approved company information is read from **`public.aj_guru_knowledge_published` only**.
- OpenAI and Grok adapters are server-side. Provider calls stay disabled until credentials are configured **and** `GURU_LIVE_PROVIDER_CALLS=true`. Simulated answers are labelled **Mock result**.
- Human approval is required before external communication, CRM modification, or workflow execution.
- After approval, this phase still records a dry-run. No WhatsApp, email, social post, CRM write, or n8n workflow is executed.
- Birthmark Brahma commands fail closed. BB execution remains unavailable until its separate gateway exists. The existing AJ/BB CRM switcher is unchanged.
- Command history, action approvals, and execution records are stored in the Command Centre tables.

## Environment

Keep these server-only if you later enable providers:

- `OPENAI_API_KEY` / `OPENAI_MODEL`
- `GROK_API_KEY` or `XAI_API_KEY` / `GROK_MODEL`
- `GURU_LIVE_PROVIDER_CALLS=true` only after credentials are configured and live provider calls are approved

Do not put provider keys in browser code. Do not set `GURU_LIVE_PROVIDER_CALLS` for this release candidate.

## Verification

```bash
npm run test:command-centre
npm run test:gateway
npm run test:command-centre:sql
```

Keep integrations disabled. Do not send messages or enable live CRM writes.

Release-candidate checklist: [GURU_COMMAND_CENTRE_RELEASE_CANDIDATE.md](./GURU_COMMAND_CENTRE_RELEASE_CANDIDATE.md).
