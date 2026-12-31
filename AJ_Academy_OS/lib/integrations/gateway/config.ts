export const GATEWAY_BRAND = "aj" as const;
export const GATEWAY_MAX_SKEW_SECONDS = 300;
export const GATEWAY_RATE_LIMIT = { limit: 60, windowMs: 60_000 };

export type GatewayMode = "mock" | "live";

export type GatewayConfig = {
  enabled: boolean;
  mode: GatewayMode;
  liveWrites: boolean;
  outboundAutomation: false;
  hmacKey: string;
  n8nCallbackHmacKey: string;
  machineToken: string;
  credentialsJson: string;
};

function readFlag(name: string): boolean {
  return (process.env[name] || "").trim().toLowerCase() === "true";
}

function readEnv(name: string): string {
  return (process.env[name] || "").trim();
}

/**
 * Gateway stays disabled unless AJ_INTEGRATION_GATEWAY_ENABLED=true.
 * Data mode stays mock unless AJ_INTEGRATION_DATA_MODE=live.
 * Live CRM writes stay off unless both live mode and AJ_INTEGRATION_LIVE_WRITES=true.
 * Outbound automation stays off in this phase.
 * Full gateway HMAC stays on AJ_INTEGRATION_HMAC_SECRET.
 * Stored n8n signing secrets are callback-only and never grant full gateway scopes.
 */
let n8nCallbackOverlay = "";

export function setN8nCallbackHmacKey(value: string) {
  n8nCallbackOverlay = value.trim();
}

/** @deprecated Use setN8nCallbackHmacKey. Overlay is callback-only and does not replace gateway HMAC. */
export function setGatewayHmacOverlay(value: string) {
  setN8nCallbackHmacKey(value);
}

export function getGatewayConfig(): GatewayConfig {
  const mode: GatewayMode = readEnv("AJ_INTEGRATION_DATA_MODE").toLowerCase() === "live" ? "live" : "mock";
  return {
    enabled: readFlag("AJ_INTEGRATION_GATEWAY_ENABLED"),
    mode,
    liveWrites: mode === "live" && readFlag("AJ_INTEGRATION_LIVE_WRITES"),
    outboundAutomation: false,
    hmacKey: readEnv("AJ_INTEGRATION_HMAC_SECRET"),
    n8nCallbackHmacKey: readEnv("AJ_N8N_CALLBACK_HMAC_SECRET") || n8nCallbackOverlay,
    machineToken: readEnv("AJ_INTEGRATION_API_TOKEN"),
    credentialsJson: readEnv("AJ_INTEGRATION_CREDENTIALS"),
  };
}

export function isGatewayAuthConfigured(config: GatewayConfig = getGatewayConfig()): boolean {
  return Boolean(config.hmacKey || config.n8nCallbackHmacKey || config.machineToken || config.credentialsJson);
}
