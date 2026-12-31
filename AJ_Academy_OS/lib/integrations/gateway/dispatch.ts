import { randomUUID } from "node:crypto";
import { checkRateLimit, clientIp } from "@/lib/security/rateLimit";
import { authenticateGatewayRequest, resolveGatewayBrand } from "./auth";
import { GATEWAY_RATE_LIMIT, getGatewayConfig } from "./config";
import { appendGatewayLog, getIdempotentResult, listGatewayLogs, saveIdempotentResult } from "./mockStore";
import {
  createActivity,
  createFollowup,
  createLead,
  createTask,
  dailyReport,
  getLead,
  getTask,
  listActivities,
  listFollowups,
  listLeads,
  listTasks,
  patchLead,
  patchTask,
} from "./operations";
import type { GatewayResult } from "./types";
import { asRecord, isN8nCallbackAction, parseJsonBody, readIdempotencyKey, trimText } from "./validate";

export type GatewayAction =
  | { type: "health" }
  | { type: "leads.create" }
  | { type: "leads.list" }
  | { type: "leads.get"; id: string }
  | { type: "leads.patch"; id: string }
  | { type: "followups.create"; leadId: string }
  | { type: "followups.list"; leadId: string }
  | { type: "tasks.create" }
  | { type: "tasks.list" }
  | { type: "tasks.get"; id: string }
  | { type: "tasks.patch"; id: string }
  | { type: "activities.create" }
  | { type: "activities.list" }
  | { type: "reports.daily" }
  | { type: "n8n.callback" }
  | { type: "n8n.events" }
  | { type: "runs" };

const WRITE_ACTIONS = new Set([
  "leads.create",
  "leads.patch",
  "followups.create",
  "tasks.create",
  "tasks.patch",
  "activities.create",
  "n8n.callback",
  "n8n.events",
]);

function correlationIdFrom(request: Request): string {
  return (request.headers.get("x-correlation-id") || "").trim() || randomUUID();
}

function withHeaders(result: GatewayResult, correlationId: string): GatewayResult {
  return {
    ...result,
    headers: {
      ...(result.headers || {}),
      "X-Correlation-Id": correlationId,
    },
  };
}

function logResult(action: string, correlationId: string, result: GatewayResult) {
  const status =
    result.status === 503
      ? "disabled"
      : result.body.result === "duplicate_skipped"
        ? "duplicate"
        : result.status >= 400
          ? "failed"
          : "processed";
  appendGatewayLog({
    correlation_id: correlationId,
    action,
    status,
    safe_error: result.status >= 400 ? String(result.body.error || "Request failed.") : null,
  });
}

async function runN8nCallback(body: Record<string, unknown>, correlationId: string, url: URL): Promise<GatewayResult> {
  const action = trimText(body.action, 80);
  if (!isN8nCallbackAction(action)) {
    return { status: 400, body: { error: "Unknown n8n callback action." } };
  }
  const payload = asRecord(body.payload) || {};
  if (action === "lead.intake") return createLead(payload, correlationId);
  if (action === "lead.add_activity") return createActivity(payload, correlationId);
  if (action === "lead.create_followup") {
    const leadId = trimText(payload.lead_id, 80);
    if (!leadId) return { status: 400, body: { error: "payload.lead_id is required." } };
    return createFollowup(leadId, payload, correlationId);
  }
  if (action === "lead.assign" || action === "lead.update_status") {
    const leadId = trimText(payload.lead_id, 80);
    if (!leadId) return { status: 400, body: { error: "payload.lead_id is required." } };
    return patchLead(leadId, payload, correlationId);
  }
  if (action === "task.create") return createTask(payload, correlationId);
  return dailyReport(url, correlationId);
}

function runN8nEvent(body: Record<string, unknown>, correlationId: string): GatewayResult {
  const event = trimText(body.event, 80);
  if (!event) return { status: 400, body: { error: "event is required." } };
  return {
    status: 202,
    body: {
      correlation_id: correlationId,
      event,
      queued: false,
      delivered: false,
      mocked: true,
      note: "n8n workflows are hosted separately. This gateway does not call n8n while live outbound delivery is disabled.",
    },
  };
}

