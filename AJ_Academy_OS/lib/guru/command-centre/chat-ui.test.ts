import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { summariseGuruAttachment } from "./attachments";
import { validateGuruAttachment } from "./attachmentRules";
import { submitCommand } from "./engine";
import { setCrmSnapshotReaderForTests } from "./crm";
import { setPublishedKnowledgeReaderForTests } from "./knowledge";
import { isConversationalCommand, suggestedCommands } from "./registry";
import { createMemoryCommandCentreStore, setCommandCentreStoreForTests } from "./store";
import {
  createClickToTalkSession,
  isSilentPcm,
  microphoneErrorMessage,
  VOICE_ERROR_MESSAGES,
} from "./voiceUi";
import { transcribeVoice } from "./voice";
import { canApproveConsequentialActions, canUseCapability } from "./permissions";
import { setIntegrationConfigMemoryForTests } from "../../integrations/configStore";
import { resetIntegrationRuntimeSecretsForTests } from "../../integrations/runtimeSecrets";

beforeEach(() => {
  delete process.env.GURU_LIVE_PROVIDER_CALLS;
  setIntegrationConfigMemoryForTests(true);
  resetIntegrationRuntimeSecretsForTests();
  setCommandCentreStoreForTests(createMemoryCommandCentreStore());
  setPublishedKnowledgeReaderForTests(async () => []);
  setCrmSnapshotReaderForTests(async () => ({
    mocked: true,
    leads_total: 1,
    leads_by_status: { New: 1 },
    followups_pending: 0,
    source: "mock",
  }));
});

describe("GURU conversational UI helpers", () => {
  test("shows at most four suggested commands", () => {
    assert.equal(suggestedCommands().length <= 4, true);
  });

  test("treats ordinary questions as conversation rather than workflow commands", () => {
    assert.equal(isConversationalCommand("What courses does AJ Academy offer?"), true);
    assert.equal(isConversationalCommand("Create a lead for Priya with phone 9876543210"), false);
  });

  test("ordinary conversation does not create a pending approval action", async () => {
    const result = await submitCommand({
      command: "What courses does AJ Academy offer?",
      actorId: "admin",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.turn.actions.length, 0);
    assert.match(result.turn.messages.at(-1)?.content ?? "", /Mock result/i);
  });

  test("attachment analysis does not create a CRM import action", async () => {
    const result = await submitCommand({
      command: "Please summarise this file.",
      actorId: "admin",
      attachmentSummary: "leads.csv (csv, 24 bytes): name,phone Priya,9876543210",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.turn.actions.length, 0);
    assert.match(result.turn.messages[0]?.content ?? "", /Attached: leads.csv/);
  });

  test("click-to-talk session supports finish and discard", () => {
    const session = createClickToTalkSession();
    const token = session.begin();
    assert.equal(session.markRecording(token as number), true);
    assert.equal(session.finish(), true);
    session.reset();
    session.begin();
    session.cancel();
    assert.equal(session.cancelled, true);
    assert.equal(session.phase, "idle");
  });

  test("maps microphone permission and silent audio errors", () => {
    assert.equal(microphoneErrorMessage({ name: "NotAllowedError" }), VOICE_ERROR_MESSAGES.permission_denied);
    assert.equal(microphoneErrorMessage({ name: "NotFoundError" }), VOICE_ERROR_MESSAGES.microphone_unavailable);
    assert.equal(isSilentPcm([0, 0.001, -0.002]), true);
    assert.equal(isSilentPcm([0.4, -0.3]), false);
  });

  test("transcription fallback reports live-disabled instead of a blank failure", async () => {
    const transcript = await transcribeVoice({
      audioBase64: Buffer.alloc(1200, 7).toString("base64"),
      browserTranscript: "",
    });
    assert.equal(transcript.text, "");
    assert.equal(transcript.code, "live_disabled");
    assert.match(transcript.error ?? "", /No default AI provider is selected|Gemini is not connected|conversation model is not ready|live AI pilot is not approved|AI Providers are disabled|GURU_LIVE_PROVIDER_CALLS/i);
    assert.doesNotMatch(transcript.error ?? "", /until the Super Admin pilot is approved/i);
  });

  test("browser transcript is only a labelled fallback when live transcription is off", async () => {
    const transcript = await transcribeVoice({
      audioBase64: Buffer.alloc(1200, 7).toString("base64"),
      browserTranscript: "வணக்கம் create lead for Priya",
      allowBrowserFallback: true,
    });
    assert.equal(transcript.provider, "browser");
    assert.equal(transcript.fallback, true);
    assert.equal(transcript.mocked, true);
    assert.equal(transcript.text, "வணக்கம் create lead for Priya");
    assert.match(transcript.source_label ?? "", /Browser speech recognition fallback/i);
  });

  test("partial browser transcript is not treated as Gemini success", async () => {
    const transcript = await transcribeVoice({
      audioBase64: Buffer.alloc(1200, 7).toString("base64"),
      browserTranscript: "partial browser text",
    });
    assert.notEqual(transcript.provider, "gemini");
    assert.equal(transcript.mocked, true);
  });

  test("rejects unsafe or oversized attachments and accepts csv", async () => {
    assert.equal(validateGuruAttachment({ name: "notes.exe", type: "application/octet-stream", size: 12 }).ok, false);
    assert.equal(validateGuruAttachment({ name: "leads.csv", type: "text/csv", size: 9_000_000 }).ok, false);
    const summary = await summariseGuruAttachment({
      name: "leads.csv",
      type: "text/csv",
      size: 24,
      buffer: Buffer.from("name,phone\nPriya,9876543210\n"),
    });
    assert.equal(summary.kind, "csv");
    assert.match(summary.text, /Priya/);
  });

  test("employees cannot approve consequential actions", () => {
    assert.equal(canApproveConsequentialActions("employee"), false);
    assert.equal(canUseCapability("employee", "n8n_workflow_request"), false);
    assert.equal(canUseCapability("employee", "lead_create"), true);
  });
});
