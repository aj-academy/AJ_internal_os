import { getGatewayConfig, isGatewayAuthConfigured } from "./config";
import { safeEqual, verifyGatewaySignature } from "./hmac";

export type GatewayAuthResult =
  | { ok: true; mode: "hmac" | "token" }
  | { ok: false; status: number; error: string };

function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || "";
}

export function authenticateGatewayRequest(request: Request, rawBody: string): GatewayAuthResult {
  const config = getGatewayConfig();
  if (!isGatewayAuthConfigured(config)) {
    return { ok: false, status: 503, error: "Integration credentials are not configured." };
  }

  const signature = request.headers.get("x-aj-signature") || "";
  const timestamp = request.headers.get("x-aj-timestamp") || "";
  const token = bearerToken(request);

  if (signature || timestamp) {
    if (!config.hmacKey) {
      return { ok: false, status: 401, error: "HMAC authentication is not configured." };
    }
    const verified = verifyGatewaySignature({
      hmacKey: config.hmacKey,
      timestamp,
      rawBody,
      signature,
    });
    if (!verified.ok) return { ok: false, status: 401, error: verified.error };
    return { ok: true, mode: "hmac" };
  }

  if (token) {
    if (!config.machineToken) {
      return { ok: false, status: 401, error: "Token authentication is not configured." };
    }
    if (!safeEqual(token, config.machineToken)) {
      return { ok: false, status: 401, error: "Invalid integration token." };
    }
    return { ok: true, mode: "token" };
  }

  return { ok: false, status: 401, error: "Missing integration authentication." };
}

export function resolveGatewayBrand(request: Request, body: Record<string, unknown> | null): {
  ok: true;
} | {
  ok: false;
  status: number;
  error: string;
} {
  const headerBrand = (request.headers.get("x-aj-brand") || "").trim().toLowerCase();
  const bodyBrand = typeof body?.brand === "string" ? body.brand.trim().toLowerCase() : "";
  const brand = headerBrand || bodyBrand || "aj";
  if (brand !== "aj") {
    return {
      ok: false,
      status: 403,
      error: "This gateway is AJ-only. Birthmark Brahma records are isolated.",
    };
  }
  return { ok: true };
}
