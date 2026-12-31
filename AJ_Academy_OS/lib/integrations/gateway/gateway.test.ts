import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, test } from "node:test";
import { setLiveDbOverrideForTests } from "./adapters";
import { createFakeLiveDb } from "./adapters/fakeLiveDb";
import { handleGatewayRequest } from "./dispatch";
import { buildCanonicalPayload, sha256Hex, signGatewayPayload } from "./hmac";
import { resetMockStore } from "./mockStore";
import { setLiveStoreProbeForTests } from "./persistRemote";
import { setN8nCallbackHmacKey } from "./config";

const HMAC_KEY = "gateway-test-hmac-key";
const MACHINE_TOKEN = "gateway-test-machine-token";
const ASSIGNEE = "11111111-1111-4111-8111-111111111111";
const STUDENT = "33333333-3333-4333-8333-333333333333";
const INACTIVE = "44444444-4444-4444-8444-444444444444";

function enableGateway() {
  process.env.AJ_INTEGRATION_GATEWAY_ENABLED = "true";
  process.env.AJ_INTEGRATION_HMAC_SECRET = HMAC_KEY;
  process.env.AJ_INTEGRATION_API_TOKEN = MACHINE_TOKEN;
  delete process.env.AJ_INTEGRATION_DATA_MODE;
  delete process.env.AJ_INTEGRATION_LIVE_WRITES;
  delete process.env.AJ_INTEGRATION_CREDENTIALS;
  delete process.env.AJ_N8N_CALLBACK_HMAC_SECRET;
  setLiveDbOverrideForTests(null);
  setLiveStoreProbeForTests(null);
  setN8nCallbackHmacKey("");
}

function disableGateway() {
  delete process.env.AJ_INTEGRATION_GATEWAY_ENABLED;
  delete process.env.AJ_INTEGRATION_HMAC_SECRET;
  delete process.env.AJ_INTEGRATION_API_TOKEN;
  delete process.env.AJ_INTEGRATION_DATA_MODE;
  delete process.env.AJ_INTEGRATION_LIVE_WRITES;
  delete process.env.AJ_INTEGRATION_CREDENTIALS;
  delete process.env.AJ_N8N_CALLBACK_HMAC_SECRET;
  setLiveStoreProbeForTests(null);
  setN8nCallbackHmacKey("");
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
    nonce?: string;
    token?: string;
    hmacKey?: string;
  } = {},
) {
  const method = init.method || "GET";
  const rawBody = method === "GET" ? "" : JSON.stringify(init.body || {});
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = init.nonce || randomUUID();
  const url = new URL(`http://localhost${path}`);
  const headers = new Headers({
    "content-type": "application/json",
    "x-forwarded-for": init.ip || `203.0.113.${Math.floor(Math.random() * 200) + 1}`,
    "x-correlation-id": "corr-test",
  });
  if (init.brand) headers.set("x-aj-brand", init.brand);
  if (init.idempotency) headers.set("idempotency-key", init.idempotency);
  const auth = init.auth ?? "hmac";
  if (auth === "hmac") {
    const canonical = buildCanonicalPayload({
      method,
      path: url.pathname,
      query: url.search,
      timestamp,
      nonce,
      rawBody,
    });
    headers.set("x-aj-timestamp", timestamp);
    headers.set("x-aj-nonce", nonce);
    headers.set("x-aj-signature", signGatewayPayload(init.hmacKey || HMAC_KEY, canonical));
  } else if (auth === "token") {
    headers.set("authorization", `Bearer ${init.token || MACHINE_TOKEN}`);
  }
  return new Request(url, {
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
    assert.equal(result.body.outbound_automation, false);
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
    const result = await handleGatewayRequest(jsonRequest("/api/v1/integrations/leads", { auth: "none" }), {
      type: "leads.list",
    });
    assert.equal(result.status, 401);
  });

  test("rejects Birthmark Brahma brand requests", async () => {
    const result = await handleGatewayRequest(jsonRequest("/api/v1/integrations/leads", { brand: "bb" }), {
      type: "leads.list",
    });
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

    const report = await handleGatewayRequest(jsonRequest("/api/v1/integrations/reports/daily?date=2026-12-31"), {
      type: "reports.daily",
    });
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
    const result = await handleGatewayRequest(jsonRequest("/api/v1/integrations/leads", { auth: "token" }), {
      type: "leads.list",
    });
    assert.equal(result.status, 200);
  });

  test("rate limits repeated gateway calls from one IP", async () => {
    const ip = "198.51.100.20";
    let lastStatus = 200;
    for (let i = 0; i < 61; i += 1) {
      const result = await handleGatewayRequest(jsonRequest("/api/v1/integrations/leads", { ip, auth: "token" }), {
        type: "leads.list",
      });
      lastStatus = result.status;
    }
    assert.equal(lastStatus, 429);
  });
});

