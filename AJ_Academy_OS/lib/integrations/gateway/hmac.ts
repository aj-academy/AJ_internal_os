import { createHmac, timingSafeEqual } from "node:crypto";
import { GATEWAY_MAX_SKEW_SECONDS } from "./config";

export function signGatewayPayload(hmacKey: string, timestamp: string, rawBody: string): string {
  const digest = createHmac("sha256", hmacKey).update(`${timestamp}.${rawBody}`).digest("hex");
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
  timestamp: string;
  rawBody: string;
  signature: string;
  nowSeconds?: number;
}): { ok: true } | { ok: false; error: string } {
  const timestamp = options.timestamp.trim();
  const signature = options.signature.trim();
  if (!options.hmacKey) return { ok: false, error: "HMAC key is not configured." };
  if (!/^\d+$/.test(timestamp)) return { ok: false, error: "Invalid timestamp." };
  if (!signature.startsWith("sha256=")) return { ok: false, error: "Invalid signature format." };

  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now - ts) > GATEWAY_MAX_SKEW_SECONDS) {
    return { ok: false, error: "Timestamp is outside the allowed window." };
  }

  const expected = signGatewayPayload(options.hmacKey, timestamp, options.rawBody);
  if (!safeEqual(signature, expected)) {
    return { ok: false, error: "Invalid signature." };
  }
  return { ok: true };
}
