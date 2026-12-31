import { randomUUID } from "node:crypto";
import type { GatewayLog } from "./types";

type IdempotentResult = { status: number; body: Record<string, unknown> };
type RateBucket = { count: number; resetAt: number };

const idempotency = new Map<string, IdempotentResult>();
const nonces = new Map<string, number>();
const rateLimits = new Map<string, RateBucket>();
const logs: GatewayLog[] = [];

export function resetGatewayPersistence() {
  idempotency.clear();
  nonces.clear();
  rateLimits.clear();
  logs.length = 0;
}

export function getPersistedIdempotentResult(key: string) {
  return idempotency.get(key) ?? null;
}

export function savePersistedIdempotentResult(key: string, result: IdempotentResult) {
  idempotency.set(key, result);
}

export function consumeNonce(nonce: string, expiresAtMs: number): boolean {
  const now = Date.now();
  for (const [stored, expiry] of nonces) {
    if (expiry <= now) nonces.delete(stored);
  }
  if (nonces.has(nonce)) return false;
  nonces.set(nonce, expiresAtMs);
  return true;
}

export function incrementDistributedRateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { ok: true } | { ok: false; retryAfterMs: number } {
  const now = Date.now();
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

export function appendPersistedLog(entry: Omit<GatewayLog, "id" | "created_at">) {
  const log: GatewayLog = { ...entry, id: randomUUID(), created_at: new Date().toISOString() };
  logs.unshift(log);
  if (logs.length > 200) logs.length = 200;
  return log;
}

export function listPersistedLogs() {
  return [...logs];
}
