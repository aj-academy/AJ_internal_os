import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { detectIntent } from "./intent";
import { evaluateCuratedIntent, wordErrorRate } from "./evaluation";
import { GURU_EVAL_EXAMPLES } from "./examples";
import { classifySemantically } from "./semanticIntent";
import { resolveRelativeDate } from "./dates";
import { parseStructuredIntent } from "./intentSchema";
import { transcribeVoice } from "./voice";
import { submitCommand, decideCommandAction } from "./engine";
import { getGuruProviderStatus } from "./providers";
import { setCrmSnapshotReaderForTests } from "./crm";
import { setCrmDirectoryReaderForTests } from "./directory";
import { setPublishedKnowledgeReaderForTests } from "./knowledge";
import { createMemoryCommandCentreStore, setCommandCentreStoreForTests } from "./store";
import { saveProviderConfig, setIntegrationConfigMemoryForTests } from "../../integrations/configStore";
import { hydrateIntegrationRuntimeSecrets, resetIntegrationRuntimeSecretsForTests, setAiIntegrationFlagsForTests } from "../../integrations/runtimeSecrets";
import { geminiModelLikelySupportsAudio, pickPreferredGeminiTranscriptionModel } from "../../integrations/ai/models";

beforeEach(() => {
  process.env.AJ_INTEGRATION_SECRETS_KEY = "11".repeat(32);
  delete process.env.GURU_LIVE_PROVIDER_CALLS;
  delete process.env.GEMINI_API_KEY;
  setIntegrationConfigMemoryForTests(true);
  resetIntegrationRuntimeSecretsForTests();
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

describe("GURU multilingual intelligence", () => {
  test("curated evaluation set has at least 300 labelled examples", () => {
    assert.equal(GURU_EVAL_EXAMPLES.length >= 300, true);
  });

  test("offline semantic classifier reaches the curated intent target", () => {
    const report = evaluateCuratedIntent();
    assert.equal(report.total >= 300, true);
    assert.equal(report.intent_accuracy >= 0.95, true, `intent accuracy ${report.intent_accuracy} failures ${JSON.stringify(report.failures.slice(0, 8))}`);
  });

  test("understands the required Tamil and Tanglish business examples", async () => {
    assert.equal((await detectIntent("நாளைக்கு காலை 10 மணிக்கு Priya கிட்ட follow-up பண்ணு.", "admin")).action, "follow_up_reminder");
    assert.equal((await detectIntent("Nethu college visit pannom, avanga 60 students ku proposal kekkuranga.", "admin")).action, "proposal_preparation");
    assert.equal((await detectIntent("Meena ku digital marketing interest irukku, lead create pannu.", "admin")).action, "lead_create");
    assert.equal((await detectIntent("இந்த மாதம் எத்தனை leads convert ஆயிருக்கு?", "admin")).action, "crm_lead_analysis");
    assert.equal((await detectIntent("Actually tomorrow illa, Monday morning reminder podu.", "admin")).action, "follow_up_reminder");
    assert.equal(classifySemantically("Send panna vendam, first draft mattum kaatu.").draft_only, true);
    assert.equal((await detectIntent("Rendu proposal ready pannu, one for MBA and one for BCom.", "admin")).action, "proposal_preparation");
  });

  test("resolves nethu, inniku, and next Monday in Asia/Kolkata", () => {
    const now = new Date("2026-12-31T10:00:00+05:30");
    assert.equal(resolveRelativeDate("nethu visit", now)?.date, "2026-12-30");
    assert.equal(resolveRelativeDate("inniku report", now)?.date, "2026-12-31");
    assert.equal(resolveRelativeDate("next Monday reminder", now)?.date, "2027-01-04");
  });

  test("rejects unstructured or unsafe intent payloads", () => {
    assert.equal(parseStructuredIntent({ kind: "action", action: "drop_table" }), null);
    assert.equal(
      parseStructuredIntent({
        kind: "action",
        goal: "search",
        languages: ["en"],
        action: "lead_search",
        actions: ["lead_search"],
        people: ["Priya"],
        organizations: [],
        contacts: { name: "Priya", phone: null },
        course_or_service: null,
        datetime_text: null,
        amounts: [],
        missing_fields: [],
        crm_references: [],
        proposed_workflow: null,
        requires_approval: false,
        execution_requested: false,
        clarification: null,
        company: "aj",
      })?.action,
      "lead_search",
    );
  });

  test("live AI stays off until both the env flag and Super Admin pilot are enabled", async () => {
    await saveProviderConfig({
      configKey: "gemini",
      publicConfig: { model: "gemini-2.5-flash" },
      secrets: { api_key: "gemini-key" },
      actorId: "super-admin",
    });
    await saveProviderConfig({
      configKey: "ai",
      publicConfig: { default_provider: "gemini", live_ai_pilot_enabled: true },
      secrets: {},
      actorId: "super-admin",
    });
    await hydrateIntegrationRuntimeSecrets();
    assert.equal(getGuruProviderStatus().live_ai_pilot_enabled, true);
    assert.equal(getGuruProviderStatus().live_calls_enabled, false);
    process.env.GURU_LIVE_PROVIDER_CALLS = "true";
    await hydrateIntegrationRuntimeSecrets();
    assert.equal(getGuruProviderStatus().live_calls_enabled, true);
    assert.equal(getGuruProviderStatus("super_admin").live_calls_enabled, true);
    assert.equal(getGuruProviderStatus("admin").live_calls_enabled, false);
    assert.equal(getGuruProviderStatus("employee").live_calls_enabled, false);
    assert.equal(getGuruProviderStatus().live_writes_enabled, false);
  });

  test("disabled parent AI integration blocks live calls even when Gemini and the pilot are ready", async () => {
    await saveProviderConfig({
      configKey: "gemini",
      publicConfig: { model: "gemini-2.5-flash" },
      secrets: { api_key: "gemini-key" },
      actorId: "super-admin",
    });
    await saveProviderConfig({
      configKey: "ai",
      publicConfig: { default_provider: "gemini", live_ai_pilot_enabled: true },
      secrets: {},
      actorId: "super-admin",
    });
    process.env.GURU_LIVE_PROVIDER_CALLS = "true";
    setAiIntegrationFlagsForTests({ enabled: false, paused: false });
    await hydrateIntegrationRuntimeSecrets();
    const status = getGuruProviderStatus("super_admin");
    assert.equal(status.gemini_configured, true);
    assert.equal(status.default_provider, "gemini");
    assert.equal(status.live_ai_pilot_enabled, true);
    assert.equal(status.ai_activation.ai_integration_enabled, false);
    assert.equal(status.ai_activation.gemini_connected, true);
    assert.equal(status.ai_activation.conversation_model_ready, true);
    assert.equal(status.live_calls_enabled, false);
    assert.match(status.live_block_reason ?? "", /AI Providers are disabled/i);
    const transcript = await transcribeVoice({
      audioBase64: Buffer.alloc(1600, 9).toString("base64"),
      actorRole: "super_admin",
    });
    assert.equal(transcript.code, "live_disabled");
    assert.match(transcript.error ?? "", /AI Providers are disabled/i);
    assert.doesNotMatch(transcript.error ?? "", /until the Super Admin pilot is approved/i);
  });

  test("reports the exact missing live AI requirement instead of a generic pilot message", async () => {
    await saveProviderConfig({
      configKey: "gemini",
      publicConfig: { model: "gemini-2.5-flash" },
      secrets: { api_key: "gemini-key" },
      actorId: "super-admin",
    });
    await saveProviderConfig({
      configKey: "ai",
      publicConfig: { default_provider: "gemini", live_ai_pilot_enabled: false },
      secrets: {},
      actorId: "super-admin",
    });
    process.env.GURU_LIVE_PROVIDER_CALLS = "true";
    await hydrateIntegrationRuntimeSecrets();
    const transcript = await transcribeVoice({
      audioBase64: Buffer.alloc(1600, 9).toString("base64"),
      actorRole: "super_admin",
    });
    assert.match(transcript.error ?? "", /live AI pilot is not approved/i);
  });

  test("does not present browser text as a live Gemini transcript", async () => {
    const transcript = await transcribeVoice({
      audioBase64: Buffer.alloc(1600, 9).toString("base64"),
      browserTranscript: "Priya ku lead create pannu",
    });
    assert.equal(transcript.mocked, true);
    assert.notEqual(transcript.provider, "gemini");
  });

  test("approval still records a dry-run and never writes CRM", async () => {
    const submitted = await submitCommand({
      command: "Create a lead for Arun with phone 9876543210",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    const approved = await decideCommandAction({
      actionId: submitted.turn.actions[0].id,
      decision: "approve",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) return;
    assert.equal(approved.turn.executions[0]?.live_writes, false);
    assert.equal(approved.turn.executions[0]?.outbound_communication, false);
  });

  test("prefers audio-capable Gemini Flash models for transcription", () => {
    assert.equal(geminiModelLikelySupportsAudio("gemini-2.5-flash"), true);
    assert.equal(geminiModelLikelySupportsAudio("gemini-embedding-001"), false);
    assert.equal(
      pickPreferredGeminiTranscriptionModel([
        {
          id: "gemini-embedding-001",
          name: "embed",
          listed: true,
          tested: false,
          deprecated: false,
          capabilities: {
            text_generation: "unsupported",
            multilingual_conversation: "unverified",
            audio_input: "unsupported",
            speech_to_text: "unsupported",
            text_to_speech: "unsupported",
            image_document_understanding: "unsupported",
            structured_json: "unverified",
            tool_calling: "unverified",
            context_window: null,
          },
        },
        {
          id: "gemini-2.5-flash",
          name: "flash",
          listed: true,
          tested: false,
          deprecated: false,
          capabilities: {
            text_generation: "supported",
            multilingual_conversation: "unverified",
            audio_input: "unverified",
            speech_to_text: "unverified",
            text_to_speech: "unsupported",
            image_document_understanding: "supported",
            structured_json: "unverified",
            tool_calling: "unverified",
            context_window: null,
          },
        },
      ]),
      "gemini-2.5-flash",
    );
  });

  test("word error rate helper scores exact transcripts as zero", () => {
    assert.equal(wordErrorRate("Priya ku lead create pannu", "Priya ku lead create pannu"), 0);
    assert.equal(wordErrorRate("hello world", "hello") > 0, true);
  });
});
