import { randomUUID } from "node:crypto";
import { clientIp } from "@/lib/security/rateLimit";
import { authenticateGatewayRequest, resolveGatewayBrand } from "./auth";
import { GATEWAY_RATE_LIMIT, getGatewayConfig } from "./config";
import {
  GatewayStoreUnavailableError,
  assertLiveSecurityStore,
  claimIdempotency,
  completeIdempotency,
  hitDistributedRateLimit,
  readGatewayLogs,
  runWithIdempotencyWrite,
  writeGatewayLog,
} from "./persistRemote";
import { getCrmAdapter } from "./adapters";
import { mapLiveFollowup, mapLiveLead, type LiveLeadRow } from "./adapters/liveDb";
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

async function logResult(action: string, correlationId: string, result: GatewayResult, credentialId?: string) {
  const status =
    result.status === 503
      ? "disabled"
      : result.body.result === "duplicate_skipped"
        ? "duplicate"
        : result.status >= 400
          ? "failed"
          : "processed";
  await writeGatewayLog({
    correlation_id: correlationId,
    action,
    status,
    safe_error: result.status >= 400 ? String(result.body.error || "Request failed.") : null,
    credential_id: credentialId ?? null,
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

async function recoverRecordedWrite(
  recorded: { status: number; body: Record<string, unknown> },
  correlationId: string,
): Promise<{ status: number; body: Record<string, unknown> } | null> {
  if (recorded.body.recovery !== true) return recorded;
  const adapter = getCrmAdapter();
  if (recorded.body.kind === "lead") {
    const leadId = String(recorded.body.id || "");
    const lead = leadId ? await adapter.getLead(leadId) : null;
    if (!lead && recorded.body.lead && typeof recorded.body.lead === "object") {
      const mapped = mapLiveLead(recorded.body.lead as LiveLeadRow);
      return {
        status: recorded.body.duplicate ? 200 : 201,
        body: {
          correlation_id: correlationId,
          result: recorded.body.duplicate ? "duplicate_skipped" : "created",
          client_id: mapped.id,
          matched_on: recorded.body.duplicate ? recorded.body.matched_on ?? "phone" : null,
          lead: mapped,
          mocked: adapter.mocked,
          live_writes: adapter.liveWrites,
        },
      };
    }
    if (!lead) return { status: 500, body: { error: "Recorded lead write could not be recovered." } };
    return {
      status: recorded.body.duplicate ? 200 : 201,
      body: {
        correlation_id: correlationId,
        result: recorded.body.duplicate ? "duplicate_skipped" : "created",
        client_id: lead.id,
        matched_on: recorded.body.duplicate ? recorded.body.matched_on ?? "phone" : null,
        lead,
        mocked: adapter.mocked,
        live_writes: adapter.liveWrites,
      },
    };
  }
  if (recorded.body.kind === "followup") {
    const followupRow =
      recorded.body.followup && typeof recorded.body.followup === "object"
        ? (recorded.body.followup as Record<string, unknown>)
        : null;
    if (!followupRow) return { status: 500, body: { error: "Recorded follow-up write could not be recovered." } };
    return {
      status: 201,
      body: {
        correlation_id: correlationId,
        followup: mapLiveFollowup(followupRow),
        mocked: adapter.mocked,
        live_writes: adapter.liveWrites,
      },
    };
  }
  return { status: 500, body: { error: "Recorded write could not be recovered." } };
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
      outbound_automation: false,
      note: "n8n workflows are hosted separately. This gateway does not call n8n while outbound automation is disabled.",
    },
  };
}

export async function handleGatewayRequest(request: Request, action: GatewayAction): Promise<GatewayResult> {
  const correlationId = correlationIdFrom(request);
  try {
    const { hydrateIntegrationRuntimeSecrets, getCachedN8nSigningSecret } = await import("@/lib/integrations/runtimeSecrets");
    const { setN8nCallbackHmacKey } = await import("./config");
    await hydrateIntegrationRuntimeSecrets();
    const n8nSecret = getCachedN8nSigningSecret();
    if (n8nSecret) setN8nCallbackHmacKey(n8nSecret);
  } catch {
    // Gateway stays on env credentials if the configuration store is unavailable.
  }
  const config = getGatewayConfig();

  if (action.type === "health") {
    return withHeaders(
      {
        status: 200,
        body: {
          brand: "aj",
          enabled: config.enabled,
          mode: config.mode,
          live_writes: config.liveWrites,
          outbound_automation: false,
          n8n: "external",
          auth_configured: Boolean(config.hmacKey || config.n8nCallbackHmacKey || config.machineToken || config.credentialsJson),
        },
      },
      correlationId,
    );
  }

  try {
    await assertLiveSecurityStore();
  } catch (error) {
    if (error instanceof GatewayStoreUnavailableError) {
      return withHeaders({ status: 503, body: { error: error.message, live_writes: false } }, correlationId);
    }
    throw error;
  }

  let limited;
  try {
    limited = await hitDistributedRateLimit(`gateway:${clientIp(request)}`, GATEWAY_RATE_LIMIT.limit, GATEWAY_RATE_LIMIT.windowMs);
  } catch (error) {
    if (error instanceof GatewayStoreUnavailableError) {
      return withHeaders({ status: 503, body: { error: error.message, live_writes: false } }, correlationId);
    }
    throw error;
  }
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
    await logResult(action.type, correlationId, result);
    return result;
  }
  const body = asRecord(parsed.value);

  const brand = resolveGatewayBrand(request, body);
  if (!brand.ok) {
    const result = withHeaders({ status: brand.status, body: { error: brand.error } }, correlationId);
    await logResult(action.type, correlationId, result);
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
          outbound_automation: false,
        },
      },
      correlationId,
    );
    await logResult(action.type, correlationId, result);
    return result;
  }

  const n8nAction = action.type === "n8n.callback" ? trimText(body?.action, 80) : "";
  let auth;
  try {
    auth = await authenticateGatewayRequest(request, rawBody, action.type, n8nAction);
  } catch (error) {
    if (error instanceof GatewayStoreUnavailableError) {
      const result = withHeaders({ status: 503, body: { error: error.message, live_writes: false } }, correlationId);
      await logResult(action.type, correlationId, result);
      return result;
    }
    throw error;
  }
  if (!auth.ok) {
    const result = withHeaders({ status: auth.status, body: { error: auth.error } }, correlationId);
    await logResult(action.type, correlationId, result);
    return result;
  }

  if (action.type === "runs") {
    return withHeaders(
      { status: 200, body: { correlation_id: correlationId, runs: await readGatewayLogs() } },
      correlationId,
    );
  }

  if (request.method !== "GET" && !body && rawBody.trim()) {
    const result = withHeaders({ status: 400, body: { error: "JSON body must be an object." } }, correlationId);
    await logResult(action.type, correlationId, result, auth.credential.id);
    return result;
  }

  const payload = body || {};
  const url = new URL(request.url);
  const isWrite = WRITE_ACTIONS.has(action.type);
  const idempotencyKey = isWrite ? readIdempotencyKey(request, payload) : "";
  let claimed = false;
  if (isWrite && !idempotencyKey) {
    const result = withHeaders({ status: 400, body: { error: "Idempotency-Key is required." } }, correlationId);
    await logResult(action.type, correlationId, result, auth.credential.id);
    return result;
  }
  if (isWrite) {
    let claim;
    try {
      claim = await claimIdempotency(action.type, idempotencyKey);
    } catch (error) {
      if (error instanceof GatewayStoreUnavailableError) {
        const result = withHeaders({ status: 503, body: { error: error.message, live_writes: false } }, correlationId);
        await logResult(action.type, correlationId, result, auth.credential.id);
        return result;
      }
      throw error;
    }
    if (claim.state === "replay") {
      const recovered = await recoverRecordedWrite(claim.result, correlationId);
      const replay = recovered ?? claim.result;
      if (claim.result.body.recovery === true) {
        try {
          await completeIdempotency(action.type, idempotencyKey, replay);
        } catch (error) {
          if (error instanceof GatewayStoreUnavailableError) {
            const result = withHeaders({ status: 503, body: { error: error.message, live_writes: false } }, correlationId);
            await logResult(action.type, correlationId, result, auth.credential.id);
            return result;
          }
          throw error;
        }
      }
      return withHeaders(
        { status: replay.status, body: { ...replay.body, replayed: true } },
        correlationId,
      );
    }
    if (claim.state === "pending") {
      const result = withHeaders(
        { status: 409, body: { error: "An identical request is already being processed." } },
        correlationId,
      );
      await logResult(action.type, correlationId, result, auth.credential.id);
      return result;
    }
    claimed = true;
  }

  let result: GatewayResult;
  const execute = async () => {
    switch (action.type) {
      case "leads.create":
        result = await createLead(payload, correlationId);
        break;
      case "leads.list":
        result = await listLeads(url, correlationId);
        break;
      case "leads.get":
        result = await getLead(action.id, correlationId);
        break;
      case "leads.patch":
        result = await patchLead(action.id, payload, correlationId);
        break;
      case "followups.create":
        result = await createFollowup(action.leadId, payload, correlationId);
        break;
      case "followups.list":
        result = await listFollowups(action.leadId, correlationId);
        break;
      case "tasks.create":
        result = await createTask(payload, correlationId);
        break;
      case "tasks.list":
        result = await listTasks(correlationId);
        break;
      case "tasks.get":
        result = await getTask(action.id, correlationId);
        break;
      case "tasks.patch":
        result = await patchTask(action.id, payload, correlationId);
        break;
      case "activities.create":
        result = await createActivity(payload, correlationId);
        break;
      case "activities.list":
        result = await listActivities(url, correlationId);
        break;
      case "reports.daily":
        result = await dailyReport(url, correlationId);
        break;
      case "n8n.callback":
        result = await runN8nCallback(payload, correlationId, url);
        break;
      case "n8n.events":
        result = runN8nEvent(payload, correlationId);
        break;
      default:
        return { status: 404, body: { error: "Unknown gateway action." } };
    }
    return result;
  };
  try {
    result = isWrite ? await runWithIdempotencyWrite(action.type, idempotencyKey, execute) : await execute();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gateway request failed.";
    const status =
      error instanceof GatewayStoreUnavailableError ? 503 : message.includes("disabled") ? 403 : 500;
    result = { status, body: { error: message } };
  }

  if (isWrite && claimed) {
    let completeError: unknown = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await completeIdempotency(action.type, idempotencyKey, { status: result.status, body: result.body });
        completeError = null;
        break;
      } catch (error) {
        completeError = error;
      }
    }
    if (completeError) {
      if (completeError instanceof GatewayStoreUnavailableError) {
        const storeError = withHeaders({ status: 503, body: { error: completeError.message, live_writes: false } }, correlationId);
        await logResult(action.type, correlationId, storeError, auth.credential.id);
        return storeError;
      }
      throw completeError;
    }
  }
  await logResult(action.type, correlationId, result, auth.credential.id);
  return withHeaders(result, correlationId);
}
