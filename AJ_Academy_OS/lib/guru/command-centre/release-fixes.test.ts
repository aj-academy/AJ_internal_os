import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, test } from "node:test";
import { scopeClientRows, setCrmSnapshotReaderForTests } from "./crm";
import { scopeDirectoryRecords, setCrmDirectoryReaderForTests } from "./directory";
import { detectIntent, validateActionFields } from "./intent";
import {
  decideCommandAction,
  listCommandCentreSessions,
  loadCommandCentreSession,
  submitCommand,
} from "./engine";
import { setPublishedKnowledgeReaderForTests } from "./knowledge";
import { createMemoryCommandCentreStore, setCommandCentreStoreForTests } from "./store";
import { executeRegisteredN8nWorkflow, resetN8nOutboundForTests } from "../../integrations/n8nOutbound";
import { saveProviderConfig, setIntegrationConfigMemoryForTests } from "../../integrations/configStore";
import { resetIntegrationRuntimeSecretsForTests } from "../../integrations/runtimeSecrets";
import {
  createPushToTalkSession,
  playbackLanguage,
  recorderMimeType,
  speechRecognitionLang,
} from "./voiceUi";
import { getGatewayConfig, setN8nCallbackHmacKey } from "../../integrations/gateway/config";
import { findN8nCallbackCredential, N8N_CALLBACK_SCOPES } from "../../integrations/gateway/credentials";

const EMP_A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EMP_B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

beforeEach(() => {
  process.env.AJ_INTEGRATION_SECRETS_KEY = "11".repeat(32);
  delete process.env.GURU_LIVE_PROVIDER_CALLS;
  delete process.env.AJ_INTEGRATION_OUTBOUND_AUTOMATION;
  delete process.env.AJ_INTEGRATION_HMAC_SECRET;
  setIntegrationConfigMemoryForTests(true);
  resetIntegrationRuntimeSecretsForTests();
  resetN8nOutboundForTests();
  setN8nCallbackHmacKey("");
  setCommandCentreStoreForTests(createMemoryCommandCentreStore());
  setPublishedKnowledgeReaderForTests(async () => []);
  setCrmSnapshotReaderForTests(async (actor) => ({
    mocked: true,
    leads_total: actor?.role === "employee" ? 1 : 3,
    leads_by_status: { New: actor?.role === "employee" ? 1 : 3 },
    followups_pending: 0,
    source: "mock",
  }));
  setCrmDirectoryReaderForTests(async () => [
    { id: "11111111-1111-4111-8111-111111111111", name: "Priya Shah", phone: "9876543210", assigned_to: EMP_A },
    { id: "22222222-2222-4222-8222-222222222222", name: "Priya Raman", phone: "9876500000", assigned_to: EMP_B },
    { id: "33333333-3333-4333-8333-333333333333", name: "Arun Kumar", phone: "9876511111", assigned_to: EMP_A },
  ]);
});

