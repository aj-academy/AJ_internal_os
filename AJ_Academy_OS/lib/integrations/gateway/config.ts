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
 */
let hmacOverlay = "";

export function setGatewayHmacOverlay(value: string) {
  hmacOverlay = value.trim();
}

export function getGatewayConfig(): GatewayConfig {
  const mode: GatewayMode = readEnv("AJ_INTEGRATION_DATA_MODE").toLowerCase() === "live" ? "live" : "mock";
  return {
    enabled: readFlag("AJ_INTEGRATION_GATEWAY_ENABLED"),
    mode,
    liveWrites: mode === "live" && readFlag("AJ_INTEGRATION_LIVE_WRITES"),
    outboundAutomation: false,
    hmacKey: readEnv("AJ_INTEGRATION_HMAC_SECRET") || hmacOverlay,
    machineToken: readEnv("AJ_INTEGRATION_API_TOKEN"),
    credentialsJson: readEnv("AJ_INTEGRATION_CREDENTIALS"),
  };
}

export function isGatewayAuthConfigured(config: GatewayConfig = getGatewayConfig()): boolean {
  return Boolean(config.hmacKey || config.machineToken || config.credentialsJson);
}
