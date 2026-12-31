export const INTEGRATION_CONFIG_KEYS = [
  "openai",
  "grok",
  "ai",
  "n8n",
  "whatsapp",
  "email",
  "meta_lead_ads",
  "website",
] as const;

export type IntegrationConfigKey = (typeof INTEGRATION_CONFIG_KEYS)[number];

export type IntegrationDisplayStatus =
  | "not_configured"
  | "configured"
  | "connected"
  | "connection_failed"
  | "disabled";

export const INTEGRATION_DISPLAY_STATUS_LABELS: Record<IntegrationDisplayStatus, string> = {
  not_configured: "Not configured",
  configured: "Configured",
  connected: "Connected",
  connection_failed: "Connection failed",
  disabled: "Disabled",
};

export const OPENAI_MODELS = ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"] as const;
export const GROK_MODELS = ["grok-2-latest", "grok-2", "grok-3"] as const;

export const N8N_WORKFLOW_KEYS = [
  "website-lead-intake",
  "lead-follow-up",
  "whatsapp-draft-review",
  "email-draft-review",
  "social-content-plan",
] as const;

export type N8nWorkflowMapping = {
  key: string;
  name: string;
  webhook_url: string;
};

export function isIntegrationConfigKey(value: unknown): value is IntegrationConfigKey {
  return typeof value === "string" && (INTEGRATION_CONFIG_KEYS as readonly string[]).includes(value);
}

export function parentProviderForConfig(key: IntegrationConfigKey): "ai" | "n8n" | "whatsapp" | "email" | "meta_lead_ads" | "website" {
  if (key === "openai" || key === "grok" || key === "ai") return "ai";
  return key;
}
