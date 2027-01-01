export const GURU_COMMAND_CAPABILITIES = [
  "lead_generation",
  "lead_create",
  "lead_search",
  "college_visit_record",
  "counselling_update",
  "follow_up_reminder",
  "task_assign",
  "n8n_workflow_request",
  "crm_lead_analysis",
  "follow_up_planning",
  "whatsapp_draft",
  "email_draft",
  "proposal_preparation",
  "daily_business_report",
  "social_content_planning",
] as const;

export type GuruCommandCapability = (typeof GURU_COMMAND_CAPABILITIES)[number];

export type GuruCommandRisk = "read" | "draft" | "crm_write" | "external_communication" | "workflow";

export type GuruCommandActionStatus =
  | "proposed"
  | "approved"
  | "rejected"
  | "cancelled"
  | "executed"
  | "blocked";

export type GuruCommandDecision = "approve" | "reject" | "cancel";

export type GuruCapabilityDefinition = {
  id: GuruCommandCapability;
  label: string;
  summary: string;
  suggestedCommand: string;
  risk: GuruCommandRisk;
  requiresApproval: boolean;
  crmApis: string[];
  n8nWorkflows: string[];
  knowledgeCategories: string[];
};

export type GuruCommandSession = {
  id: string;
  brand: "aj";
  title: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type GuruCommandMessage = {
  id: string;
  session_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  capability: GuruCommandCapability | null;
  mocked: boolean;
  provider: string | null;
  created_at: string;
};

export type GuruCommandAction = {
  id: string;
  session_id: string;
  message_id: string | null;
  capability: GuruCommandCapability;
  title: string;
  preview: Record<string, unknown>;
  risk: GuruCommandRisk;
  requires_approval: boolean;
  status: GuruCommandActionStatus;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
};

export type GuruCommandExecution = {
  id: string;
  session_id: string;
  action_id: string | null;
  status: "completed" | "blocked" | "failed";
  mocked: boolean;
  live_writes: boolean;
  outbound_communication: boolean;
  workflow_triggered: boolean;
  result: Record<string, unknown>;
  safe_error: string | null;
  created_by: string | null;
  created_at: string;
};

export type GuruPublishedKnowledge = {
  id: string;
  title: string;
  category: string;
  content: string;
};

export type GuruCrmSnapshot = {
  mocked: boolean;
  leads_total: number;
  leads_by_status: Record<string, number>;
  followups_pending: number;
  source: "crm" | "mock";
};

export type GuruProviderStatus = {
  openai_configured: boolean;
  grok_configured: boolean;
  gemini_configured: boolean;
  configured_providers: string[];
  default_provider: string;
  live_calls_enabled: boolean;
  live_ai_pilot_enabled: boolean;
  live_writes_enabled: boolean;
  active_provider: string;
  live_block_reason: string | null;
  ai_activation: {
    ai_integration_enabled: boolean;
    gemini_connected: boolean;
    conversation_model_ready: boolean;
    transcription_model_ready: boolean;
    live_ai_pilot_approved: boolean;
    live_provider_calls_allowed: boolean;
    default_provider: string;
    conversation_model: string;
    transcription_model: string;
  };
};

export type GuruIntentFields = {
  name?: string;
  phone?: string;
  query?: string;
  college_name?: string;
  lead?: string;
  task?: string;
  course?: string;
  amount?: string;
  time?: string;
};

export type GuruIntentResult = {
  action: GuruCommandCapability;
  company: "aj" | "bb";
  records: Array<{ id: string; name: string; phone?: string }>;
  required_fields: string[];
  missing_fields: string[];
  fields: GuruIntentFields;
  datetime: { date: string; timezone: "Asia/Kolkata" } | null;
  requires_approval: boolean;
  crm_api: string | null;
  n8n_workflow: string | null;
  clarification: string | null;
  invented_details: false;
  goal?: string;
  languages?: string[];
  preferred_language?: string;
  execution_requested?: boolean;
  actions?: string[];
};
