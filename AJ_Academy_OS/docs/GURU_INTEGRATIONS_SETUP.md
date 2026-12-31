# GURU AI integration settings (AJ only)

Admin page for provider flags and run history. This phase does **not** connect n8n, Meta, WhatsApp Cloud, email automation, website intake, or AI models.

## Test environment setup

1. Open the **test** Supabase project (not production).
2. After `schema.sql`, run **`AJ_Academy_SB/aj_integrations_schema.sql`**.
3. Confirm tables `aj_integrations` and `aj_integration_runs` exist.
4. Confirm all six providers are `enabled=false`, `paused=false`, `test_mode=true`, `connection_status=not_connected`.
5. Do **not** apply this SQL to production as part of this task.

The script is additive and safe to re-run. It stores no API keys.

## Open locally

1. Configure test Supabase keys in `AJ_Academy_OS/.env.local`.
2. `npm run dev`.
3. Sign in as an **active** admin or super-admin.
4. Open **Integrations** in the admin sidebar, or go to [http://localhost:3000/admin/integrations](http://localhost:3000/admin/integrations).

## Behaviour

- Providers: n8n, Meta Lead Ads, WhatsApp, Email, Website leads, AI providers.
- Enable / disable / pause / resume only update AJ flags.
- Test mode cannot be turned off in this phase.
- Connection status stays **Not connected** until a later connection and health check exist.
- Secrets are not entered on this page and are not returned by the API.
- Existing staff email send and WhatsApp `wa.me` compose are unchanged.

## Recovery (test only)

Stop using `/admin/integrations`, then optionally drop `aj_integration_runs`, `aj_integrations`, and the two `aj_integrations_*` functions listed at the bottom of the SQL file.

## Test verification

Follow [GURU_TEST_VERIFICATION.md](./GURU_TEST_VERIFICATION.md). Confirm the Supabase project is a separate test project before applying SQL. Do not apply this migration to production.
