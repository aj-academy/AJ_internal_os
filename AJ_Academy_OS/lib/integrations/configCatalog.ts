import { AI_PROVIDER_IDS, type AiProviderId } from "@/lib/integrations/ai/types";

export const INTEGRATION_CONFIG_KEYS = [
  ...AI_PROVIDER_IDS,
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

export const AI_DEFAULT_PROVIDERS = ["mock", ...AI_PROVIDER_IDS] as const;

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

export function isAiIntegrationConfigKey(value: unknown): value is AiProviderId {
  return typeof value === "string" && (AI_PROVIDER_IDS as readonly string[]).includes(value);
}

export function parentProviderForConfig(key: IntegrationConfigKey): "ai" | "n8n" | "whatsapp" | "email" | "meta_lead_ads" | "website" {
  if (key === "ai" || isAiIntegrationConfigKey(key)) return "ai";
  return key;
}

export { AI_PROVIDER_IDS };
