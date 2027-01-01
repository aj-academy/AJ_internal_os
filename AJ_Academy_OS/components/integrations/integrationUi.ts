import { AI_PROVIDER_IDS, type AiProviderId } from "@/lib/integrations/ai/types";
import {
  INTEGRATION_DISPLAY_STATUS_LABELS,
  type IntegrationConfigKey,
  type IntegrationDisplayStatus,
} from "@/lib/integrations/configCatalog";
import type { IntegrationProvider, IntegrationRecord } from "@/types/integrations";

export type ProviderConfig = {
  config_key: IntegrationConfigKey;
  public_config: Record<string, unknown>;
  connection_status: string;
  last_test_at: string | null;
  last_test_status: string | null;
  last_test_error: string | null;
  masks: Record<string, string>;
  has_secrets: boolean;
};

export type GatewayStatus = {
  enabled: boolean;
  mode: string;
  live_writes: boolean;
  outbound_automation: boolean;
  auth_configured: boolean;
};

export type IntegrationCategory = "ai" | "automation" | "communication" | "lead_sources" | "social";

export type IntegrationCardId = IntegrationProvider | "linkedin" | "social_media";

export type IntegrationCardDefinition = {
  id: IntegrationCardId;
  name: string;
  description: string;
  category: IntegrationCategory;
  implemented: boolean;
};

export const INTEGRATION_CATEGORY_FILTERS: Array<{ id: "all" | IntegrationCategory; label: string }> = [
  { id: "all", label: "All categories" },
  { id: "ai", label: "AI" },
  { id: "automation", label: "Automation" },
  { id: "communication", label: "Communication" },
  { id: "lead_sources", label: "Lead Sources" },
  { id: "social", label: "Social Media" },
];

export const INTEGRATION_STATUS_FILTERS = [
  { id: "all", label: "All" },
  { id: "connected", label: "Connected" },
  { id: "not_connected", label: "Not Connected" },
] as const;

export type IntegrationStatusFilter = (typeof INTEGRATION_STATUS_FILTERS)[number]["id"];

export const INTEGRATION_CARD_DEFINITIONS: IntegrationCardDefinition[] = [
  {
    id: "ai",
    name: "AI Providers",
    description: "Connect Gemini, OpenAI, and other models used by GURU.",
    category: "ai",
    implemented: true,
  },
  {
    id: "n8n",
    name: "n8n Automation",
    description: "Link the hosted n8n server and map existing workflows.",
    category: "automation",
    implemented: true,
  },
  {
    id: "whatsapp",
    name: "WhatsApp",
    description: "Store WhatsApp Business credentials for later approved messaging.",
    category: "communication",
    implemented: true,
  },
  {
    id: "email",
    name: "Email",
    description: "Configure Resend or SMTP for approved outbound email.",
    category: "communication",
    implemented: true,
  },
  {
    id: "meta_lead_ads",
    name: "Meta Lead Ads",
    description: "Save Meta app credentials and the Facebook Page used for leads.",
    category: "lead_sources",
    implemented: true,
  },
  {
    id: "website",
    name: "Website Leads",
    description: "Secure website enquiry intake with a signing secret.",
    category: "lead_sources",
    implemented: true,
  },
  {
    id: "linkedin",
    name: "LinkedIn",
    description: "LinkedIn lead capture is planned for a later release.",
    category: "social",
    implemented: false,
  },
  {
    id: "social_media",
    name: "Social Media",
    description: "Social publishing and inbox tools are planned for a later release.",
    category: "social",
    implemented: false,
  },
];

export const AI_PROVIDER_DROPDOWN_ORDER: AiProviderId[] = [
  "gemini",
  "openai",
  "grok",
  "groq",
  "anthropic",
  "openrouter",
  "deepseek",
  "mistral",
  "nvidia",
  "custom",
];

export const selectClass =
  "h-10 w-full rounded-xl border border-[#e8dcc8] bg-white px-3 text-sm text-[#3d3428] outline-none focus-visible:border-[#c9a227] focus-visible:ring-3 focus-visible:ring-[#c9a227]/25";

export function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function isImplementedProvider(id: IntegrationCardId): id is IntegrationProvider {
  return id !== "linkedin" && id !== "social_media";
}

export function configKeysForProvider(provider: IntegrationProvider): IntegrationConfigKey[] {
  if (provider === "ai") return [...AI_PROVIDER_IDS];
  return [provider];
}

export function providerHasSecrets(provider: IntegrationProvider, configs: ProviderConfig[]): boolean {
  const map = new Map(configs.map((row) => [row.config_key, row]));
  return configKeysForProvider(provider).some((key) => map.get(key)?.has_secrets);
}

export function cardIsConnected(row: IntegrationRecord | undefined): boolean {
  return row?.display_status === "connected";
}

export function cardStatusLabel(row: IntegrationRecord | undefined, implemented: boolean): string {
  if (!implemented) return "Planned";
  if (!row) return "Not connected";
  if (!row.enabled) return INTEGRATION_DISPLAY_STATUS_LABELS.disabled;
  if (row.paused) return "Paused";
  if (row.display_status === "not_configured") return "Not connected";
  return INTEGRATION_DISPLAY_STATUS_LABELS[row.display_status] ?? "Not connected";
}

export function statusTone(label: string): "connected" | "planned" | "warning" | "neutral" {
  if (label === "Connected") return "connected";
  if (label === "Planned") return "planned";
  if (label === "Connection failed" || label === "Disabled") return "warning";
  return "neutral";
}

export function displayStatusLabel(status: string | undefined): string {
  if (status === "not_configured") return "Not connected";
  return INTEGRATION_DISPLAY_STATUS_LABELS[(status as IntegrationDisplayStatus) || "not_configured"] ?? "Not connected";
}

export function draftHasValues(draft: Record<string, string> | undefined): boolean {
  if (!draft) return false;
  return Object.values(draft).some((value) => value.trim() !== "");
}
