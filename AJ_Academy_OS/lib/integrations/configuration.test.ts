import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, test } from "node:test";
import { testProviderConnection, setConnectionTestFetchForTests } from "./connectionTest";
import { parseConfigWrite } from "./configValidate";
import {
  configurationTableMissingMessage,
  disconnectProviderConfig,
  listProviderConfigs,
  saveProviderConfig,
  setIntegrationConfigMemoryForTests,
} from "./configStore";
import { integrationsTableMissingMessage } from "./records";
import { decryptSecretPayload, encryptSecretPayload, maskSecret } from "./crypto";
import { parsePublicHttpsUrl } from "./ssrf";
import { getGuruProviderStatus } from "../guru/command-centre/providers";
import { hydrateIntegrationRuntimeSecrets, resetIntegrationRuntimeSecretsForTests } from "./runtimeSecrets";
import { getGatewayConfig, setGatewayHmacOverlay } from "./gateway/config";
import { parseConfigWrite as parseAiWrite } from "./configValidate";
import { discoverProviderModels } from "./ai/discovery";
import { setAiFetchForTests } from "./ai/http";
import { runBillableAiTest } from "./ai/connection";
import { transcribeVoice } from "../guru/command-centre/voice";
import { capabilitiesFromProviderMetadata } from "./ai/capabilities";

beforeEach(() => {
  process.env.AJ_INTEGRATION_SECRETS_KEY = "11".repeat(32);
  delete process.env.OPENAI_API_KEY;
  delete process.env.GROK_API_KEY;
  delete process.env.XAI_API_KEY;
  delete process.env.GURU_LIVE_PROVIDER_CALLS;
  delete process.env.AJ_INTEGRATION_HMAC_SECRET;
  setGatewayHmacOverlay("");
  setIntegrationConfigMemoryForTests(true);
  resetIntegrationRuntimeSecretsForTests();
  setConnectionTestFetchForTests(null);
  setAiFetchForTests(null);
});

