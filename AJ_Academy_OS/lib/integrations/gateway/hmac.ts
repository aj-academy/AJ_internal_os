import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { GATEWAY_MAX_SKEW_SECONDS } from "./config";

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function canonicalQuery(search: string): string {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return [...params.entries()]
    .sort(([leftKey, leftValue], [rightKey, rightValue]) =>
      leftKey === rightKey ? leftValue.localeCompare(rightValue) : leftKey.localeCompare(rightKey),
    )
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
    .join("&");
}

export function buildCanonicalPayload(input: {
  method: string;
  path: string;
  query: string;
  timestamp: string;
  nonce: string;
  rawBody: string;
}): string {
  return [
    "v2",
    input.method.trim().toUpperCase(),
    input.path.trim() || "/",
    canonicalQuery(input.query),
    input.timestamp.trim(),
    input.nonce.trim(),
    sha256Hex(input.rawBody),
  ].join("\n");
}

export function signGatewayPayload(hmacKey: string, canonical: string): string {
  const digest = createHmac("sha256", hmacKey).update(canonical).digest("hex");
  return `sha256=${digest}`;
}

export function safeEqual(leftValue: string, rightValue: string): boolean {
  const left = Buffer.from(leftValue);
  const right = Buffer.from(rightValue);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function verifyGatewaySignature(options: {
  hmacKey: string;
  method: string;
  path: string;
  query: string;
  timestamp: string;
  nonce: string;
  rawBody: string;
  signature: string;
  nowSeconds?: number;
}): { ok: true; canonical: string } | { ok: false; error: string } {
  const timestamp = options.timestamp.trim();
  const nonce = options.nonce.trim();
  const signature = options.signature.trim();
  if (!options.hmacKey) return { ok: false, error: "HMAC key is not configured." };
  if (!/^\d+$/.test(timestamp)) return { ok: false, error: "Invalid timestamp." };
  if (!/^[A-Za-z0-9._:-]{8,128}$/.test(nonce)) return { ok: false, error: "Invalid nonce." };
  if (!signature.startsWith("sha256=")) return { ok: false, error: "Invalid signature format." };

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > GATEWAY_MAX_SKEW_SECONDS) {
    return { ok: false, error: "Timestamp is outside the allowed window." };
  }

  const canonical = buildCanonicalPayload({
    method: options.method,
    path: options.path,
    query: options.query,
    timestamp,
    nonce,
    rawBody: options.rawBody,
  });
  const expected = signGatewayPayload(options.hmacKey, canonical);
  if (!safeEqual(signature, expected)) {
    return { ok: false, error: "Invalid signature." };
  }
  return { ok: true, canonical };
}