export async function handleGatewayRequest(request: Request, action: GatewayAction): Promise<GatewayResult> {
  const correlationId = correlationIdFrom(request);
  const config = getGatewayConfig();

  if (action.type === "health") {
    return withHeaders(
      {
        status: 200,
        body: {
          brand: "aj",
          enabled: config.enabled,
          mode: config.mode,
          live_writes: false,
          n8n: "external",
          auth_configured: Boolean(config.hmacKey || config.machineToken),
        },
      },
      correlationId,
    );
  }

  const limited = checkRateLimit(`gateway:${clientIp(request)}`, GATEWAY_RATE_LIMIT);
  if (!limited.ok) {
    return withHeaders(
      {
        status: 429,
        body: { error: "Too many requests. Please try again later." },
        headers: { "Retry-After": String(Math.max(1, Math.ceil(limited.retryAfterMs / 1000))) },
      },
      correlationId,
    );
  }

  const rawBody = request.method === "GET" || request.method === "HEAD" ? "" : await request.text();
  const parsed = parseJsonBody(rawBody);
  if (!parsed.ok) {
    const result = withHeaders({ status: 400, body: { error: parsed.error } }, correlationId);
    logResult(action.type, correlationId, result);
    return result;
  }
  const body = asRecord(parsed.value);

  const brand = resolveGatewayBrand(request, body);
  if (!brand.ok) {
    const result = withHeaders({ status: brand.status, body: { error: brand.error } }, correlationId);
    logResult(action.type, correlationId, result);
    return result;
  }

  if (!config.enabled) {
    const result = withHeaders(
      {
        status: 503,
        body: {
          error: "Integration gateway is disabled.",
          enabled: false,
          live_writes: false,
        },
      },
      correlationId,
    );
    logResult(action.type, correlationId, result);
    return result;
  }

  const auth = authenticateGatewayRequest(request, rawBody);
  if (!auth.ok) {
    const result = withHeaders({ status: auth.status, body: { error: auth.error } }, correlationId);
    logResult(action.type, correlationId, result);
    return result;
  }

  if (action.type === "runs") {
    return withHeaders({ status: 200, body: { correlation_id: correlationId, runs: listGatewayLogs() } }, correlationId);
  }

  if (request.method !== "GET" && !body && rawBody.trim()) {
    const result = withHeaders({ status: 400, body: { error: "JSON body must be an object." } }, correlationId);
    logResult(action.type, correlationId, result);
    return result;
  }

  const payload = body || {};
  const url = new URL(request.url);
  const isWrite = WRITE_ACTIONS.has(action.type);
  const idempotencyKey = isWrite ? readIdempotencyKey(request, payload) : "";
  if (isWrite && !idempotencyKey) {
    const result = withHeaders({ status: 400, body: { error: "Idempotency-Key is required." } }, correlationId);
    logResult(action.type, correlationId, result);
    return result;
  }
  if (isWrite) {
    const replay = getIdempotentResult(`${action.type}:${idempotencyKey}`);
    if (replay) {
      return withHeaders({ status: replay.status, body: { ...replay.body, replayed: true } }, correlationId);
    }
  }

  let result: GatewayResult;
  switch (action.type) {
    case "leads.create":
      result = createLead(payload, correlationId);
      break;
    case "leads.list":
      result = listLeads(url, correlationId);
      break;
    case "leads.get":
      result = getLead(action.id, correlationId);
      break;
    case "leads.patch":
      result = patchLead(action.id, payload, correlationId);
      break;
    case "followups.create":
      result = createFollowup(action.leadId, payload, correlationId);
      break;
    case "followups.list":
      result = listFollowups(action.leadId, correlationId);
      break;
    case "tasks.create":
      result = createTask(payload, correlationId);
      break;
    case "tasks.list":
      result = listTasks(correlationId);
      break;
    case "tasks.get":
      result = getTask(action.id, correlationId);
      break;
    case "tasks.patch":
      result = patchTask(action.id, payload, correlationId);
      break;
    case "activities.create":
      result = createActivity(payload, correlationId);
      break;
    case "activities.list":
      result = listActivities(url, correlationId);
      break;
    case "reports.daily":
      result = dailyReport(url, correlationId);
      break;
    case "n8n.callback":
      result = await runN8nCallback(payload, correlationId, url);
      break;
    case "n8n.events":
      result = runN8nEvent(payload, correlationId);
      break;
    default:
      result = { status: 404, body: { error: "Unknown gateway action." } };
  }

  if (isWrite && result.status < 400) {
    saveIdempotentResult(`${action.type}:${idempotencyKey}`, { status: result.status, body: result.body });
  }
  logResult(action.type, correlationId, result);
  return withHeaders(result, correlationId);
}