describe("CRM integration gateway security", () => {
  beforeEach(() => {
    resetMockStore();
    enableGateway();
  });

  test("rejects a replayed HMAC nonce", async () => {
    const nonce = "nonce-replay-1";
    const first = await handleGatewayRequest(jsonRequest("/api/v1/integrations/leads", { nonce }), {
      type: "leads.list",
    });
    const second = await handleGatewayRequest(jsonRequest("/api/v1/integrations/leads", { nonce }), {
      type: "leads.list",
    });
    assert.equal(first.status, 200);
    assert.equal(second.status, 401);
  });

  test("rejects a signature that omits method and path binding", async () => {
    const request = jsonRequest("/api/v1/integrations/leads");
    const headers = new Headers(request.headers);
    headers.set("x-aj-signature", signGatewayPayload(HMAC_KEY, "v1-legacy"));
    const tampered = new Request(request.url, { method: "GET", headers });
    const result = await handleGatewayRequest(tampered, { type: "leads.list" });
    assert.equal(result.status, 401);
  });

  test("rejects a scoped credential without the required scope", async () => {
    delete process.env.AJ_INTEGRATION_API_TOKEN;
    delete process.env.AJ_INTEGRATION_HMAC_SECRET;
    process.env.AJ_INTEGRATION_CREDENTIALS = JSON.stringify([
      {
        id: "reports-only",
        brand: "aj",
        token_sha256: sha256Hex("reports-token"),
        scopes: ["reports.read"],
        enabled: true,
      },
    ]);
    const result = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", { auth: "token", token: "reports-token" }),
      { type: "leads.list" },
    );
    assert.equal(result.status, 403);
  });

  test("rejects a disabled scoped credential", async () => {
    delete process.env.AJ_INTEGRATION_API_TOKEN;
    delete process.env.AJ_INTEGRATION_HMAC_SECRET;
    process.env.AJ_INTEGRATION_CREDENTIALS = JSON.stringify([
      {
        id: "disabled-n8n",
        brand: "aj",
        token: "disabled-token",
        scopes: ["leads.read"],
        enabled: false,
      },
    ]);
    const result = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", { auth: "token", token: "disabled-token" }),
      { type: "leads.list" },
    );
    assert.equal(result.status, 403);
  });

  test("rejects student or inactive lead assignees", async () => {
    const student = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Asha", phone: "9111111111", assigned_to: STUDENT },
        idempotency: "bad-assignee-1",
      }),
      { type: "leads.create" },
    );
    const inactive = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Asha", phone: "9222222222", assigned_to: INACTIVE },
        idempotency: "bad-assignee-2",
      }),
      { type: "leads.create" },
    );
    assert.equal(student.status, 400);
    assert.equal(inactive.status, 400);
  });

  test("rejects an unknown CRM status", async () => {
    const created = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Asha", phone: "9333333333" },
        idempotency: "status-lead",
      }),
      { type: "leads.create" },
    );
    const patched = await handleGatewayRequest(
      jsonRequest(`/api/v1/integrations/leads/${created.body.client_id}`, {
        method: "PATCH",
        body: { status: "Contacted Yesterday" },
        idempotency: "bad-status",
      }),
      { type: "leads.patch", id: String(created.body.client_id) },
    );
    assert.equal(patched.status, 400);
  });
});

describe("CRM live adapter", () => {
  beforeEach(() => {
    resetMockStore();
    enableGateway();
    process.env.AJ_INTEGRATION_DATA_MODE = "live";
    delete process.env.AJ_INTEGRATION_LIVE_WRITES;
    setLiveStoreProbeForTests(async () => true);
    setLiveDbOverrideForTests(
      createFakeLiveDb({
        people: [{ id: ASSIGNEE, role: "employee", status: "active" }],
        leads: [
          {
            id: "55555555-5555-4555-8555-555555555555",
            lead_name: "Existing",
            phone: "9876500000",
            email: "existing@example.com",
            status: "New",
            source: "Website",
            created_at: "2026-12-31T00:00:00.000Z",
          },
        ],
      }),
    );
  });

  test("reads synthetic live leads and blocks writes by default", async () => {
    const listed = await handleGatewayRequest(jsonRequest("/api/v1/integrations/leads"), { type: "leads.list" });
    assert.equal(listed.status, 200);
    assert.equal((listed.body.leads as unknown[]).length, 1);
    assert.equal(listed.body.mocked, false);

    const created = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Live Lead", phone: "9000000099" },
        idempotency: "live-write-blocked",
      }),
      { type: "leads.create" },
    );
    assert.equal(created.status, 403);
  });

  test("writes to the fake live adapter only when live writes are enabled", async () => {
    process.env.AJ_INTEGRATION_LIVE_WRITES = "true";
    setLiveStoreProbeForTests(async () => true);
    const db = createFakeLiveDb({
      people: [{ id: ASSIGNEE, role: "employee", status: "active" }],
    });
    setLiveDbOverrideForTests(db);
    const created = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Live Lead", phone: "9000000099", assigned_to: ASSIGNEE },
        idempotency: "live-write-on",
      }),
      { type: "leads.create" },
    );
    assert.equal(created.status, 201);
    assert.equal(created.body.mocked, false);
    assert.equal(db.writes > 0, true);
  });
});

