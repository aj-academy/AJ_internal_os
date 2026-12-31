# GURU voice assistant and integrations release checklist

This checklist is for `feat/guru-command-centre`. Do **not** apply production SQL, merge, or deploy until the release is explicitly approved.

Live AJ project: `urgqnaxzeffgwfnlbixv`

Keep these disabled throughout:

- `GURU_LIVE_PROVIDER_CALLS`
- `AJ_INTEGRATION_GATEWAY_ENABLED`
- `AJ_INTEGRATION_LIVE_WRITES`
- `AJ_INTEGRATION_OUTBOUND_AUTOMATION`
- outbound WhatsApp, email, and n8n workflow execution

Do not rebuild n8n. Do not modify existing business records. Preserve the grouped sidebar and AJ/BB CRM switcher.

## Additive migrations

If Command Centre SQL is not yet in production, apply it first:

1. `AJ_Academy_SB/aj_guru_command_centre_schema.sql`
2. `AJ_Academy_SB/aj_guru_command_release_fixes_schema.sql`

Then re-run:

3. `AJ_Academy_SB/aj_integration_configuration_schema.sql`

The configuration migration is additive and re-runnable. It now also:

- seeds Google Gemini
- keeps secrets off authenticated grants
- does not alter `clients` or other business tables

The release-fixes migration adds `aj_guru_workflow_idempotency` and service-role claim functions. It does not alter business records. Transcripts are stored as normal command messages after the employee edits and sends them.

## Server env

Set `AJ_INTEGRATION_SECRETS_KEY` in the host environment only. Use 64 hex characters or base64 for 32 bytes.

Optional later, after explicit approval:

- one of Gemini / OpenAI / Grok as the default provider
- `GURU_LIVE_PROVIDER_CALLS=true`
- `AJ_INTEGRATION_OUTBOUND_AUTOMATION=true` only when registered n8n webhooks should run

## Read-only pre-check

```sql
select count(*) as clients from public.clients;
select to_regclass('public.aj_integrations') as integrations,
       to_regclass('public.aj_integration_provider_configs') as configs,
       to_regclass('public.aj_integration_provider_secrets') as secrets;
```

## After migration

```sql
select config_key from public.aj_integration_provider_configs order by config_key;
select has_table_privilege('authenticated', 'public.aj_integration_provider_secrets', 'SELECT') as auth_secret_select,
       has_table_privilege('authenticated', 'public.aj_integration_provider_configs', 'SELECT') as auth_config_select;
select count(*) as clients from public.clients;
```

Expect a `gemini` row, secret select false, config select true, and the same client count.

## Connection

1. Sign in as Super Admin and open `/admin/integrations`.
2. Save one AI provider key and model. Multiple paid providers are not required.
3. Select that provider as the default. Leave default on Mock until live calls are approved.
4. Run Test Connection. Confirm it does not send messages or trigger workflows.
5. For n8n, confirm workflow listing/health succeeds without posting to business webhooks.
6. For SMTP, confirm authentication without sending mail.

## Deploy

1. Deploy only after the migrations succeed.
2. Open `/admin/guru/command-center` and `/employee/guru`.
3. Confirm Hold to talk, editable transcription, Play reply, and Stop speaking.
4. Confirm mixed Tamil/English commands ask for missing details.
5. Confirm employees cannot approve CRM writes or outbound messages.
6. Confirm Command Centre still labels mock results while live provider calls stay disabled.
7. Allow microphone permission on mobile/PWA. Recording starts only on explicit press.

## Recovery

Drop only the objects listed at the bottom of `aj_integration_configuration_schema.sql`. Restore the whole database only if CRM data was actually changed.
