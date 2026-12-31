import { getGatewayConfig } from "./config";
import { safeEqual, sha256Hex } from "./hmac";
import { ALL_GATEWAY_SCOPES, isGatewayScope, type GatewayScope } from "./scopes";

export type MachineCredential = {
  id: string;
  brand: "aj";
  tokenSha256: string;
  scopes: GatewayScope[];
  enabled: boolean;
};

type CredentialFileRow = {
  id?: unknown;
  brand?: unknown;
  token?: unknown;
  token_sha256?: unknown;
  scopes?: unknown;
  enabled?: unknown;
};

function parseScopes(value: unknown): GatewayScope[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item).trim()).filter(isGatewayScope);
}

export const N8N_CALLBACK_SCOPES: GatewayScope[] = [
  "n8n.callback",
  "leads.write",
  "followups.write",
  "tasks.write",
  "activities.write",
  "reports.read",
];

export function loadMachineCredentials(): MachineCredential[] {
  const config = getGatewayConfig();
  const rows: MachineCredential[] = [];

  if (config.machineToken) {
    rows.push({
      id: "legacy-token",
      brand: "aj",
      tokenSha256: sha256Hex(config.machineToken),
      scopes: [...ALL_GATEWAY_SCOPES],
      enabled: true,
    });
  }

  if (config.hmacKey) {
    rows.push({
      id: "legacy-hmac",
      brand: "aj",
      tokenSha256: sha256Hex(config.hmacKey),
      scopes: [...ALL_GATEWAY_SCOPES],
      enabled: true,
    });
  }

  if (config.n8nCallbackHmacKey) {
    rows.push({
      id: "n8n-callback",
      brand: "aj",
      tokenSha256: sha256Hex(config.n8nCallbackHmacKey),
      scopes: [...N8N_CALLBACK_SCOPES],
      enabled: true,
    });
  }

  if (!config.credentialsJson) return rows;

  try {
    const parsed = JSON.parse(config.credentialsJson) as unknown;
    if (!Array.isArray(parsed)) return rows;
    for (const raw of parsed as CredentialFileRow[]) {
      const id = typeof raw.id === "string" ? raw.id.trim() : "";
      const brand = typeof raw.brand === "string" ? raw.brand.trim().toLowerCase() : "aj";
      if (!id || brand !== "aj") continue;
      const tokenSha256 =
        typeof raw.token_sha256 === "string" && raw.token_sha256.trim()
          ? raw.token_sha256.trim().toLowerCase()
          : typeof raw.token === "string" && raw.token.trim()
            ? sha256Hex(raw.token.trim())
            : "";
      if (!tokenSha256) continue;
      rows.push({
        id,
        brand: "aj",
        tokenSha256,
        scopes: parseScopes(raw.scopes),
        enabled: raw.enabled === true,
      });
    }
  } catch {
    return rows;
  }

  return rows;
}

const HMAC_ONLY_CREDENTIAL_IDS = new Set(["legacy-hmac", "n8n-callback"]);

export function findCredentialByToken(token: string): MachineCredential | null {
  const digest = sha256Hex(token);
  return (
    loadMachineCredentials().find(
      (row) => !HMAC_ONLY_CREDENTIAL_IDS.has(row.id) && safeEqual(row.tokenSha256, digest),
    ) ?? null
  );
}

export function findHmacCredential(): MachineCredential | null {
  const config = getGatewayConfig();
  if (!config.hmacKey) return null;
  return loadMachineCredentials().find((row) => row.id === "legacy-hmac") ?? {
    id: "legacy-hmac",
    brand: "aj",
    tokenSha256: sha256Hex(config.hmacKey),
    scopes: [...ALL_GATEWAY_SCOPES],
    enabled: true,
  };
}

export function findN8nCallbackCredential(): MachineCredential | null {
  const config = getGatewayConfig();
  if (!config.n8nCallbackHmacKey) return null;
  return loadMachineCredentials().find((row) => row.id === "n8n-callback") ?? {
    id: "n8n-callback",
    brand: "aj",
    tokenSha256: sha256Hex(config.n8nCallbackHmacKey),
    scopes: [...N8N_CALLBACK_SCOPES],
    enabled: true,
  };
}

export function publicCredentialSummaries() {
  return loadMachineCredentials()
    .filter((row) => row.id !== "legacy-hmac" && row.id !== "legacy-token" && row.id !== "n8n-callback")
    .map((row) => ({
      id: row.id,
      brand: row.brand,
      scopes: row.scopes,
      enabled: row.enabled,
    }));
}
