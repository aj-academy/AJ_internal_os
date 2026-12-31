# GURU AI Command Centre release candidate

This checklist is for `feat/guru-command-centre`. Do **not** apply production SQL, merge, or deploy until the release is explicitly approved.

Live AJ project: `urgqnaxzeffgwfnlbixv`  
Live app: `https://aj-internal-os.vercel.app`

Keep these disabled throughout:

- AI provider calls (`GURU_LIVE_PROVIDER_CALLS` unset)
- CRM writes (`AJ_INTEGRATION_LIVE_WRITES` unset)
- External communications and outbound automation
- n8n workflow execution
- Birthmark Brahma Command Centre execution

Do not rebuild n8n. Do not modify existing business records. Preserve the AJ/BB CRM switcher, Knowledge Base, Integration Gateway, and hosted n8n workflows.

## Preconditions

1. Recoverable backup of `urgqnaxzeffgwfnlbixv` is confirmed.
2. The feature branch still contains the existing Knowledge Base, Integrations dashboard, CRM gateway, grouped sidebar, and AJ/BB CRM switcher.
3. Command Centre tests, gateway tests, SQL verification, TypeScript, and the production build have passed.

## Additive migration

Apply only this new file after the Knowledge Base schema already present in production:

**`AJ_Academy_SB/aj_guru_command_centre_schema.sql`**

It creates:

- `aj_guru_command_sessions`
- `aj_guru_command_messages`
- `aj_guru_command_actions`
- `aj_guru_command_executions`
- unique execution per action
- `aj_guru_command_decide_action(uuid, text, uuid, jsonb)` executable only by `service_role`

It does **not** alter `clients`, Knowledge Base rows, integration flags, gateway tables, or BB data.

Re-running the file is safe. It does not rewrite existing Command Centre history.

## Read-only pre-check

```sql
select to_regclass('public.aj_guru_knowledge_entries') as guru_entries,
       to_regclass('public.aj_guru_knowledge_published') as guru_published,
       to_regclass('public.aj_integrations') as integrations,
       to_regclass('public.aj_integration_idempotency') as gateway_idempotency,
       to_regclass('public.clients') as clients,
       to_regclass('public.aj_guru_command_sessions') as command_sessions;
```

Record `select count(*) from public.clients;` before and after the migration. The count must stay the same.

## Apply

1. Confirm the backup.
2. In the SQL Editor, run `AJ_Academy_SB/aj_guru_command_centre_schema.sql`.
3. Confirm:

```sql
select to_regclass('public.aj_guru_command_sessions') as sessions,
       to_regclass('public.aj_guru_command_messages') as messages,
       to_regclass('public.aj_guru_command_actions') as actions,
       to_regclass('public.aj_guru_command_executions') as executions,
       to_regprocedure('public.aj_guru_command_decide_action(uuid,text,uuid,jsonb)') as decide_action;

select has_table_privilege('authenticated', 'public.aj_guru_command_actions', 'INSERT') as auth_action_insert,
       has_table_privilege('authenticated', 'public.aj_guru_command_executions', 'INSERT') as auth_execution_insert,
       has_function_privilege('authenticated', 'public.aj_guru_command_decide_action(uuid,text,uuid,jsonb)', 'EXECUTE') as auth_decide,
       has_function_privilege('service_role', 'public.aj_guru_command_decide_action(uuid,text,uuid,jsonb)', 'EXECUTE') as service_decide;
```

Expect action/execution insert and authenticated decide to be false, and service-role decide to be true.

## Deploy

1. Deploy the release-candidate commit only after the migration succeeds.
2. Keep `GURU_LIVE_PROVIDER_CALLS`, `AJ_INTEGRATION_GATEWAY_ENABLED`, `AJ_INTEGRATION_LIVE_WRITES`, and outbound automation unset.
3. Sign in as an active admin and open `/admin/guru/command-center`.
4. Confirm suggested commands produce mock results, approval is required for WhatsApp/email/workflow actions, and Approve records one dry-run.

## Recovery

Drop only the objects listed at the bottom of `aj_guru_command_centre_schema.sql`. Restore the whole database only if CRM data was actually changed. This migration is not supposed to change existing business records.