describe("Integration configuration security", () => {
  test("encrypts secrets and masks them for the browser", () => {
    const blob = encryptSecretPayload({ api_key: "sk-live-secret-value" });
    assert.equal(blob.ciphertext.includes("sk-live-secret-value"), false);
    assert.deepEqual(decryptSecretPayload(blob), { api_key: "sk-live-secret-value" });
    assert.equal(maskSecret("sk-live-secret-value"), "••••alue");
  });

  test("rejects SSRF targets and non-HTTPS URLs", () => {
    assert.equal(parsePublicHttpsUrl("http://example.com").ok, false);
    assert.equal(parsePublicHttpsUrl("https://127.0.0.1/n8n").ok, false);
    assert.equal(parsePublicHttpsUrl("https://192.168.0.10").ok, false);
    assert.equal(parsePublicHttpsUrl("https://localhost/n8n").ok, false);
    assert.equal(parsePublicHttpsUrl("https://n8n.example.com").ok, true);
    assert.equal(parsePublicHttpsUrl("https://user:pass@n8n.example.com").ok, false);
  });

  test("save keeps secrets out of the public config payload", async () => {
    const parsed = parseConfigWrite("openai", { api_key: "sk-test-openai-key", model: "gpt-4o-mini" });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const saved = await saveProviderConfig({
      configKey: "openai",
      publicConfig: parsed.publicConfig,
      secrets: parsed.secrets,
      actorId: "super-admin",
    });
    assert.equal(JSON.stringify(saved).includes("sk-test-openai-key"), false);
    assert.equal(saved.masks.api_key, "••••-key");
    assert.equal(saved.has_secrets, true);
    const listed = await listProviderConfigs();
    assert.equal(JSON.stringify(listed).includes("sk-test-openai-key"), false);
  });

  test("connection tests never perform live execution", async () => {
    await saveProviderConfig({
      configKey: "openai",
      publicConfig: { model: "gpt-4o-mini" },
      secrets: { api_key: "sk-test-openai-key" },
      actorId: "super-admin",
    });
    setConnectionTestFetchForTests(async () => new Response(JSON.stringify({ data: [{ id: "gpt-4o-mini" }] }), { status: 200 }));
    const result = await testProviderConnection("openai");
    assert.equal(result.ok, true);
    assert.equal(result.live_execution, false);
    assert.match(result.message, /not text or audio generation|Model list/i);
  });

  test("n8n connection tests do not trigger workflows", async () => {
    await saveProviderConfig({
      configKey: "n8n",
      publicConfig: { base_url: "https://n8n.example.com" },
      secrets: { api_key: "n8n-api-key" },
      actorId: "super-admin",
    });
    const seen: string[] = [];
    setConnectionTestFetchForTests(async (input) => {
      seen.push(String(input));
      return new Response("ok", { status: 200 });
    });
    const result = await testProviderConnection("n8n");
    assert.equal(result.ok, true);
    assert.equal(result.live_execution, false);
    assert.match(result.message, /No workflow was triggered/i);
    assert.equal(seen.some((url) => /webhook/i.test(url)), false);
  });

  test("failed connection tests record failure without sending", async () => {
    await saveProviderConfig({
      configKey: "whatsapp",
      publicConfig: { phone_number_id: "123" },
      secrets: { access_token: "wa-token-value" },
      actorId: "super-admin",
    });
    setConnectionTestFetchForTests(async () => new Response("nope", { status: 401 }));
    const result = await testProviderConnection("whatsapp");
    assert.equal(result.ok, false);
    assert.equal(result.live_execution, false);
    assert.match(result.message, /No message was sent|failed/i);
  });

  test("Command Centre reads stored AI credentials but live calls stay disabled", async () => {
    await saveProviderConfig({
      configKey: "openai",
      publicConfig: { model: "gpt-4o-mini" },
      secrets: { api_key: "sk-test-openai-key" },
      actorId: "super-admin",
    });
    await hydrateIntegrationRuntimeSecrets();
    const status = getGuruProviderStatus();
    assert.equal(status.openai_configured, true);
    assert.equal(status.live_calls_enabled, false);
    assert.equal(status.active_provider, "mock");
  });

  test("gateway can use the stored n8n signing secret without enabling writes", async () => {
    await saveProviderConfig({
      configKey: "n8n",
      publicConfig: { base_url: "https://n8n.example.com" },
      secrets: { signing_secret: "n8n-signing-secret", api_key: "n8n-api-key" },
      actorId: "super-admin",
    });
    await hydrateIntegrationRuntimeSecrets();
    const { getCachedN8nRuntimeConfig, getCachedN8nSigningSecret } = await import("./runtimeSecrets");
    setGatewayHmacOverlay(getCachedN8nSigningSecret());
    const config = getGatewayConfig();
    assert.equal(config.hmacKey, "");
    assert.equal(config.n8nCallbackHmacKey, "n8n-signing-secret");
    assert.equal(config.liveWrites, false);
    assert.equal(config.enabled, false);
    assert.equal(getCachedN8nRuntimeConfig().baseUrl, "https://n8n.example.com");
  });

  test("disconnect removes stored secrets", async () => {
    await saveProviderConfig({
      configKey: "grok",
      publicConfig: { model: "grok-2-latest" },
      secrets: { api_key: "xai-secret-key" },
      actorId: "super-admin",
    });
    await disconnectProviderConfig("grok", "super-admin");
    const listed = await listProviderConfigs();
    const grok = listed.find((row) => row.config_key === "grok");
    assert.equal(grok?.has_secrets, false);
    assert.equal(grok?.connection_status, "not_configured");
  });

  test("duplicate-key errors are not reported as missing configuration tables", () => {
    const duplicate =
      'duplicate key value violates unique constraint "aj_integration_provider_configs_config_key_key"';
    assert.equal(configurationTableMissingMessage(duplicate), null);
    assert.equal(integrationsTableMissingMessage(duplicate), null);
    assert.match(
      configurationTableMissingMessage(
        "Could not find the table 'public.aj_integration_provider_configs' in the schema cache",
      ) ?? "",
      /configuration tables are missing/i,
    );
  });

  test("saving an existing provider updates the pre-seeded row and default provider", async () => {
    const first = await saveProviderConfig({
      configKey: "openai",
      publicConfig: { model: "gpt-4o-mini" },
      secrets: { api_key: "sk-test-openai-key" },
      actorId: "super-admin",
    });
    assert.equal(first.public_config.model, "gpt-4o-mini");
    const edited = await saveProviderConfig({
      configKey: "openai",
      publicConfig: { model: "gpt-4o" },
      secrets: {},
      actorId: "super-admin",
    });
    assert.equal(edited.public_config.model, "gpt-4o");
    assert.equal(edited.masks.api_key, "••••-key");
    const updated = await saveProviderConfig({
      configKey: "openai",
      publicConfig: { model: "gpt-4.1-mini" },
      secrets: { api_key: "sk-test-openai-updated" },
      actorId: "super-admin",
    });
    assert.equal(updated.public_config.model, "gpt-4.1-mini");
    assert.equal(updated.masks.api_key, "••••ated");
    const ai = await saveProviderConfig({
      configKey: "ai",
      publicConfig: { default_provider: "openai" },
      secrets: {},
      actorId: "super-admin",
    });
    assert.equal(ai.public_config.default_provider, "openai");
    await hydrateIntegrationRuntimeSecrets();
    assert.equal(getGuruProviderStatus().default_provider, "openai");
    assert.equal(getGuruProviderStatus().live_calls_enabled, false);
  });

  test("config and secrets upserts target the unique config_key", () => {
    const source = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "./configStore.ts"),
      "utf8",
    );
    assert.match(source, /from\("aj_integration_provider_configs"\)\.upsert\([\s\S]*\{ onConflict: "config_key" \}/);
    assert.match(source, /from\("aj_integration_provider_secrets"\)\.upsert\([\s\S]*\{ onConflict: "config_key" \}/);
  });

  test("SQL keeps secret rows off authenticated grants", () => {
    const sql = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../../AJ_Academy_SB/aj_integration_configuration_schema.sql"),
      "utf8",
    );
    assert.match(sql, /revoke all on table public\.aj_integration_provider_secrets from anon, authenticated;/);
    assert.match(sql, /grant all on table public\.aj_integration_provider_secrets to service_role;/);
    assert.doesNotMatch(sql, /grant select on table public\.aj_integration_provider_secrets to authenticated;/);
    assert.match(sql, /drop constraint if exists aj_integrations_health_required_when_tested;/);
  });

  test("n8n mapping rejects private webhook URLs", () => {
    const parsed = parseConfigWrite("n8n", {
      base_url: "https://n8n.example.com",
      workflows: [{ key: "website-lead-intake", name: "Website intake", webhook_url: "https://127.0.0.1/hook" }],
    });
    assert.equal(parsed.ok, false);
  });

  test("connection test route cannot execute live workflows or messages", () => {
    const testRoute = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../app/api/admin/integrations/config/test/route.ts"),
      "utf8",
    );
    assert.match(testRoute, /live_execution: false/);
    assert.doesNotMatch(testRoute, /sendWhatsApp|sendEmail|triggerWorkflow/);
  });

  test("accepts newly released model IDs without a hardcoded list", () => {
    const parsed = parseAiWrite("openai", { model: "gpt-newly-released" });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.equal(parsed.publicConfig.model, "gpt-newly-released");
    const custom = parseAiWrite("custom", { base_url: "https://127.0.0.1/v1", api_key: "x" });
    assert.equal(custom.ok, false);
  });

  test("preserves an existing Gemini key when the model is edited", async () => {
    await saveProviderConfig({
      configKey: "gemini",
      publicConfig: { model: "gemini-2.0-flash" },
      secrets: { api_key: "gemini-live-secret" },
      actorId: "super-admin",
    });
    const edited = await saveProviderConfig({
      configKey: "gemini",
      publicConfig: { model: "gemini-discovered-model" },
      secrets: {},
      actorId: "super-admin",
    });
    assert.equal(edited.has_secrets, true);
    assert.equal(edited.masks.api_key, "••••cret");
    assert.equal(JSON.stringify(edited).includes("gemini-live-secret"), false);
  });

  test("discovers paginated provider models and keeps capabilities unverified without metadata", async () => {
    let calls = 0;
    setAiFetchForTests(async (input) => {
      calls += 1;
      const url = String(input);
      if (url.includes("pageToken=page-2")) {
        return new Response(JSON.stringify({ models: [{ name: "models/gemini-page-two", displayName: "Gemini Page Two" }] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          models: [{ name: "models/gemini-page-one", displayName: "Gemini Page One", supportedGenerationMethods: ["generateContent"], inputTokenLimit: 128000 }],
          nextPageToken: "page-2",
        }),
        { status: 200 },
      );
    });
    const discovered = await discoverProviderModels({
      provider: "gemini",
      apiKey: "gemini-key",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
    });
    assert.equal(discovered.ok, true);
    if (!discovered.ok) return;
    assert.equal(calls, 2);
    assert.equal(discovered.models.some((model) => model.id === "gemini-page-one" && model.listed), true);
    assert.equal(discovered.models.find((model) => model.id === "gemini-page-one")?.capabilities.text_generation, "supported");
    assert.equal(discovered.models.find((model) => model.id === "gemini-page-two")?.capabilities.audio_input, "unverified");
  });

  test("does not treat a model-list success as generation, and requires confirmation for billable tests", async () => {
    await saveProviderConfig({
      configKey: "openai",
      publicConfig: { model: "gpt-4o-mini" },
      secrets: { api_key: "sk-test-openai-key" },
      actorId: "super-admin",
    });
    const denied = await runBillableAiTest({ provider: "openai", kind: "text_generation", confirmBillable: false });
    assert.equal(denied.ok, false);
    assert.match(denied.message, /Confirm the billable/i);
    const audioDenied = await runBillableAiTest({ provider: "gemini", kind: "audio_transcription", confirmBillable: false });
    assert.equal(audioDenied.ok, false);
    assert.match(audioDenied.message, /Confirm the billable/i);
    const caps = capabilitiesFromProviderMetadata({ id: "plain-model" });
    assert.equal(caps.text_generation, "unverified");
    assert.equal(caps.speech_to_text, "unverified");
  });

  test("does not send audio to a model whose audio capability is unverified", async () => {
    await saveProviderConfig({
      configKey: "gemini",
      publicConfig: { model: "gemini-2.0-flash" },
      secrets: { api_key: "gemini-key" },
      actorId: "super-admin",
    });
    await saveProviderConfig({
      configKey: "ai",
      publicConfig: { default_provider: "gemini" },
      secrets: {},
      actorId: "super-admin",
    });
    process.env.GURU_LIVE_PROVIDER_CALLS = "true";
    await hydrateIntegrationRuntimeSecrets();
    let fetched = false;
    setAiFetchForTests(async () => {
      fetched = true;
      return new Response("{}", { status: 500 });
    });
    const transcript = await transcribeVoice({
      audioBase64: Buffer.from("fake-audio").toString("base64"),
      browserTranscript: "வணக்கம் create lead",
    });
    assert.equal(fetched, false);
    assert.equal(transcript.provider, "browser");
    assert.equal(transcript.fallback, true);
    assert.equal(transcript.text, "வணக்கம் create lead");
  });

  test("maps invalid keys and rate limits without calling them missing tables", async () => {
    await saveProviderConfig({
      configKey: "anthropic",
      publicConfig: { model: "claude-discovered" },
      secrets: { api_key: "bad-key" },
      actorId: "super-admin",
    });
    setConnectionTestFetchForTests(async () => new Response("invalid api key", { status: 401 }));
    const invalid = await testProviderConnection("anthropic");
    assert.equal(invalid.ok, false);
    assert.match(invalid.message, /Invalid API key/i);
    setConnectionTestFetchForTests(async () => new Response("rate limit", { status: 429 }));
    const limited = await testProviderConnection("anthropic");
    assert.equal(limited.ok, false);
    assert.match(limited.message, /Rate limit/i);
  });

  test("AI activation PATCH is Super Admin only and does not rewrite credentials", () => {
    const patchRoute = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../../app/api/admin/integrations/route.ts"), "utf8");
    assert.match(patchRoute, /Super Admin access is required to enable or disable AI providers/);
    assert.match(patchRoute, /record.provider === "ai" && nextEnabled/);
    assert.match(patchRoute, /Provider secrets cannot be saved from this screen/);
    assert.match(patchRoute, /"api_key" in record/);
  });
});
