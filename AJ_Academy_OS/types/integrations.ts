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
  n8n: "Connect the separately hosted n8n server. Workflows stay outside the CRM and are not rebuilt here.",
  meta_lead_ads: "Meta Lead Ads credentials and connection test. Lead import still requires later approval.",
  whatsapp: "WhatsApp Business Cloud API configuration. Test connection does not send messages.",
  email: "Provider email configuration. Test connection does not send email. Staff outreach send is unchanged.",
  website: "Website enquiry intake configuration. Test connection does not create leads.",
  ai: "Provider-independent GURU AI credentials, discovered models, assignments, and cost controls. Live Command Centre calls stay gated.",
};

export type IntegrationConnectionStatus =
  | "not_connected"
  | "not_configured"
  | "configured"
  | "pending"
  | "connected"
  | "connection_failed"
  | "error";

export type IntegrationDisplayStatus =
  | "not_configured"
  | "configured"
  | "connected"
  | "connection_failed"
  | "disabled";

export type IntegrationRecord = {
  id: string;
  provider: IntegrationProvider;
  display_name: string;
  enabled: boolean;
  paused: boolean;
  test_mode: true;
  connection_status: IntegrationConnectionStatus;
  last_health_check_at: string | null;
  last_health_status: string | null;
  updated_at: string;
  connected: boolean;
  connection_label: string;
  display_status: IntegrationDisplayStatus;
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

export const NOT_CONNECTED_LABEL = "Not configured — save credentials, then run Test Connection.";
