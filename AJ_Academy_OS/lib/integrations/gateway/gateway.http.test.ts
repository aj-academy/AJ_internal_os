import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { after, before, beforeEach, describe, test } from "node:test";
import { handleGatewayRequest, type GatewayAction } from "./dispatch";
import { buildCanonicalPayload, signGatewayPayload } from "./hmac";
import { resetMockStore } from "./mockStore";

const HMAC_KEY = "gateway-http-hmac-key";

function actionFor(method: string, pathname: string): GatewayAction | null {
  if (method === "GET" && pathname === "/api/v1/integrations/health") return { type: "health" };
  if (method === "POST" && pathname === "/api/v1/integrations/n8n/callback") return { type: "n8n.callback" };
  if (method === "GET" && pathname.startsWith("/api/v1/integrations/leads/")) {
    return { type: "leads.get", id: pathname.split("/").pop() || "" };
  }
  return null;
}

async function readBody(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8");
}

function signHeaders(method: string, path: string, rawBody: string) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = randomUUID();
  const url = new URL(`http://localhost${path}`);
  return {
    "content-type": "application/json",
    "x-aj-timestamp": timestamp,
    "x-aj-nonce": nonce,
    "x-aj-signature": signGatewayPayload(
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
  };
}

describe("n8n website intake HTTP contract", () => {
  let baseUrl = "";
  let server: ReturnType<typeof createServer>;

  before(async () => {
    server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
      const url = new URL(req.url || "/", "http://localhost");
      const action = actionFor(req.method || "GET", url.pathname);
      if (!action) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }
      const rawBody = req.method === "GET" ? "" : await readBody(req);
      const request = new Request(url, {
        method: req.method,
        headers: req.headers as HeadersInit,
        body: req.method === "GET" ? undefined : rawBody,
      });
      const result = await handleGatewayRequest(request, action);
      res.writeHead(result.status, { "content-type": "application/json", ...(result.headers || {}) });
      res.end(JSON.stringify(result.body));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("HTTP test server did not bind.");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  beforeEach(() => {
    resetMockStore();
    process.env.AJ_INTEGRATION_GATEWAY_ENABLED = "true";
    process.env.AJ_INTEGRATION_HMAC_SECRET = HMAC_KEY;
    delete process.env.AJ_INTEGRATION_DATA_MODE;
    delete process.env.AJ_INTEGRATION_LIVE_WRITES;
  });

  test("runs the external website lead intake workflow over HTTP with synthetic data", async () => {
    const health = await fetch(`${baseUrl}/api/v1/integrations/health`);
    assert.equal(health.status, 200);

    const intakeBody = JSON.stringify({
      action: "lead.intake",
      payload: {
        lead_name: "HTTP Synthetic Lead",
        phone: "9000000505",
        email: "http.synthetic@example.com",
        source: "Website",
        notes: "HTTP contract test only",
      },
    });
    const intake = await fetch(`${baseUrl}/api/v1/integrations/n8n/callback`, {
      method: "POST",
      headers: {
        ...signHeaders("POST", "/api/v1/integrations/n8n/callback", intakeBody),
        "idempotency-key": "n8n:website:http:intake:1",
      },
      body: intakeBody,
    });
    const intakeJson = (await intake.json()) as { client_id?: string; result?: string };
    assert.equal(intake.status, 201);
    assert.equal(intakeJson.result, "created");
    const leadId = String(intakeJson.client_id);

    const followBody = JSON.stringify({
      action: "lead.create_followup",
      payload: { lead_id: leadId, follow_up_date: "2026-12-31", follow_up_type: "Call" },
    });
    const followup = await fetch(`${baseUrl}/api/v1/integrations/n8n/callback`, {
      method: "POST",
      headers: {
        ...signHeaders("POST", "/api/v1/integrations/n8n/callback", followBody),
        "idempotency-key": "n8n:website:http:followup:1",
      },
      body: followBody,
    });
    assert.equal(followup.status, 201);

    const activityBody = JSON.stringify({
      action: "lead.add_activity",
      payload: {
        lead_id: leadId,
        channel: "note",
        direction: "internal",
        notes: "HTTP workflow recorded intake. No outbound message.",
      },
    });
    const activity = await fetch(`${baseUrl}/api/v1/integrations/n8n/callback`, {
      method: "POST",
      headers: {
        ...signHeaders("POST", "/api/v1/integrations/n8n/callback", activityBody),
        "idempotency-key": "n8n:website:http:activity:1",
      },
      body: activityBody,
    });
    const activityJson = (await activity.json()) as { sent?: boolean };
    assert.equal(activity.status, 201);
    assert.equal(activityJson.sent, false);

    const leadPath = `/api/v1/integrations/leads/${leadId}`;
    const fetched = await fetch(`${baseUrl}${leadPath}`, {
      headers: signHeaders("GET", leadPath, ""),
    });
    assert.equal(fetched.status, 200);
  });
});