describe("n8n website lead intake contract", () => {
  beforeEach(() => {
    resetMockStore();
    enableGateway();
  });

  test("runs the synthetic website intake callback contract", async () => {
    const intake = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/n8n/callback", {
        method: "POST",
        body: {
          action: "lead.intake",
          payload: {
            lead_name: "Synthetic Website Lead",
            phone: "9000000101",
            email: "synthetic.lead@example.com",
            source: "Website",
            notes: "Contract test only",
          },
        },
        idempotency: "n8n:website:intake:synthetic-1",
      }),
      { type: "n8n.callback" },
    );
    assert.equal(intake.status, 201);
    const leadId = String(intake.body.client_id);

    const followup = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/n8n/callback", {
        method: "POST",
        body: {
          action: "lead.create_followup",
          payload: { lead_id: leadId, follow_up_date: "2026-12-31", follow_up_type: "Call" },
        },
        idempotency: "n8n:website:followup:synthetic-1",
      }),
      { type: "n8n.callback" },
    );
    assert.equal(followup.status, 201);

    const activity = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/n8n/callback", {
        method: "POST",
        body: {
          action: "lead.add_activity",
          payload: {
            lead_id: leadId,
            channel: "note",
            direction: "internal",
            notes: "n8n recorded intake. No outbound message.",
          },
        },
        idempotency: "n8n:website:activity:synthetic-1",
      }),
      { type: "n8n.callback" },
    );
    assert.equal(activity.status, 201);
    assert.equal(activity.body.sent, false);

    const report = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/n8n/callback", {
        method: "POST",
        body: { action: "report.daily", payload: {} },
        idempotency: "n8n:website:report:synthetic-1",
      }),
      { type: "n8n.callback" },
    );
    assert.equal(report.status, 200);
  });

  test("n8n callback credentials cannot use full gateway scopes", async () => {
    const callbackKey = "n8n-callback-only-key";
    delete process.env.AJ_INTEGRATION_HMAC_SECRET;
    setN8nCallbackHmacKey(callbackKey);

    const callback = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/n8n/callback", {
        method: "POST",
        hmacKey: callbackKey,
        body: {
          action: "lead.intake",
          payload: { lead_name: "Callback Lead", phone: "9000000099" },
        },
        idempotency: "n8n-callback-scope-1",
      }),
      { type: "n8n.callback" },
    );
    assert.equal(callback.status, 201);

    const leads = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        hmacKey: callbackKey,
        body: { lead_name: "Blocked Lead", phone: "9000000088" },
        idempotency: "n8n-callback-scope-2",
      }),
      { type: "leads.create" },
    );
    assert.equal(leads.status, 401);
  });

  test("callback-only credentials are rejected as bearer tokens on CRM write routes", async () => {
    const callbackKey = "n8n-callback-only-key";
    process.env.AJ_INTEGRATION_HMAC_SECRET = HMAC_KEY;
    setN8nCallbackHmacKey(callbackKey);

    const bearerWrite = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        auth: "token",
        token: callbackKey,
        body: { lead_name: "Bearer Callback Lead", phone: "9000000077" },
        idempotency: "n8n-callback-bearer-1",
      }),
      { type: "leads.create" },
    );
    assert.equal(bearerWrite.status, 401);

    const bearerFollowup = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads/33333333-3333-4333-8333-333333333333/followups", {
        method: "POST",
        auth: "token",
        token: callbackKey,
        body: { follow_up_date: "2026-12-31", follow_up_type: "Call" },
        idempotency: "n8n-callback-bearer-2",
      }),
      { type: "followups.create", leadId: "33333333-3333-4333-8333-333333333333" },
    );
    assert.equal(bearerFollowup.status, 401);
  });
});
