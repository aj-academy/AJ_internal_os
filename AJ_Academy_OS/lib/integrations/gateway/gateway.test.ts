import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { handleGatewayRequest } from "./dispatch";
import { signGatewayPayload } from "./hmac";
import { resetMockStore } from "./mockStore";

const HMAC_KEY = "gateway-test-hmac-key";
const MACHINE_TOKEN = "gateway-test-machine-token";
const ASSIGNEE = "11111111-1111-4111-8111-111111111111";

function enableGateway() {
  process.env.AJ_INTEGRATION_GATEWAY_ENABLED = "true";
  process.env.AJ_INTEGRATION_HMAC_SECRET = HMAC_KEY;
  process.env.AJ_INTEGRATION_API_TOKEN = MACHINE_TOKEN;
}

function disableGateway() {
  delete process.env.AJ_INTEGRATION_GATEWAY_ENABLED;
  delete process.env.AJ_INTEGRATION_HMAC_SECRET;
  delete process.env.AJ_INTEGRATION_API_TOKEN;
}

function jsonRequest(
  path: string,
  init: {
    method?: string;
    body?: Record<string, unknown>;
    ip?: string;
    brand?: string;
    auth?: "hmac" | "token" | "none";
    idempotency?: string;
  } = {},
) {
  const method = init.method || "GET";
  const rawBody = method === "GET" ? "" : JSON.stringify(init.body || {});
  const timestamp = String(Math.floor(Date.now() / 1000));
  const headers = new Headers({
    "content-type": "application/json",
    "x-forwarded-for": init.ip || `203.0.113.${Math.floor(Math.random() * 200) + 1}`,
    "x-correlation-id": "corr-test",
  });
  if (init.brand) headers.set("x-aj-brand", init.brand);
  if (init.idempotency) headers.set("idempotency-key", init.idempotency);
  const auth = init.auth ?? "hmac";
  if (auth === "hmac") {
    headers.set("x-aj-timestamp", timestamp);
    headers.set("x-aj-signature", signGatewayPayload(HMAC_KEY, timestamp, rawBody));
  } else if (auth === "token") {
    headers.set("authorization", `Bearer ${MACHINE_TOKEN}`);
  }
  return new Request(`http://localhost${path}`, {
    method,
    headers,
    body: method === "GET" ? undefined : rawBody,
  });
}

