export const GATEWAY_BRAND = "aj" as const;
export const GATEWAY_MAX_SKEW_SECONDS = 300;
export const GATEWAY_RATE_LIMIT = { limit: 60, windowMs: 60_000 };

export type GatewayMode = "mock";

export type GatewayConfig = {
  enabled: boolean;
  mode: GatewayMode;
  liveWrites: false;
  hmacKey: string;
  machineToken: string;
};

function readFlag(name: string): boolean {
  return (process.env[name] || "").trim().toLowerCase() === "true";
}

function readEnv(name: string): string {
  return (process.env[name] || "").trim();
}

/** Gateway stays disabled unless AJ_INTEGRATION_GATEWAY_ENABLED=true. Live CRM writes stay off. */
export function getGatewayConfig(): GatewayConfig {
  return {
    enabled: readFlag("AJ_INTEGRATION_GATEWAY_ENABLED"),
    mode: "mock",
    liveWrites: false,
    hmacKey: readEnv("AJ_INTEGRATION_HMAC_SECRET"),
    machineToken: readEnv("AJ_INTEGRATION_API_TOKEN"),
  };
}

export function isGatewayAuthConfigured(config: GatewayConfig = getGatewayConfig()): boolean {
  return Boolean(config.hmacKey || config.machineToken);
}
