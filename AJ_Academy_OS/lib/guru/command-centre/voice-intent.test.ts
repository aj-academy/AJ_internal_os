import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { setCrmSnapshotReaderForTests } from "./crm";
import { setCrmDirectoryReaderForTests } from "./directory";
import { detectIntent, validateIntentPayload } from "./intent";
import { resolveRelativeDate } from "./dates";
import { canUseCapability } from "./permissions";
import { decideCommandAction, submitCommand } from "./engine";
import { setPublishedKnowledgeReaderForTests } from "./knowledge";
import { createMemoryCommandCentreStore, setCommandCentreStoreForTests } from "./store";
import { transcribeVoice } from "./voice";
import { getGuruProviderStatus } from "./providers";
import { setIntegrationConfigMemoryForTests, saveProviderConfig, disconnectProviderConfig } from "../../integrations/configStore";
import { hydrateIntegrationRuntimeSecrets, resetIntegrationRuntimeSecretsForTests } from "../../integrations/runtimeSecrets";
import { executeRegisteredN8nWorkflow, resetN8nOutboundForTests } from "../../integrations/n8nOutbound";
import { parsePublicHttpsUrl } from "../../integrations/ssrf";

beforeEach(() => {
  process.env.AJ_INTEGRATION_SECRETS_KEY = "11".repeat(32);
  delete process.env.OPENAI_API_KEY;
  delete process.env.GROK_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GURU_LIVE_PROVIDER_CALLS;
  delete process.env.AJ_INTEGRATION_OUTBOUND_AUTOMATION;
  setIntegrationConfigMemoryForTests(true);
  resetIntegrationRuntimeSecretsForTests();
  resetN8nOutboundForTests();
  setCommandCentreStoreForTests(createMemoryCommandCentreStore());
  setPublishedKnowledgeReaderForTests(async () => []);
  setCrmSnapshotReaderForTests(async () => ({
    mocked: true,
    leads_total: 2,
    leads_by_status: { New: 2 },
    followups_pending: 0,
    source: "mock",
  }));
  setCrmDirectoryReaderForTests(async () => [
    { id: "11111111-1111-4111-8111-111111111111", name: "Priya Shah", phone: "9876543210" },
    { id: "22222222-2222-4222-8222-222222222222", name: "Priya Raman", phone: "9876500000" },
  ]);
});

