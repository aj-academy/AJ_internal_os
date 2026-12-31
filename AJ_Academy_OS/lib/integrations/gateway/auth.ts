import { getGatewayConfig, isGatewayAuthConfigured, GATEWAY_MAX_SKEW_SECONDS } from "./config";
import { findCredentialByToken, findHmacCredential, findN8nCallbackCredential, type MachineCredential } from "./credentials";
import { verifyGatewaySignature } from "./hmac";
import { rememberNonce } from "./persistRemote";
import { hasScope, requiredScopeForAction, requiredScopeForN8nAction, type GatewayScope } from "./scopes";

export type GatewayAuthResult =
  | { ok: true; mode: "hmac" | "token"; credential: MachineCredential }
  | { ok: false; status: number; error: string };

function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || "";
}

function isN8nAction(action: string): boolean {
  return action === "n8n.callback" || action === "n8n.events";
}

export async function authenticateGatewayRequest(
  request: Request,
  rawBody: string,
  action: string,
  n8nAction?: string,
): Promise<GatewayAuthResult> {
  const config = getGatewayConfig();
  if (!isGatewayAuthConfigured(config)) {
    return { ok: false, status: 503, error: "Integration credentials are not configured." };
  }

  const signature = request.headers.get("x-aj-signature") || "";
  const timestamp = request.headers.get("x-aj-timestamp") || "";
  const nonce = request.headers.get("x-aj-nonce") || "";
  const token = bearerToken(request);
  const url = new URL(request.url);
  let credential: MachineCredential | null = null;
  let mode: "hmac" | "token" = "hmac";

  if (signature || timestamp || nonce) {
    const verifyInput = {
      method: request.method,
      path: url.pathname,
      query: url.search,
      timestamp,
      nonce,
      rawBody,
      signature,
    };
    let verified: { ok: true } | { ok: false; error: string } = { ok: false, error: "HMAC authentication is not configured." };
    if (config.hmacKey) {
      verified = verifyGatewaySignature({ ...verifyInput, hmacKey: config.hmacKey });
      if (verified.ok) credential = findHmacCredential();
    }
    if (!credential && isN8nAction(action) && config.n8nCallbackHmacKey) {
      verified = verifyGatewaySignature({ ...verifyInput, hmacKey: config.n8nCallbackHmacKey });
      if (verified.ok) credential = findN8nCallbackCredential();
    }
    if (!verified.ok) return { ok: false, status: 401, error: verified.error };
    if (!credential) return { ok: false, status: 401, error: "Invalid integration credential." };
    const expiresAt = (Number(timestamp) + GATEWAY_MAX_SKEW_SECONDS) * 1000;
    if (!(await rememberNonce(nonce, expiresAt))) {
      return { ok: false, status: 401, error: "Nonce has already been used." };
    }
    mode = "hmac";
  } else if (token) {
    credential = findCredentialByToken(token);
    mode = "token";
    if (!credential) return { ok: false, status: 401, error: "Invalid integration token." };
    if (credential.id === "n8n-callback" || credential.id === "legacy-hmac") {
      return { ok: false, status: 401, error: "Callback credentials cannot be used as bearer tokens." };
    }
  } else {
    return { ok: false, status: 401, error: "Missing integration authentication." };
  }

  if (!credential) return { ok: false, status: 401, error: "Invalid integration credential." };
  if (credential.brand !== "aj") {
    return { ok: false, status: 403, error: "This gateway is AJ-only. Birthmark Brahma records are isolated." };
  }
  if (!credential.enabled) {
    return { ok: false, status: 403, error: "Integration credential is disabled." };
  }

  const required = requiredScopeForAction(action);
  if (!hasScope(credential.scopes, required as GatewayScope | null)) {
    return { ok: false, status: 403, error: "Integration credential is missing the required scope." };
  }
  if (action === "n8n.callback") {
    const inner = requiredScopeForN8nAction(n8nAction || "");
    if (inner && !hasScope(credential.scopes, inner)) {
      return { ok: false, status: 403, error: "Integration credential is missing the required n8n action scope." };
    }
  }

  return { ok: true, mode, credential };
}

export function resolveGatewayBrand(
  request: Request,
  body: Record<string, unknown> | null,
): { ok: true } | { ok: false; status: number; error: string } {
  const headerBrand = (request.headers.get("x-aj-brand") || "").trim().toLowerCase();
  const bodyBrand = typeof body?.brand === "string" ? body.brand.trim().toLowerCase() : "";
  if (headerBrand && bodyBrand && headerBrand !== bodyBrand) {
    return { ok: false, status: 403, error: "Brand header and body must match." };
  }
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
