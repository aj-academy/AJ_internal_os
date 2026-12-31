import { createAdminClient } from "@/lib/supabase/admin";
import {
  appendPersistedLog,
  consumeNonce,
  getPersistedIdempotentResult,
  incrementDistributedRateLimit,
  listPersistedLogs,
  savePersistedIdempotentResult,
} from "./persist";
import type { GatewayLog } from "./types";

function canUseRemoteStore() {
  return (
    (process.env.AJ_INTEGRATION_PERSIST || "").trim().toLowerCase() === "supabase" &&
    Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY)
  );
}

function missingTable(message: string | undefined) {
  return /aj_integration_|schema cache|does not exist|Could not find the table/i.test(message ?? "");
}

export async function loadIdempotentResult(key: string) {
  const local = getPersistedIdempotentResult(key);
  if (local || !canUseRemoteStore()) return local;
  try {
    const admin = createAdminClient();
    const [action, ...rest] = key.split(":");
    const idempotencyKey = rest.join(":");
    const { data, error } = await admin
      .from("aj_integration_idempotency")
      .select("response_status,response_body")
      .eq("brand", "aj")
      .eq("action", action)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (error) {
      if (!missingTable(error.message)) console.error("gateway idempotency read failed");
      return null;
    }
    if (!data) return null;
    const result = {
      status: Number(data.response_status),
      body: (data.response_body ?? {}) as Record<string, unknown>,
    };
    savePersistedIdempotentResult(key, result);
    return result;
  } catch {
    return null;
  }
}

export async function storeIdempotentResult(key: string, result: { status: number; body: Record<string, unknown> }) {
  savePersistedIdempotentResult(key, result);
  if (!canUseRemoteStore()) return;
  try {
    const admin = createAdminClient();
    const [action, ...rest] = key.split(":");
    await admin.from("aj_integration_idempotency").upsert(
      {
        brand: "aj",
        action,
        idempotency_key: rest.join(":"),
        response_status: result.status,
        response_body: result.body,
      },
      { onConflict: "brand,action,idempotency_key" },
    );
  } catch {
    /* memory fallback already saved */
  }
}

export async function rememberNonce(nonce: string, expiresAtMs: number) {
  if (!consumeNonce(nonce, expiresAtMs)) return false;
  if (!canUseRemoteStore()) return true;
  try {
    const admin = createAdminClient();
    const { error } = await admin.from("aj_integration_nonces").insert({
      nonce,
      brand: "aj",
      expires_at: new Date(expiresAtMs).toISOString(),
    });
    if (error) {
      if (/duplicate|unique/i.test(error.message)) return false;
      if (!missingTable(error.message)) console.error("gateway nonce write failed");
    }
  } catch {
    /* memory nonce already consumed */
  }
  return true;
}

export async function hitDistributedRateLimit(key: string, limit: number, windowMs: number) {
  const local = incrementDistributedRateLimit(key, limit, windowMs);
  if (!canUseRemoteStore()) return local;
  try {
    const admin = createAdminClient();
    const now = new Date();
    const { data } = await admin
      .from("aj_integration_rate_limits")
      .select("bucket_key,window_started_at,hit_count")
      .eq("bucket_key", key)
      .maybeSingle();
    const started = data?.window_started_at ? new Date(String(data.window_started_at)).getTime() : 0;
    const expired = !data || now.getTime() - started >= windowMs;
    const nextCount = expired ? 1 : Number(data.hit_count || 0) + 1;
    await admin.from("aj_integration_rate_limits").upsert({
      bucket_key: key,
      brand: "aj",
      window_started_at: expired ? now.toISOString() : data?.window_started_at,
      hit_count: nextCount,
      updated_at: now.toISOString(),
    });
    if (nextCount > limit) {
      const retryAfterMs = expired ? windowMs : Math.max(0, windowMs - (now.getTime() - started));
      return { ok: false as const, retryAfterMs };
    }
  } catch {
    return local;
  }
  return local;
}

export async function writeGatewayLog(entry: Omit<GatewayLog, "id" | "created_at">) {
  const log = appendPersistedLog(entry);
  if (!canUseRemoteStore()) return log;
  try {
    const admin = createAdminClient();
    await admin.from("aj_integration_gateway_logs").insert({
      brand: "aj",
      correlation_id: entry.correlation_id,
      action: entry.action,
      status: entry.status,
      safe_error: entry.safe_error,
      credential_id: entry.credential_id,
    });
  } catch {
    /* memory log already saved */
  }
  return log;
}

export async function readGatewayLogs() {
  const local = listPersistedLogs();
  if (!canUseRemoteStore()) return local;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("aj_integration_gateway_logs")
      .select("id,correlation_id,action,status,safe_error,credential_id,created_at")
      .eq("brand", "aj")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error || !data?.length) return local;
    return data.map((row) => ({
      id: String(row.id),
      correlation_id: String(row.correlation_id || ""),
      action: String(row.action || ""),
      status: row.status as GatewayLog["status"],
      safe_error: row.safe_error ? String(row.safe_error) : null,
      credential_id: row.credential_id ? String(row.credential_id) : null,
      created_at: String(row.created_at || ""),
    }));
  } catch {
    return local;
  }
}