describe("GURU voice and intent", () => {
  test("understands Tamil, English, Tanglish, and mixed commands", async () => {
    assert.equal((await detectIntent("Create a lead for Arun with phone 9876543210", "admin")).action, "lead_create");
    assert.equal((await detectIntent("கல்லூரி visit பதிவு பண்ணு ABC College", "admin")).action, "college_visit_record");
    assert.equal((await detectIntent("Priya ku follow-up reminder naalai set pannu", "admin")).action, "follow_up_reminder");
    assert.equal((await detectIntent("आज की business report तैयार करो", "admin")).action, "daily_business_report");
  });

  test("asks for missing information and does not invent contacts", async () => {
    const intent = await detectIntent("Create a lead for the counselling campaign", "admin");
    assert.equal(intent.action, "lead_create");
    assert.ok(intent.missing_fields.includes("phone") || intent.missing_fields.includes("name"));
    assert.equal(intent.invented_details, false);
    assert.match(intent.clarification ?? "", /will not invent/i);
  });

  test("flags duplicate names instead of guessing", async () => {
    const intent = await detectIntent("Search lead named Priya", "admin");
    assert.equal(intent.records.length, 2);
    assert.match(intent.clarification ?? "", /Several AJ records/i);
  });

  test("resolves relative dates in Asia/Kolkata", () => {
    const resolved = resolveRelativeDate("remind me tomorrow", new Date("2026-12-31T10:00:00+05:30"));
    assert.equal(resolved?.timezone, "Asia/Kolkata");
    assert.equal(resolved?.date, "2027-01-01");
  });

  test("blocks employee access to admin-only proposal workflows", () => {
    assert.equal(canUseCapability("employee", "proposal_preparation"), false);
    assert.equal(canUseCapability("employee", "lead_create"), true);
  });

  test("employees cannot approve consequential actions", async () => {
    const submitted = await submitCommand({
      command: "Create a lead for Meena with phone 9876543210",
      actorId: "emp-1",
      actorRole: "employee",
    });
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    const denied = await decideCommandAction({
      actionId: submitted.turn.actions[0].id,
      decision: "approve",
      actorId: "emp-1",
      actorRole: "employee",
    });
    assert.equal(denied.ok, false);
    if (denied.ok) return;
    assert.equal(denied.status, 403);
  });

  test("rejecting an action does not execute it", async () => {
    const submitted = await submitCommand({
      command: "Draft a WhatsApp follow-up for a new website enquiry.",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    const rejected = await decideCommandAction({
      actionId: submitted.turn.actions[0].id,
      decision: "reject",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(rejected.ok, true);
    if (!rejected.ok) return;
    assert.equal(rejected.turn.actions[0].status, "rejected");
    assert.equal(rejected.turn.executions.length, 0);
  });

  test("duplicate n8n execution is ignored and outbound stays off", async () => {
    await saveProviderConfig({
      configKey: "n8n",
      publicConfig: {
        base_url: "https://n8n.example.com",
        allowed_actions: ["website-lead-intake"],
        workflows: [{ key: "website-lead-intake", name: "Intake", webhook_url: "https://n8n.example.com/webhook/intake" }],
      },
      secrets: { signing_secret: "n8n-signing-secret", api_key: "n8n-api-key" },
      actorId: "super-admin",
    });
    const first = await executeRegisteredN8nWorkflow({
      workflowKey: "website-lead-intake",
      payload: { synthetic: true },
      idempotencyKey: "same-key",
    });
    const second = await executeRegisteredN8nWorkflow({
      workflowKey: "website-lead-intake",
      payload: { synthetic: true },
      idempotencyKey: "same-key",
    });
    assert.equal(first.workflow_triggered, false);
    assert.equal(second.note.includes("Duplicate") || second.workflow_triggered === false, true);
  });

  test("disconnected Gemini is not silently replaced by another provider", async () => {
    await saveProviderConfig({
      configKey: "openai",
      publicConfig: { model: "gpt-4o-mini" },
      secrets: { api_key: "sk-openai" },
      actorId: "super-admin",
    });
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
    await disconnectProviderConfig("gemini", "super-admin");
    process.env.GURU_LIVE_PROVIDER_CALLS = "true";
    await hydrateIntegrationRuntimeSecrets();
    const status = getGuruProviderStatus();
    assert.equal(status.default_provider, "gemini");
    assert.equal(status.live_calls_enabled, false);
    assert.equal(status.active_provider, "mock");
  });

  test("provider failure and incorrect transcription stay editable mock text", async () => {
    const transcript = await transcribeVoice({
      audioBase64: "",
      browserTranscript: "crreate led for priya",
    });
    assert.equal(transcript.mocked, true);
    assert.equal(transcript.fallback, true);
    assert.equal(transcript.text, "crreate led for priya");
  });

  test("rejects arbitrary AI URLs and SQL", () => {
    assert.equal(
      validateIntentPayload({ action: "lead_search", company: "aj", crm_api: "https://evil.example/steal" }),
      null,
    );
    assert.equal(validateIntentPayload({ action: "drop_table", company: "aj" }), null);
  });

  test("keeps AJ and BB isolated and blocks private n8n URLs", async () => {
    const blocked = await submitCommand({
      command: "Update Birthmark Brahma leads",
      actorId: "admin",
      brand: "bb",
    });
    assert.equal(blocked.ok, false);
    assert.equal(parsePublicHttpsUrl("https://127.0.0.1/n8n").ok, false);
  });

  test("n8n workflow failure stays fail-closed when mapping is missing", async () => {
    const result = await executeRegisteredN8nWorkflow({
      workflowKey: "website-lead-intake",
      payload: { synthetic: true },
    });
    assert.equal(result.workflow_triggered, false);
    assert.equal(result.status, "blocked");
  });
});
