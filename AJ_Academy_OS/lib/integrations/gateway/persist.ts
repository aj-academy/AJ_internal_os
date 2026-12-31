import { randomUUID } from "node:crypto";
import type { GatewayMode } from "./config";
import type { GatewayLog } from "./types";

type IdempotentResult = { status: number; body: Record<string, unknown> };
type ClaimState =
  | { state: "claimed" }
  | { state: "pending" }
  | { state: "replay"; result: IdempotentResult };
type RateBucket = { count: number; resetAt: number };

type ModeStore = {
  idempotency: Map<string, { claim: "pending" | "completed"; result?: IdempotentResult }>;
  nonces: Map<string, number>;
  rateLimits: Map<string, RateBucket>;
  logs: GatewayLog[];
};

const stores: Record<GatewayMode, ModeStore> = {
  mock: emptyStore(),
  live: emptyStore(),
};

function emptyStore(): ModeStore {
  return {
    idempotency: new Map(),
    nonces: new Map(),
    rateLimits: new Map(),
    logs: [],
  };
}

export function resetGatewayPersistence() {
  stores.mock = emptyStore();
  stores.live = emptyStore();
}

export function claimMemoryIdempotency(mode: GatewayMode, key: string): ClaimState {
  const store = stores[mode];
  const current = store.idempotency.get(key);
  if (!current) {
    store.idempotency.set(key, { claim: "pending" });
    return { state: "claimed" };
  }
  if (current.claim === "completed" && current.result) {
    return { state: "replay", result: current.result };
  }
  return { state: "pending" };
}

export function completeMemoryIdempotency(mode: GatewayMode, key: string, result: IdempotentResult) {
  stores[mode].idempotency.set(key, { claim: "completed", result });
}

export function consumeNonce(mode: GatewayMode, nonce: string, expiresAtMs: number): boolean {
  const now = Date.now();
  const nonces = stores[mode].nonces;
  for (const [stored, expiry] of nonces) {
    if (expiry <= now) nonces.delete(stored);
  }
  if (nonces.has(nonce)) return false;
  nonces.set(nonce, expiresAtMs);
  return true;
}

export function incrementDistributedRateLimit(
  mode: GatewayMode,
  key: string,
  limit: number,
  windowMs: number,
): { ok: true } | { ok: false; retryAfterMs: number } {
  const now = Date.now();
  const rateLimits = stores[mode].rateLimits;
  const bucket = rateLimits.get(key);
  if (!bucket || now >= bucket.resetAt) {
    rateLimits.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true };
  }
  if (bucket.count >= limit) {
    return { ok: false, retryAfterMs: Math.max(0, bucket.resetAt - now) };
  }
  bucket.count += 1;
  return { ok: true };
}

export function appendPersistedLog(mode: GatewayMode, entry: Omit<GatewayLog, "id" | "created_at">) {
  const logs = stores[mode].logs;
  const log: GatewayLog = { ...entry, id: randomUUID(), created_at: new Date().toISOString() };
  logs.unshift(log);
  if (logs.length > 200) logs.length = 200;
  return log;
}

export function listPersistedLogs(mode: GatewayMode) {
  return [...stores[mode].logs];
}
