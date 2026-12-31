import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { setCrmSnapshotReaderForTests } from "./crm";
import {
  commandCentreBootstrap,
  decideCommandAction,
  submitCommand,
} from "./engine";
import { isBirthmarkBrahmaRequest } from "./isolation";
import { publishedKnowledgeSource, setPublishedKnowledgeReaderForTests } from "./knowledge";
import { getGuruProviderStatus } from "./providers";
import { classifyCommand, GURU_CAPABILITY_REGISTRY } from "./registry";
import { createMemoryCommandCentreStore, setCommandCentreStoreForTests } from "./store";

function resetEnv() {
  delete process.env.OPENAI_API_KEY;
  delete process.env.GROK_API_KEY;
  delete process.env.XAI_API_KEY;
  delete process.env.GURU_LIVE_PROVIDER_CALLS;
}

beforeEach(() => {
  resetEnv();
  setCommandCentreStoreForTests(createMemoryCommandCentreStore());
  setPublishedKnowledgeReaderForTests(async () => [
    {
      id: "11111111-1111-4111-8111-111111111111",
      title: "AJ Academy profile",
      category: "company_profile",
      content: "AJ Academy offers career programmes and counselling.",
    },
  ]);
  setCrmSnapshotReaderForTests(async () => ({
    mocked: true,
    leads_total: 4,
    leads_by_status: { New: 2, Contacted: 2 },
    followups_pending: 1,
    source: "mock",
  }));
});

describe("GURU Command Centre", () => {
  test("maps the eight initial capabilities", () => {
    assert.equal(GURU_CAPABILITY_REGISTRY.length, 8);
    assert.equal(classifyCommand("Draft a WhatsApp follow-up").id, "whatsapp_draft");
    assert.equal(classifyCommand("Prepare today's AJ business report.").id, "daily_business_report");
    assert.equal(classifyCommand("Plan this week's social media posts").id, "social_content_planning");
  });

  test("reads only the published Knowledge Base view", () => {
    assert.equal(publishedKnowledgeSource(), "aj_guru_knowledge_published");
  });

  test("keeps provider calls disabled without credentials", async () => {
    const status = getGuruProviderStatus();
    assert.equal(status.live_calls_enabled, false);
    assert.equal(status.active_provider, "mock");
    const result = await submitCommand({
      command: "Analyse current AJ CRM leads by status and source.",
      actorId: "admin",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.turn.mocked, true);
    assert.match(result.turn.messages.at(-1)?.content ?? "", /Mock result/i);
    assert.equal(result.turn.messages.at(-1)?.mocked, true);
  });

  test("requires approval before WhatsApp drafts can execute", async () => {
    const submitted = await submitCommand({
      command: "Draft a WhatsApp follow-up for a new website enquiry.",
      actorId: "admin",
    });
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    const action = submitted.turn.actions[0];
    assert.equal(action.requires_approval, true);
    assert.equal(action.status, "proposed");
    assert.equal(submitted.turn.executions.length, 0);

    const approved = await decideCommandAction({
      actionId: action.id,
      decision: "approve",
      actorId: "admin",
    });
    assert.equal(approved.ok, true);
    if (!approved.ok) return;
    const execution = approved.turn.executions[0];
    assert.equal(execution.mocked, true);
    assert.equal(execution.live_writes, false);
    assert.equal(execution.outbound_communication, false);
    assert.equal(execution.workflow_triggered, false);
    assert.match(String(execution.result.note), /dry-run/i);
  });

  test("records reject and cancel without execution", async () => {
    const rejectedTurn = await submitCommand({
      command: "Draft an email introducing AJ Academy courses to a new lead.",
      actorId: "admin",
    });
    assert.equal(rejectedTurn.ok, true);
    if (!rejectedTurn.ok) return;
    const rejected = await decideCommandAction({
      actionId: rejectedTurn.turn.actions[0].id,
      decision: "reject",
      actorId: "admin",
    });
    assert.equal(rejected.ok, true);
    if (!rejected.ok) return;
    assert.equal(rejected.turn.actions[0].status, "rejected");
    assert.equal(rejected.turn.executions.length, 0);

    const cancelledTurn = await submitCommand({
      command: "Plan follow-ups for new and contacted AJ leads due this week.",
      actorId: "admin",
    });
    assert.equal(cancelledTurn.ok, true);
    if (!cancelledTurn.ok) return;
    const cancelled = await decideCommandAction({
      actionId: cancelledTurn.turn.actions[0].id,
      decision: "cancel",
      actorId: "admin",
    });
    assert.equal(cancelled.ok, true);
    if (!cancelled.ok) return;
    assert.equal(cancelled.turn.actions[0].status, "cancelled");
    assert.equal(cancelled.turn.executions.length, 0);
  });

  test("blocks Birthmark Brahma commands", async () => {
    assert.equal(isBirthmarkBrahmaRequest({ command: "Run Birthmark Brahma lead intake", brand: "aj" }), true);
    assert.equal(isBirthmarkBrahmaRequest({ command: "Analyse AJ leads", brand: "bb" }), true);
    const blocked = await submitCommand({
      command: "Analyse Birthmark Brahma CRM leads",
      actorId: "admin",
    });
    assert.equal(blocked.ok, false);
    if (blocked.ok) return;
    assert.equal(blocked.status, 403);
    assert.match(blocked.error, /unavailable/i);
    assert.equal(commandCentreBootstrap().bb_execution, "unavailable");
  });

  test("completes read-only analysis without approval or CRM writes", async () => {
    const result = await submitCommand({
      command: "Analyse current AJ CRM leads by status and source.",
      actorId: "admin",
    });
    assert.equal(result.ok, true);
    if (!result.ok) return;
    assert.equal(result.turn.actions[0].requires_approval, false);
    assert.equal(result.turn.executions[0].live_writes, false);
    assert.equal(commandCentreBootstrap().live_writes, false);
    assert.equal(commandCentreBootstrap().outbound_communication, false);
    assert.equal(commandCentreBootstrap().workflow_execution, false);
  });
});