describe("GURU release-blocking corrections", () => {
  test("n8n runs only after a successful first approval", async () => {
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
    const submitted = await submitCommand({
      command: "Request the website lead intake workflow.",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    assert.equal(submitted.turn.executions.length, 0);

    const rejectedTurn = await submitCommand({
      command: "Request the website lead intake workflow.",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(rejectedTurn.ok, true);
    if (!rejectedTurn.ok) return;
    const rejected = await decideCommandAction({
      actionId: rejectedTurn.turn.actions[0].id,
      decision: "reject",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(rejected.ok, true);
    if (!rejected.ok) return;
    assert.equal(rejected.turn.executions.length, 0);

    const cancelledTurn = await submitCommand({
      command: "Request the website lead intake workflow.",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(cancelledTurn.ok, true);
    if (!cancelledTurn.ok) return;
    const cancelled = await decideCommandAction({
      actionId: cancelledTurn.turn.actions[0].id,
      decision: "cancel",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(cancelled.ok, true);
    if (!cancelled.ok) return;
    assert.equal(cancelled.turn.executions.length, 0);

    const approved = await decideCommandAction({
      actionId: submitted.turn.actions[0].id,
      decision: "approve",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) return;
    assert.equal(approved.turn.executions.length, 1);
    const n8nResult = approved.turn.executions[0].result.n8n_result as { note?: string; workflow_triggered?: boolean } | null;
    assert.ok(n8nResult);
    assert.equal(n8nResult?.workflow_triggered, false);
    assert.match(String(n8nResult?.note), /disabled|blocked|not in the registered/i);

    const duplicate = await decideCommandAction({
      actionId: submitted.turn.actions[0].id,
      decision: "approve",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(duplicate.ok, true);
    if (!duplicate.ok) return;
    assert.equal(duplicate.turn.executions.length, 1);

    const conflict = await decideCommandAction({
      actionId: submitted.turn.actions[0].id,
      decision: "reject",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(conflict.ok, false);
  });

  test("employees only see assigned CRM records, reports, and conversation history", async () => {
    const scoped = scopeDirectoryRecords(
      [
        { id: "1", name: "Mine", phone: "9876543210", assigned_to: EMP_A },
        { id: "2", name: "Theirs", phone: "9876500000", assigned_to: EMP_B },
      ],
      { id: EMP_A, role: "employee" },
    );
    assert.deepEqual(scoped.map((row) => row.id), ["1"]);
    assert.deepEqual(
      scopeClientRows(
        [
          { assigned_to: EMP_A, status: "New" },
          { assigned_to: EMP_B, status: "New" },
        ],
        { id: EMP_A, role: "employee" },
      ).map((row) => row.assigned_to),
      [EMP_A],
    );

    const search = await detectIntent("Search lead named Priya", "employee", { actor: { id: EMP_A, role: "employee" } });
    assert.equal(search.records.length, 1);
    assert.equal(search.records[0]?.name, "Priya Shah");

    const report = await submitCommand({
      command: "Prepare today's AJ business report.",
      actorId: EMP_A,
      actorRole: "employee",
    });
    assert.equal(report.ok, true);
    if (!report.ok) return;
    const preview = report.turn.actions[0].preview as { crm?: { leads_total?: number } };
    assert.equal(preview.crm?.leads_total ?? (report.turn.messages.at(-1)?.content.includes("Leads: 1") ? 1 : 0), 1);

    const other = await submitCommand({
      command: "Search lead named Arun",
      actorId: EMP_B,
      actorRole: "employee",
    });
    assert.equal(other.ok, true);
    if (!other.ok) return;
    const listed = await listCommandCentreSessions({ id: EMP_A, role: "employee" });
    assert.equal(listed.every((session) => session.created_by === EMP_A), true);
    const hidden = await loadCommandCentreSession(other.turn.session.id, { id: EMP_A, role: "employee" });
    assert.equal(hidden, null);
  });

  test("preserves pending intent across Tamil, English, and Tanglish follow-ups", async () => {
    const first = await submitCommand({
      command: "Create a lead",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(first.ok, true);
    if (!first.ok) return;
    const firstIntent = first.turn.actions[0].preview.intent as { missing_fields: string[]; action: string };
    assert.equal(firstIntent.action, "lead_create");
    assert.ok(firstIntent.missing_fields.includes("name"));
    assert.ok(firstIntent.missing_fields.includes("phone"));

    const named = await submitCommand({
      command: "Meena",
      sessionId: first.turn.session.id,
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(named.ok, true);
    if (!named.ok) return;
    const namedIntent = named.turn.actions[0].preview.intent as { action: string; fields: { name?: string }; missing_fields: string[] };
    assert.equal(namedIntent.action, "lead_create");
    assert.equal(namedIntent.fields.name, "Meena");
    assert.ok(namedIntent.missing_fields.includes("phone"));

    const tamil = await submitCommand({
      command: "Create a lead",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(tamil.ok, true);
    if (!tamil.ok) return;
    const tamilFollow = await submitCommand({
      command: "பெயர் Priya",
      sessionId: tamil.turn.session.id,
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(tamilFollow.ok, true);
    if (!tamilFollow.ok) return;
    const tamilIntent = tamilFollow.turn.actions[0].preview.intent as { action: string; fields: { name?: string } };
    assert.equal(tamilIntent.action, "lead_create");
    assert.equal(tamilIntent.fields.name, "Priya");

    const tanglish = await submitCommand({
      command: "Create a lead for Kavya",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(tanglish.ok, true);
    if (!tanglish.ok) return;
    const phoneFollow = await submitCommand({
      command: "phone 9876543210",
      sessionId: tanglish.turn.session.id,
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(phoneFollow.ok, true);
    if (!phoneFollow.ok) return;
    const filled = phoneFollow.turn.actions[0].preview.intent as {
      action: string;
      fields: { name?: string; phone?: string };
      missing_fields: string[];
    };
    assert.equal(filled.action, "lead_create");
    assert.equal(filled.fields.name, "Kavya");
    assert.equal(filled.fields.phone, "9876543210");
    assert.equal(filled.missing_fields.length, 0);
  });

  test("blocks approval until required fields are validated server-side", async () => {
    const submitted = await submitCommand({
      command: "Create a lead for the counselling campaign",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    const intent = submitted.turn.actions[0].preview.intent as Parameters<typeof validateActionFields>[0];
    assert.equal(validateActionFields(intent).ok, false);
    const blocked = await decideCommandAction({
      actionId: submitted.turn.actions[0].id,
      decision: "approve",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(blocked.ok, false);
    if (blocked.ok) return;
    assert.equal(blocked.status, 409);
    assert.match(blocked.error, /Required fields|validated|missing/i);

    const complete = await submitCommand({
      command: "Create a lead for Meena with phone 9876543210",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(complete.ok, true);
    if (!complete.ok) return;
    const approved = await decideCommandAction({
      actionId: complete.turn.actions[0].id,
      decision: "approve",
      actorId: "admin",
      actorRole: "admin",
    });
    assert.equal(approved.ok, true);
  });

  test("workflow idempotency is persistent and sends validated arguments", async () => {
    const first = await executeRegisteredN8nWorkflow({
      workflowKey: "website-lead-intake",
      payload: {
        action_id: "44444444-4444-4444-8444-444444444444",
        capability: "n8n_workflow_request",
        intent: { fields: { name: "Meena", phone: "9876543210" } },
      },
      idempotencyKey: "persist-key-1",
    });
    const second = await executeRegisteredN8nWorkflow({
      workflowKey: "website-lead-intake",
      payload: { action_id: "44444444-4444-4444-8444-444444444444" },
      idempotencyKey: "persist-key-1",
    });
    assert.equal(first.status, "blocked");
    assert.equal(second.note.includes("Duplicate"), true);
    assert.equal(second.workflow_triggered, false);

    const sql = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), "../../../../AJ_Academy_SB/aj_guru_command_release_fixes_schema.sql"),
      "utf8",
    );
    assert.match(sql, /aj_guru_claim_workflow_idempotency/);
    assert.match(sql, /on conflict \(idempotency_key\) do nothing/);
    assert.match(sql, /grant execute on function public\.aj_guru_claim_workflow_idempotency/);
  });

  test("n8n callback secret does not become the full gateway HMAC", async () => {
    setN8nCallbackHmacKey("stored-n8n-secret");
    const config = getGatewayConfig();
    assert.equal(config.hmacKey, "");
    assert.equal(config.n8nCallbackHmacKey, "stored-n8n-secret");
    const credential = findN8nCallbackCredential();
    assert.ok(credential);
    assert.equal(credential?.scopes.includes("leads.read"), false);
    assert.equal(credential?.scopes.includes("runs.read"), false);
    assert.deepEqual(credential?.scopes, N8N_CALLBACK_SCOPES);
  });

  test("voice session stops after release, cancel, and Tamil or Hindi playback language", () => {
    const session = createPushToTalkSession();
    const token = session.begin();
    assert.equal(typeof token, "number");
    assert.equal(session.markRecording(token as number), true);
    assert.equal(session.release(), true);
    session.finish();
    const next = session.begin();
    session.cancel();
    assert.equal(session.shouldKeep(next as number), false);
    assert.equal(session.cancelled, true);
    assert.equal(playbackLanguage("வணக்கம், lead create பண்ணு"), "ta-IN");
    assert.equal(playbackLanguage("आज की रिपोर्ट"), "hi-IN");
    assert.equal(playbackLanguage("Create a lead"), "en-IN");
    assert.equal(speechRecognitionLang("ta-IN"), "ta-IN");
    assert.equal(recorderMimeType((type) => type === "audio/mp4"), "audio/mp4");
  });
});
