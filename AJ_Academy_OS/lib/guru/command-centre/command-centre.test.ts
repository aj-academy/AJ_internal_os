import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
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
import { resetN8nOutboundForTests } from "../../integrations/n8nOutbound";

function resetEnv() {
  delete process.env.OPENAI_API_KEY;
  delete process.env.GROK_API_KEY;
  delete process.env.XAI_API_KEY;
  delete process.env.GURU_LIVE_PROVIDER_CALLS;
}

beforeEach(() => {
  resetEnv();
  resetN8nOutboundForTests();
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
  test("maps the registered capabilities", () => {
    assert.ok(GURU_CAPABILITY_REGISTRY.length >= 8);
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

  test("concurrent approvals create only one dry-run execution", async () => {
    const submitted = await submitCommand({
      command: "Draft a WhatsApp follow-up for a new website enquiry.",
      actorId: "admin",
    });
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    const actionId = submitted.turn.actions[0].id;

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        decideCommandAction({
          actionId,
          decision: "approve",
          actorId: "admin",
        }),
      ),
    );

    assert.equal(results.every((result) => result.ok), true);
    const turn = results.find((result) => result.ok)?.turn;
    assert.ok(turn);
    assert.equal(turn.executions.length, 1);
    assert.equal(turn.actions[0].status, "executed");
    assert.equal(
      turn.messages.filter((message) => message.role === "system" && /dry-run/i.test(message.content)).length,
      1,
    );
    assert.equal(turn.executions[0].live_writes, false);
    assert.equal(turn.executions[0].outbound_communication, false);
    assert.equal(turn.executions[0].workflow_triggered, false);
  });

  test("repeating the same approval is idempotent", async () => {
    const submitted = await submitCommand({
      command: "Prepare a website lead generation request for this week's counselling campaign.",
      actorId: "admin",
    });
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    const actionId = submitted.turn.actions[0].id;
    const first = await decideCommandAction({ actionId, decision: "approve", actorId: "admin" });
    const second = await decideCommandAction({ actionId, decision: "approve", actorId: "admin" });
    assert.equal(first.ok, true);
    assert.equal(second.ok, true);
    if (!first.ok || !second.ok) return;
    assert.equal(second.turn.executions.length, 1);
    assert.equal(second.turn.actions[0].status, "executed");
  });

  test("a conflicting decision after approval is rejected", async () => {
    const submitted = await submitCommand({
      command: "Draft an email introducing AJ Academy courses to a new lead.",
      actorId: "admin",
    });
    assert.equal(submitted.ok, true);
    if (!submitted.ok) return;
    const actionId = submitted.turn.actions[0].id;
    const approved = await decideCommandAction({ actionId, decision: "approve", actorId: "admin" });
    assert.equal(approved.ok, true);
    const rejected = await decideCommandAction({ actionId, decision: "reject", actorId: "admin" });
    assert.equal(rejected.ok, false);
    if (rejected.ok) return;
    assert.equal(rejected.status, 409);
  });

  test("SQL restricts action and execution writes to service_role", () => {
    const sqlPath = join(dirname(fileURLToPath(import.meta.url)), "../../../../AJ_Academy_SB/aj_guru_command_centre_schema.sql");
    const sql = readFileSync(sqlPath, "utf8");
    assert.match(sql, /grant select on table public\.aj_guru_command_actions to authenticated;/);
    assert.match(sql, /grant select on table public\.aj_guru_command_executions to authenticated;/);
    assert.doesNotMatch(sql, /grant select, insert, update on table public\.aj_guru_command_actions to authenticated;/);
    assert.match(sql, /revoke all on function public\.aj_guru_command_decide_action\(uuid, text, uuid, jsonb\) from public, anon, authenticated;/);
    assert.match(sql, /grant execute on function public\.aj_guru_command_decide_action\(uuid, text, uuid, jsonb\) to service_role;/);
    assert.match(sql, /aj_guru_command_executions_action_id_key unique \(action_id\)/);
    assert.match(sql, /for update;/);
  });
});
