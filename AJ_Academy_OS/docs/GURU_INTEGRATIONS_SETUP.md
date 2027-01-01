# GURU AI integration settings (AJ only)

Admin page for provider flags, encrypted configuration, and connection tests. n8n stays hosted separately. This page does not rebuild n8n workflows, send WhatsApp or email, or write CRM rows.

## Database setup

1. Confirm the target is the AJ project `urgqnaxzeffgwfnlbixv` and that a recent recoverable backup exists.
2. After `schema.sql`, run **`AJ_Academy_SB/aj_integrations_schema.sql`**, then **`AJ_Academy_SB/aj_integration_configuration_schema.sql`**, then **`AJ_Academy_SB/aj_ai_provider_models_schema.sql`**.
3. Confirm tables `aj_integrations`, `aj_integration_runs`, `aj_integration_provider_configs`, `aj_integration_provider_secrets`, and `aj_ai_usage_events` exist.
4. Set server-only `AJ_INTEGRATION_SECRETS_KEY` to a 32-byte hex or base64 value. Do not store that key in the database.
5. Do **not** apply this SQL until production migration is explicitly approved.

## Open locally

1. Configure the AJ Supabase keys and `AJ_INTEGRATION_SECRETS_KEY` in `AJ_Academy_OS/.env.local`.
2. `npm run dev`.
3. Sign in as an **active** admin or super-admin.
4. Open **Administration → Integrations**, or go to [http://localhost:3000/admin/integrations](http://localhost:3000/admin/integrations).

## Behaviour

- Providers: n8n, Meta Lead Ads, WhatsApp, Email, Website leads, and AI providers. LinkedIn and Social Media appear as Planned cards only.
- The dashboard shows compact cards with search and filters. Connect or Manage opens a drawer. Configuration forms are not shown on the cards.
- AI providers include Gemini, OpenAI, Grok/xAI, Groq, OpenRouter, Anthropic, DeepSeek, Mistral, NVIDIA NIM, and a custom OpenAI-compatible endpoint. One paid provider is enough. Only the selected provider form is shown.
- Advanced Settings hold model assignments, verification, limits, gateway status, and test mode. Activity History is a separate section.
- Save Configuration, Test Connection, and Disconnect remain available inside each drawer. Super Admin only can change credentials.
- After an API key is saved, Super Admin can fetch the provider's actual model list. Model IDs are not hardcoded.
- Connection tests report API key validity and model-list retrieval separately from text or audio generation. Billable generation tests require confirmation.
- Connection tests call the provider with a read-only or health request unless Super Admin confirms a generation test. They do not send messages, import leads, write CRM rows, or trigger n8n workflows.
- Super Admin only can save, test, or disconnect credentials.
- Stored secrets are encrypted and masked. The browser never receives the original secret.
- Statuses: Not configured, Configured, Connected, Connection failed, Disabled.
- Super Admin can enable or disable the parent **AI Providers** integration from the AI drawer. Enabling sets `aj_integrations` provider `ai` to `enabled=true` and `paused=false` through `PATCH /api/admin/integrations`. This does not rewrite encrypted Gemini credentials, the selected model, the default provider, or pilot settings.
- The AI drawer shows separate statuses for AI integration enabled, Gemini connected, conversation model ready, transcription model ready, and live AI pilot approved.
- Command Centre reads the same stored OpenAI/Grok/Gemini settings. Live conversation and transcription stay off unless the parent AI integration is enabled, Super Admin enables the live AI pilot, and `GURU_LIVE_PROVIDER_CALLS=true`. Mock and disconnected defaults are respected. The pilot does not enable CRM writes, WhatsApp, email, or n8n execution.
- Billable Gemini audio transcription tests require Super Admin confirmation before they run.
- Advanced Settings include the Super Admin live AI pilot flag, usage limits, and an editable GURU vocabulary JSON override.
- The stored n8n signing secret is used only for n8n callback authentication. It does not replace `AJ_INTEGRATION_HMAC_SECRET`, is not accepted as a bearer token on CRM write routes, and does not grant full CRM gateway scopes. Gateway access and live writes stay disabled by default.
- Existing staff email send and WhatsApp `wa.me` compose are unchanged.

## Recovery

Stop using `/admin/integrations`, then optionally drop the objects listed at the bottom of the configuration SQL file. Do not restore the whole production database unless CRM data was actually changed.
