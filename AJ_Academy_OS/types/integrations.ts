export const INTEGRATION_PROVIDERS = [
  "n8n",
  "meta_lead_ads",
  "whatsapp",
  "email",
  "website",
  "ai",
] as const;

export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export const INTEGRATION_PROVIDER_LABELS: Record<IntegrationProvider, string> = {
  n8n: "n8n",
  meta_lead_ads: "Meta Lead Ads",
  whatsapp: "WhatsApp",
  email: "Email",
  website: "Website leads",
  ai: "AI providers",
};

export const INTEGRATION_PROVIDER_DESCRIPTIONS: Record<IntegrationProvider, string> = {
  n8n: "Workflow orchestration. No n8n URL or signing secret is used in this phase.",
  meta_lead_ads: "Meta Lead Ads intake. No Graph API or webhook is connected in this phase.",
  whatsapp: "WhatsApp Business Cloud API. Staff wa.me compose in CRM is unchanged and separate.",
  email: "Provider email automation. Existing staff outreach send is unchanged and separate.",
  website: "Website enquiry intake. No public form endpoint is connected in this phase.",
  ai: "GURU model providers. Knowledge Base remains admin-only; no model is called.",
};

export type IntegrationConnectionStatus = "not_connected" | "pending" | "connected" | "error";

export type IntegrationRecord = {
  id: string;
  provider: IntegrationProvider;
  display_name: string;
  enabled: boolean;
  paused: boolean;
  test_mode: true;
  connection_status: "not_connected";
  last_health_check_at: null;
  last_health_status: null;
  updated_at: string;
  connected: false;
  connection_label: string;
};

export type IntegrationRunStatus =
  | "received"
  | "processed"
  | "duplicate"
  | "failed"
  | "paused"
  | "skipped";

export type IntegrationRunRecord = {
  id: string;
  provider: IntegrationProvider;
  direction: "in" | "out" | "admin";
  event_name: string;
  correlation_id: string | null;
  status: IntegrationRunStatus;
  safe_error: string | null;
  created_at: string;
  processed_at: string | null;
};

export const NOT_CONNECTED_LABEL =
  "Not connected — a provider connection and health check are not implemented yet.";
