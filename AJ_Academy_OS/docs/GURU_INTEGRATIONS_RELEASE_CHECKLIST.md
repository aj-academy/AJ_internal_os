# GURU integrations configuration release checklist

This checklist is for `feat/guru-command-centre`. Do **not** apply production SQL, merge, or deploy until the release is explicitly approved.

Live AJ project: `urgqnaxzeffgwfnlbixv`

Keep these disabled throughout:

- `GURU_LIVE_PROVIDER_CALLS`
- `AJ_INTEGRATION_GATEWAY_ENABLED`
- `AJ_INTEGRATION_LIVE_WRITES`
- outbound WhatsApp, email, and n8n workflow execution

Do not rebuild n8n. Do not modify existing business records. Preserve the grouped sidebar and AJ/BB CRM switcher.

## Additive migrations

If Command Centre SQL is not yet in production, apply it first:

1. `AJ_Academy_SB/aj_guru_command_centre_schema.sql`

Then apply:

2. `AJ_Academy_SB/aj_integration_configuration_schema.sql`

The configuration migration:

- expands `aj_integrations.connection_status`
- creates `aj_integration_provider_configs`
- creates `aj_integration_provider_secrets` with no authenticated grants
- does not alter `clients` or other business tables

## Server env

Set `AJ_INTEGRATION_SECRETS_KEY` in the host environment only. Use 64 hex characters or base64 for 32 bytes.

## Read-only pre-check

```sql
select count(*) as clients from public.clients;
select to_regclass('public.aj_integrations') as integrations,
       to_regclass('public.aj_integration_provider_configs') as configs,
       to_regclass('public.aj_integration_provider_secrets') as secrets;
```

## After migration

```sql
select has_table_privilege('authenticated', 'public.aj_integration_provider_secrets', 'SELECT') as auth_secret_select,
       has_table_privilege('authenticated', 'public.aj_integration_provider_configs', 'SELECT') as auth_config_select;
select count(*) as clients from public.clients;
```

Expect secret select false, config select true, and the same client count.

## Deploy

1. Deploy only after the migrations succeed.
2. Sign in as Super Admin and open `/admin/integrations`.
3. Confirm Configure, Save Configuration, Test Connection, Edit Configuration, and Disconnect.
4. Confirm Test Connection does not send messages or run workflows.
5. Confirm Command Centre still labels mock results while live provider calls stay disabled.

## Local verification already completed

- `npm run test:integrations` — 12 passed
- `npm run test:command-centre` — 11 passed
- `npm run test:gateway` — 31 passed
- `npm run test:integrations:sql` — re-runnable on the isolated database; authenticated secret select false; client count unchanged
- `npm run test:command-centre:sql` — approval writes remain service_role only
- `npx tsc --noEmit` and production `npm run build` passed
- Browser login and `/admin/integrations` still need a configured Supabase environment after deploy

## Recovery

Drop only the objects listed at the bottom of `aj_integration_configuration_schema.sql`. Restore the whole database only if CRM data was actually changed.
