import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, test } from "node:test";
import { setLiveDbOverrideForTests } from "./adapters";
import { createFakeLiveDb } from "./adapters/fakeLiveDb";
import { handleGatewayRequest } from "./dispatch";
import { buildCanonicalPayload, sha256Hex, signGatewayPayload } from "./hmac";
import { resetMockStore } from "./mockStore";
import { setLiveStoreProbeForTests } from "./persistRemote";

const HMAC_KEY = "gateway-test-hmac-key";
const MACHINE_TOKEN = "gateway-test-machine-token";
const ASSIGNEE = "11111111-1111-4111-8111-111111111111";

function enableGateway() {
  process.env.AJ_INTEGRATION_GATEWAY_ENABLED = "true";
  process.env.AJ_INTEGRATION_HMAC_SECRET = HMAC_KEY;
  process.env.AJ_INTEGRATION_API_TOKEN = MACHINE_TOKEN;
  delete process.env.AJ_INTEGRATION_DATA_MODE;
  delete process.env.AJ_INTEGRATION_LIVE_WRITES;
  delete process.env.AJ_INTEGRATION_CREDENTIALS;
  delete process.env.AJ_INTEGRATION_PERSIST;
  setLiveDbOverrideForTests(null);
  setLiveStoreProbeForTests(null);
}

function jsonRequest(
  path: string,
  init: {
    method?: string;
    body?: Record<string, unknown>;
    ip?: string;
    auth?: "hmac" | "token";
    idempotency?: string;
    nonce?: string;
    token?: string;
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
  });
  if (init.idempotency) headers.set("idempotency-key", init.idempotency);
  if ((init.auth ?? "hmac") === "hmac") {
    headers.set("x-aj-timestamp", timestamp);
    headers.set("x-aj-nonce", nonce);
    headers.set(
      "x-aj-signature",
      signGatewayPayload(
        HMAC_KEY,
        buildCanonicalPayload({
          method,
          path: url.pathname,
          query: url.search,
          timestamp,
          nonce,
          rawBody,
        }),
      ),
    );
  } else {
    headers.set("authorization", `Bearer ${init.token || MACHINE_TOKEN}`);
  }
  return new Request(url, { method, headers, body: method === "GET" ? undefined : rawBody });
}

function seedLeads(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    lead_name: `Lead ${index}`,
    phone: `9${String(100000000 + index).slice(-9)}`,
    email: `lead${index}@example.com`,
    status: "New",
    source: "Website",
    created_at: "2026-12-31T00:00:00.000Z",
  }));
}