describe("CRM integration gateway", () => {
  beforeEach(() => {
    resetMockStore();
    enableGateway();
  });

  test("health reports disabled-by-default flags when env is unset", async () => {
    disableGateway();
    const result = await handleGatewayRequest(jsonRequest("/api/v1/integrations/health", { auth: "none" }), {
      type: "health",
    });
    assert.equal(result.status, 200);
    assert.equal(result.body.enabled, false);
    assert.equal(result.body.live_writes, false);
    assert.equal(result.body.mode, "mock");
  });

  test("machine routes stay disabled until the gateway flag is on", async () => {
    disableGateway();
    const result = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Asha", phone: "9876543210" },
        idempotency: "lead-disabled",
      }),
      { type: "leads.create" },
    );
    assert.equal(result.status, 503);
    assert.equal(result.body.enabled, false);
  });

  test("rejects missing authentication", async () => {
    const result = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", { auth: "none" }),
      { type: "leads.list" },
    );
    assert.equal(result.status, 401);
  });

  test("rejects Birthmark Brahma brand requests", async () => {
    const result = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", { brand: "bb" }),
      { type: "leads.list" },
    );
    assert.equal(result.status, 403);
  });

  test("creates, retrieves, assigns, and updates a mocked lead", async () => {
    const created = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Asha", phone: "+91 98765 43210", email: "asha@example.com", source: "Website" },
        idempotency: "lead-create-1",
      }),
      { type: "leads.create" },
    );
    assert.equal(created.status, 201);
    assert.equal(created.body.result, "created");
    const leadId = String(created.body.client_id);

    const fetched = await handleGatewayRequest(jsonRequest(`/api/v1/integrations/leads/${leadId}`), {
      type: "leads.get",
      id: leadId,
    });
    assert.equal(fetched.status, 200);

    const patched = await handleGatewayRequest(
      jsonRequest(`/api/v1/integrations/leads/${leadId}`, {
        method: "PATCH",
        body: { assigned_to: ASSIGNEE, status: "Contacted" },
        idempotency: "lead-patch-1",
      }),
      { type: "leads.patch", id: leadId },
    );
    assert.equal(patched.status, 200);
    const lead = patched.body.lead as { assigned_to: string; status: string };
    assert.equal(lead.assigned_to, ASSIGNEE);
    assert.equal(lead.status, "Contacted");
  });

  test("skips duplicate leads by phone", async () => {
    await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Asha", phone: "9876543210" },
        idempotency: "lead-dup-1",
      }),
      { type: "leads.create" },
    );
    const duplicate = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Asha Duplicate", phone: "919876543210" },
        idempotency: "lead-dup-2",
      }),
      { type: "leads.create" },
    );
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.result, "duplicate_skipped");
    assert.equal(duplicate.body.matched_on, "phone");
  });

  test("replays an idempotent write", async () => {
    const first = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Ravi", email: "ravi@example.com" },
        idempotency: "same-key",
      }),
      { type: "leads.create" },
    );
    const second = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Ravi", email: "ravi@example.com" },
        idempotency: "same-key",
      }),
      { type: "leads.create" },
    );
    assert.equal(first.body.client_id, second.body.client_id);
    assert.equal(second.body.replayed, true);
  });

  test("creates follow-ups, tasks, communication activity, and a daily report", async () => {
    const created = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Meera", phone: "9000000001" },
        idempotency: "lead-flow-1",
      }),
      { type: "leads.create" },
    );
    const leadId = String(created.body.client_id);

    const followup = await handleGatewayRequest(
      jsonRequest(`/api/v1/integrations/leads/${leadId}/followups`, {
        method: "POST",
        body: { follow_up_date: "2026-12-31", follow_up_type: "Call", notes: "Call after 5" },
        idempotency: "fu-1",
      }),
      { type: "followups.create", leadId },
    );
    assert.equal(followup.status, 201);

    const task = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/tasks", {
        method: "POST",
        body: { title: "Send brochure", lead_id: leadId, assigned_to: ASSIGNEE, due_date: "2026-12-31" },
        idempotency: "task-1",
      }),
      { type: "tasks.create" },
    );
    assert.equal(task.status, 201);

    const activity = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/activities", {
        method: "POST",
        body: { lead_id: leadId, channel: "whatsapp", direction: "out", notes: "Drafted brochure message" },
        idempotency: "act-1",
      }),
      { type: "activities.create" },
    );
    assert.equal(activity.status, 201);
    assert.equal(activity.body.sent, false);

    const report = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/reports/daily?date=2026-12-31"),
      { type: "reports.daily" },
    );
    assert.equal(report.status, 200);
    const payload = report.body.report as { leads_total: number; mocked: boolean };
    assert.equal(payload.mocked, true);
    assert.equal(payload.leads_total, 1);
  });

  test("accepts n8n callback actions and rejects unknown actions", async () => {
    const accepted = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/n8n/callback", {
        method: "POST",
        body: {
          action: "lead.intake",
          payload: { lead_name: "N8n Lead", phone: "9000000002" },
        },
        idempotency: "n8n-1",
      }),
      { type: "n8n.callback" },
    );
    assert.equal(accepted.status, 201);

    const rejected = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/n8n/callback", {
        method: "POST",
        body: { action: "email.send", payload: {} },
        idempotency: "n8n-2",
      }),
      { type: "n8n.callback" },
    );
    assert.equal(rejected.status, 400);
  });

  test("does not deliver outbound n8n events", async () => {
    const result = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/n8n/events", {
        method: "POST",
        body: { event: "lead.created", data: { client_id: "mock" } },
        idempotency: "evt-1",
      }),
      { type: "n8n.events" },
    );
    assert.equal(result.status, 202);
    assert.equal(result.body.delivered, false);
  });

  test("validates required lead fields", async () => {
    const result = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { phone: "9876543210" },
        idempotency: "invalid-1",
      }),
      { type: "leads.create" },
    );
    assert.equal(result.status, 400);
  });

  test("accepts bearer token authentication", async () => {
    const result = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", { auth: "token" }),
      { type: "leads.list" },
    );
    assert.equal(result.status, 200);
  });

  test("rate limits repeated gateway calls from one IP", async () => {
    const ip = "198.51.100.20";
    let lastStatus = 200;
    for (let i = 0; i < 61; i += 1) {
      const result = await handleGatewayRequest(
        jsonRequest("/api/v1/integrations/leads", { ip, auth: "token" }),
        { type: "leads.list" },
      );
      lastStatus = result.status;
    }
    assert.equal(lastStatus, 429);
  });
});
