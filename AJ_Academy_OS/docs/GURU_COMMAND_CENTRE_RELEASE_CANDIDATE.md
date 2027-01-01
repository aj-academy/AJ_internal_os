# GURU AI Command Centre release candidate

This checklist is for `feat/guru-command-centre`. Do **not** apply production SQL, merge, or deploy until the release is explicitly approved.

Live AJ project: `urgqnaxzeffgwfnlbixv`  
Live app: `https://aj-internal-os.vercel.app`

Keep these disabled throughout:

- AI provider calls (`GURU_LIVE_PROVIDER_CALLS` unset)
- CRM writes (`AJ_INTEGRATION_LIVE_WRITES` unset)
- External communications and outbound automation
- n8n workflow execution (`AJ_INTEGRATION_OUTBOUND_AUTOMATION` unset)
- Birthmark Brahma Command Centre execution

Do not rebuild n8n. Do not modify existing business records. Preserve the AJ/BB CRM switcher, Knowledge Base, Integration Gateway, and hosted n8n workflows.

## Preconditions

1. Recoverable backup of `urgqnaxzeffgwfnlbixv` is confirmed.
2. The feature branch still contains the existing Knowledge Base, Integrations dashboard, CRM gateway, grouped sidebar, and AJ/BB CRM switcher.
3. Command Centre tests, gateway tests, SQL verification, TypeScript, and the production build have passed.

## Additive migrations

If Command Centre SQL is not yet in production, apply it first:

1. **`AJ_Academy_SB/aj_guru_command_centre_schema.sql`**
2. **`AJ_Academy_SB/aj_guru_command_release_fixes_schema.sql`**

If Command Centre SQL is already present, apply only the release-fixes file.

The first file creates:

- `aj_guru_command_sessions`
- `aj_guru_command_messages`
- `aj_guru_command_actions`
- `aj_guru_command_executions`
- unique execution per action
- `aj_guru_command_decide_action(uuid, text, uuid, jsonb)` executable only by `service_role`

The release-fixes file creates:

- `aj_guru_workflow_idempotency`
- `aj_guru_claim_workflow_idempotency(text, text, uuid)`
- `aj_guru_complete_workflow_idempotency(text, text, boolean, jsonb)`

Both files are additive, re-runnable, and AJ-only. They do **not** alter `clients`, Knowledge Base rows, integration flags, gateway tables, or BB data.

## Read-only pre-check

```sql
select to_regclass('public.aj_guru_knowledge_entries') as guru_entries,
       to_regclass('public.aj_guru_knowledge_published') as guru_published,
       to_regclass('public.aj_integrations') as integrations,
       to_regclass('public.aj_integration_idempotency') as gateway_idempotency,
       to_regclass('public.clients') as clients,
       to_regclass('public.aj_guru_command_sessions') as command_sessions,
       to_regclass('public.aj_guru_workflow_idempotency') as workflow_idempotency;
```

Record `select count(*) from public.clients;` before and after the migration. The count must stay the same.

## Apply

1. Confirm the backup.
2. In the SQL Editor, run `AJ_Academy_SB/aj_guru_command_centre_schema.sql` if those tables are missing.
3. Run `AJ_Academy_SB/aj_guru_command_release_fixes_schema.sql`.
4. If integration configuration is not yet in production, also run `AJ_Academy_SB/aj_integration_configuration_schema.sql`.
5. Confirm:

```sql
select to_regclass('public.aj_guru_command_sessions') as sessions,
       to_regclass('public.aj_guru_command_messages') as messages,
       to_regclass('public.aj_guru_command_actions') as actions,
       to_regclass('public.aj_guru_command_executions') as executions,
       to_regclass('public.aj_guru_workflow_idempotency') as workflow_idempotency,
       to_regprocedure('public.aj_guru_command_decide_action(uuid,text,uuid,jsonb)') as decide_action,
       to_regprocedure('public.aj_guru_claim_workflow_idempotency(text,text,uuid)') as claim_workflow;

select has_table_privilege('authenticated', 'public.aj_guru_command_actions', 'INSERT') as auth_action_insert,
       has_table_privilege('authenticated', 'public.aj_guru_command_executions', 'INSERT') as auth_execution_insert,
       has_table_privilege('authenticated', 'public.aj_guru_workflow_idempotency', 'SELECT') as auth_workflow_select,
       has_function_privilege('authenticated', 'public.aj_guru_command_decide_action(uuid,text,uuid,jsonb)', 'EXECUTE') as auth_decide,
       has_function_privilege('service_role', 'public.aj_guru_command_decide_action(uuid,text,uuid,jsonb)', 'EXECUTE') as service_decide,
       has_function_privilege('authenticated', 'public.aj_guru_claim_workflow_idempotency(text,text,uuid)', 'EXECUTE') as auth_claim,
       has_function_privilege('service_role', 'public.aj_guru_claim_workflow_idempotency(text,text,uuid)', 'EXECUTE') as service_claim;
```

Expect authenticated action/execution insert, workflow select, decide, and claim to be false. Expect service-role decide and claim to be true.

## Production deployment

Do this only after explicit release approval.

1. Confirm a recoverable backup of `urgqnaxzeffgwfnlbixv`.
2. Apply the additive SQL in the order above. Do not edit `clients` or other business tables.
3. Deploy the release-candidate commit from `feat/guru-command-centre`. Do not merge unless separately approved.
4. Set host env only:
   - `AJ_INTEGRATION_SECRETS_KEY` if stored provider secrets are used
   - keep `GURU_LIVE_PROVIDER_CALLS`, `AJ_INTEGRATION_GATEWAY_ENABLED`, `AJ_INTEGRATION_LIVE_WRITES`, and `AJ_INTEGRATION_OUTBOUND_AUTOMATION` unset
   - keep `AJ_INTEGRATION_HMAC_SECRET` as the full gateway credential; the n8n signing secret is callback-only and is not accepted as a bearer token on CRM write routes
5. Sign in as an active admin and open `/admin/guru/command-center`.
6. Sign in as an employee and open `/employee/guru`.
7. Confirm:
   - suggested commands produce mock results
   - WhatsApp/email/workflow actions require approval
   - Approve records one dry-run and does not trigger n8n while outbound automation is off
   - Reject, cancel, duplicate approve, and a conflicting decision do not trigger a workflow
   - incomplete lead commands cannot be approved until name and phone are supplied
   - Tamil, English, and Tanglish follow-ups keep the pending intent
   - employees see only their assigned CRM records and their own conversation history
   - click the microphone to start, then Finish or Discard; the transcript is editable and is sent only after Send
   - microphone permission denial shows an error and does not keep the mic open
   - Play reply uses Tamil, Hindi, or English speech language from the reply text
8. Re-check `select count(*) from public.clients;` and confirm it is unchanged.

## Recovery

Drop only the objects listed at the bottom of `aj_guru_command_release_fixes_schema.sql` and `aj_guru_command_centre_schema.sql`. Restore the whole database only if CRM data was actually changed. These migrations are not supposed to change existing business records.