describe("gateway readiness", () => {
  beforeEach(() => {
    resetMockStore();
    enableGateway();
  });

  test("live mode fails closed when persistent security storage is unavailable", async () => {
    process.env.AJ_INTEGRATION_DATA_MODE = "live";
    setLiveDbOverrideForTests(createFakeLiveDb());
    const result = await handleGatewayRequest(jsonRequest("/api/v1/integrations/leads"), { type: "leads.list" });
    assert.equal(result.status, 503);
    assert.match(String(result.body.error), /storage is unavailable/i);
  });

  test("finds a duplicate beyond the old 500-row window", async () => {
    process.env.AJ_INTEGRATION_DATA_MODE = "live";
    setLiveStoreProbeForTests(async () => true);
    const leads = seedLeads(520);
    leads[519] = { ...leads[519], phone: "9888877777", email: "late@example.com" };
    setLiveDbOverrideForTests(createFakeLiveDb({ leads, people: [{ id: ASSIGNEE, role: "employee", status: "active" }] }));
    process.env.AJ_INTEGRATION_LIVE_WRITES = "true";
    const duplicate = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Late Duplicate", phone: "9888877777" },
        idempotency: "dup-after-500",
      }),
      { type: "leads.create" },
    );
    assert.equal(duplicate.status, 200);
    assert.equal(duplicate.body.result, "duplicate_skipped");
  });

  test("daily report counts more than 500 live leads", async () => {
    process.env.AJ_INTEGRATION_DATA_MODE = "live";
    setLiveStoreProbeForTests(async () => true);
    setLiveDbOverrideForTests(createFakeLiveDb({ leads: seedLeads(520) }));
    const report = await handleGatewayRequest(jsonRequest("/api/v1/integrations/reports/daily?date=2026-12-31"), {
      type: "reports.daily",
    });
    assert.equal(report.status, 200);
    assert.equal((report.body.report as { leads_total: number }).leads_total, 520);
  });

  test("concurrent identical writes claim idempotency once", async () => {
    const body = { lead_name: "Concurrent", phone: "9000000202" };
    const [first, second] = await Promise.all([
      handleGatewayRequest(
        jsonRequest("/api/v1/integrations/leads", { method: "POST", body, idempotency: "concurrent-1", auth: "token" }),
        { type: "leads.create" },
      ),
      handleGatewayRequest(
        jsonRequest("/api/v1/integrations/leads", { method: "POST", body, idempotency: "concurrent-1", auth: "token" }),
        { type: "leads.create" },
      ),
    ]);
    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [201, 409]);
  });

  test("concurrent nonce reuse is rejected", async () => {
    const nonce = "shared-nonce-1";
    const [first, second] = await Promise.all([
      handleGatewayRequest(jsonRequest("/api/v1/integrations/leads", { nonce }), { type: "leads.list" }),
      handleGatewayRequest(jsonRequest("/api/v1/integrations/leads", { nonce }), { type: "leads.list" }),
    ]);
    const statuses = [first.status, second.status].sort();
    assert.deepEqual(statuses, [200, 401]);
  });

  test("mock and live idempotency records stay separate", async () => {
    const created = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Mock Lead", phone: "9000000303" },
        idempotency: "shared-mode-key",
      }),
      { type: "leads.create" },
    );
    assert.equal(created.status, 201);

    process.env.AJ_INTEGRATION_DATA_MODE = "live";
    process.env.AJ_INTEGRATION_LIVE_WRITES = "true";
    setLiveStoreProbeForTests(async () => true);
    setLiveDbOverrideForTests(createFakeLiveDb({ people: [{ id: ASSIGNEE, role: "employee", status: "active" }] }));
    const live = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads", {
        method: "POST",
        body: { lead_name: "Live Lead", phone: "9000000303" },
        idempotency: "shared-mode-key",
      }),
      { type: "leads.create" },
    );
    assert.equal(live.status, 201);
    assert.equal(live.body.replayed, undefined);
    assert.equal(live.body.mocked, false);
  });

  test("n8n callback requires the inner action scope", async () => {
    delete process.env.AJ_INTEGRATION_API_TOKEN;
    delete process.env.AJ_INTEGRATION_HMAC_SECRET;
    process.env.AJ_INTEGRATION_CREDENTIALS = JSON.stringify([
      {
        id: "n8n-only",
        brand: "aj",
        token_sha256: sha256Hex("n8n-only-token"),
        scopes: ["n8n.callback"],
        enabled: true,
      },
    ]);
    const result = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/n8n/callback", {
        method: "POST",
        auth: "token",
        token: "n8n-only-token",
        body: { action: "lead.intake", payload: { lead_name: "Asha", phone: "9000000404" } },
        idempotency: "n8n-scope-1",
      }),
      { type: "n8n.callback" },
    );
    assert.equal(result.status, 403);
  });

  test("rolls back a follow-up when a later step fails", async () => {
    process.env.AJ_INTEGRATION_DATA_MODE = "live";
    process.env.AJ_INTEGRATION_LIVE_WRITES = "true";
    setLiveStoreProbeForTests(async () => true);
    const db = createFakeLiveDb({
      people: [{ id: ASSIGNEE, role: "employee", status: "active" }],
      leads: [
        {
          id: "55555555-5555-4555-8555-555555555555",
          lead_name: "Existing",
          phone: "9876500000",
          status: "New",
          source: "Website",
        },
      ],
    });
    db.failFollowupAfterInsert = true;
    setLiveDbOverrideForTests(db);
    const result = await handleGatewayRequest(
      jsonRequest("/api/v1/integrations/leads/55555555-5555-4555-8555-555555555555/followups", {
        method: "POST",
        body: { follow_up_date: "2026-12-31", follow_up_type: "Call", notes: "rollback" },
        idempotency: "followup-rollback",
      }),
      { type: "followups.create", leadId: "55555555-5555-4555-8555-555555555555" },
    );
    assert.equal(result.status, 500);
    assert.equal((await db.listFollowups("55555555-5555-4555-8555-555555555555")).length, 0);
    assert.equal((await db.listActivities("55555555-5555-4555-8555-555555555555")).length, 0);
  });
});
