import { AsyncLocalStorage } from "node:async_hooks";
import { createAdminClient } from "@/lib/supabase/admin";
import { getGatewayConfig, type GatewayMode } from "./config";
import {
  appendPersistedLog,
  claimMemoryIdempotency,
  completeMemoryIdempotency,
  consumeNonce,
  incrementDistributedRateLimit,
  listPersistedLogs,
} from "./persist";
import type { GatewayLog } from "./types";

export class GatewayStoreUnavailableError extends Error {
  constructor(message = "Persistent integration security storage is unavailable.") {
    super(message);
    this.name = "GatewayStoreUnavailableError";
  }
}

let liveStoreProbeForTests: (() => Promise<boolean>) | null = null;
const idempotencyWriteContext = new AsyncLocalStorage<{ action: string; key: string }>();

export function runWithIdempotencyWrite<T>(action: string, key: string, work: () => Promise<T>): Promise<T> {
  return idempotencyWriteContext.run({ action, key }, work);
}

export function currentIdempotencyWrite() {
  return idempotencyWriteContext.getStore() ?? null;
}

export function setLiveStoreProbeForTests(probe: (() => Promise<boolean>) | null) {
  liveStoreProbeForTests = probe;
}

function persistMode(): GatewayMode {
  return getGatewayConfig().mode;
}

function remoteConfigured() {
  return (
    (process.env.AJ_INTEGRATION_PERSIST || "").trim().toLowerCase() === "supabase" &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

export async function assertLiveSecurityStore() {
  if (getGatewayConfig().mode !== "live") return;
  if (liveStoreProbeForTests) {
    if (!(await liveStoreProbeForTests())) throw new GatewayStoreUnavailableError();
    return;
  }
  if (!remoteConfigured()) throw new GatewayStoreUnavailableError();
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("aj_integration_nonces").select("nonce").limit(1);
    if (error) throw new GatewayStoreUnavailableError();
  } catch (error) {
    if (error instanceof GatewayStoreUnavailableError) throw error;
    throw new GatewayStoreUnavailableError();
  }
}

function liveUsesRemoteStore() {
  return persistMode() === "live" && remoteConfigured() && !liveStoreProbeForTests;
}

function assertLiveMemoryFallbackAllowed() {
  if (persistMode() !== "live") return;
  if (liveStoreProbeForTests) return;
  if (!remoteConfigured()) throw new GatewayStoreUnavailableError();
}

export async function claimIdempotency(action: string, idempotencyKey: string) {
  const mode = persistMode();
  if (liveUsesRemoteStore()) {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("aj_integration_claim_idempotency", {
      p_data_mode: mode,
      p_action: action,
      p_key: idempotencyKey,
    });
    if (error) throw new GatewayStoreUnavailableError();
    const payload = (data ?? {}) as { state?: string; status?: number; body?: Record<string, unknown> };
    if (payload.state === "replay") {
      return { state: "replay" as const, result: { status: Number(payload.status), body: payload.body ?? {} } };
    }
    if (payload.state === "pending") return { state: "pending" as const };
    return { state: "claimed" as const };
  }
  assertLiveMemoryFallbackAllowed();
  return claimMemoryIdempotency(mode, `${action}:${idempotencyKey}`);
}

export async function completeIdempotency(
  action: string,
  idempotencyKey: string,
  result: { status: number; body: Record<string, unknown> },
) {
  const mode = persistMode();
  assertLiveMemoryFallbackAllowed();
  completeMemoryIdempotency(mode, `${action}:${idempotencyKey}`, result);
  if (liveUsesRemoteStore()) {
    const admin = createAdminClient();
    const { error } = await admin.rpc("aj_integration_complete_idempotency", {
      p_data_mode: mode,
      p_action: action,
      p_key: idempotencyKey,
      p_status: result.status,
      p_body: result.body,
    });
    if (error) throw new GatewayStoreUnavailableError();
  }
}

export async function rememberNonce(nonce: string, expiresAtMs: number) {
  const mode = persistMode();
  if (liveUsesRemoteStore()) {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("aj_integration_consume_nonce", {
      p_nonce: nonce,
      p_expires_at: new Date(expiresAtMs).toISOString(),
    });
    if (error) throw new GatewayStoreUnavailableError();
    return data === true;
  }
  assertLiveMemoryFallbackAllowed();
  return consumeNonce(mode, nonce, expiresAtMs);
}

export async function hitDistributedRateLimit(key: string, limit: number, windowMs: number) {
  const mode = persistMode();
  if (liveUsesRemoteStore()) {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("aj_integration_hit_rate_limit", {
      p_bucket_key: `${mode}:${key}`,
      p_limit: limit,
      p_window_ms: windowMs,
    });
    if (error) throw new GatewayStoreUnavailableError();
    const payload = (data ?? {}) as { ok?: boolean; retryAfterMs?: number };
    if (payload.ok === false) {
      return { ok: false as const, retryAfterMs: Number(payload.retryAfterMs || windowMs) };
    }
    return { ok: true as const };
  }
  assertLiveMemoryFallbackAllowed();
  return incrementDistributedRateLimit(mode, key, limit, windowMs);
}

export async function writeGatewayLog(entry: Omit<GatewayLog, "id" | "created_at">) {
  const mode = persistMode();
  const log = appendPersistedLog(mode, entry);
  if (liveUsesRemoteStore()) {
    try {
      const admin = createAdminClient();
      await admin.from("aj_integration_gateway_logs").insert({
        brand: "aj",
        data_mode: mode,
        correlation_id: entry.correlation_id,
        action: entry.action,
        status: entry.status,
        safe_error: entry.safe_error,
        credential_id: entry.credential_id,
      });
    } catch {
      // Logging is best-effort. Security storage failures are handled by nonce/rate-limit/idempotency.
    }
  }
  return log;
}

export async function readGatewayLogs() {
  const mode = persistMode();
  if (liveUsesRemoteStore()) {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("aj_integration_gateway_logs")
      .select("id,correlation_id,action,status,safe_error,credential_id,created_at")
      .eq("brand", "aj")
      .eq("data_mode", "live")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) throw new GatewayStoreUnavailableError();
    return (data ?? []).map((row) => ({
      id: String(row.id),
      correlation_id: String(row.correlation_id || ""),
      action: String(row.action || ""),
      status: row.status as GatewayLog["status"],
      safe_error: row.safe_error ? String(row.safe_error) : null,
      credential_id: row.credential_id ? String(row.credential_id) : null,
      created_at: String(row.created_at || ""),
    }));
  }
  assertLiveMemoryFallbackAllowed();
  return listPersistedLogs(mode);
}
