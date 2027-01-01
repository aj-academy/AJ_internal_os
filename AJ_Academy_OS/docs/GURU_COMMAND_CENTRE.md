# GURU AI Command Centre (AJ only)

Admin conversational workspace at `/admin/guru/command-center`. This phase orchestrates drafts, analysis, and proposed actions. It does **not** rebuild the Knowledge Base, Integrations dashboard, CRM API Gateway, AJ/BB CRM switcher, or n8n workflows.

## Database setup

1. Confirm the target is the AJ project `urgqnaxzeffgwfnlbixv` and that a recent recoverable backup exists.
2. After `schema.sql` and `aj_guru_knowledge_schema.sql`, run **`AJ_Academy_SB/aj_guru_command_centre_schema.sql`**.
3. Then run **`AJ_Academy_SB/aj_guru_command_release_fixes_schema.sql`** for persistent workflow idempotency.
4. Confirm tables exist: `aj_guru_command_sessions`, `aj_guru_command_messages`, `aj_guru_command_actions`, `aj_guru_command_executions`, `aj_guru_workflow_idempotency`.
5. Confirm `aj_guru_command_decide_action` and `aj_guru_claim_workflow_idempotency` are executable only by `service_role`.
6. Do **not** apply this SQL until production migration is explicitly approved.

The script is additive and AJ-only (`brand = 'aj'`). RLS allows **active** `admin` / `super_admin` users to read Command Centre rows. Action and execution writes are limited to the guarded server-side service role. Approval decisions are atomic and idempotent: concurrent approvals cannot create duplicate executions. No BB tables are created.

## Open locally

1. Configure the AJ Supabase keys in `AJ_Academy_OS/.env.local`.
2. `npm run dev`.
3. Sign in as an **active** admin or super-admin.
4. Open **Company Resources → GURU AI – Command Centre**, or go to [http://localhost:3000/admin/guru/command-center](http://localhost:3000/admin/guru/command-center).

## Behaviour

- Conversational chat for admins and employees: typed messages, click-to-record voice, and file attachments. Click the microphone to start, then Finish or Discard. The transcript is editable and is sent only after Send. Tamil, English, Tanglish, Hindi, and mixed sentences are accepted. Browser speech recognition is used first; server-side transcription runs only when live provider calls are approved and the assigned transcription model is verified for audio.
- Structured intent detection maps the request to a registered workflow. Missing names, phones, or dates trigger a clarification. GURU does not invent contact details.
- Capabilities include lead create/search, college visits, counselling updates, follow-up reminders, task assignment, reports, WhatsApp/email drafts, proposals, and registered n8n workflow requests.
- Employees use `/employee/guru` with their own conversation history and assigned CRM records only. They cannot approve consequential actions. Admins continue to use `/admin/guru/command-center`.
- Follow-up replies keep the pending intent and missing fields across Tamil, English, and Tanglish. Approval stays blocked until required fields are validated on the server.
- n8n workflows run only after a successful atomic admin approval. Reject, cancel, duplicate, and conflicting decisions never trigger a workflow.
- OpenAI, Grok, and Gemini adapters are server-side. The selected default provider is used only when that provider is enabled, connected, and `GURU_LIVE_PROVIDER_CALLS=true`. Mock stays mock. A disconnected default is never silently replaced by another paid provider.
- Human approval is required before external communication, CRM modification, or workflow execution.
- After approval, live CRM writes and outbound n8n calls stay off unless later flags are enabled. Duplicate workflow execution is ignored.
- Birthmark Brahma commands fail closed. BB execution remains unavailable until its separate gateway exists. The existing AJ/BB CRM switcher is unchanged.
- Ordinary questions and drafting stay conversational and do not create pending workflow actions unless a registered business command is recognised. Proposed actions appear as inline cards. Technical JSON, routes, and execution logs stay in the administrator details drawer.
- Attachments (PDF, Word, Excel, CSV, images) are validated and parsed on the server for analysis only. They are not imported into CRM and are not stored as public files.
- Command history, action approvals, and execution records are stored in the Command Centre tables. No extra SQL is required for the conversational interface.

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
