import type { GuruCapabilityDefinition, GuruCommandCapability } from "@/types/guru-command-centre";

export const GURU_CAPABILITY_REGISTRY: GuruCapabilityDefinition[] = [
  {
    id: "lead_generation",
    label: "Lead generation",
    summary: "Prepare a lead-generation request for the existing CRM gateway and hosted n8n intake workflow.",
    suggestedCommand: "Prepare a website lead generation request for this week's counselling campaign.",
    risk: "workflow",
    requiresApproval: true,
    crmApis: ["/api/v1/integrations/leads", "/api/v1/integrations/leads/intake"],
    n8nWorkflows: ["website-lead-intake"],
    knowledgeCategories: ["courses_and_services", "sales_scripts", "business_rules"],
  },
  {
    id: "crm_lead_analysis",
    label: "CRM lead analysis",
    summary: "Read AJ CRM lead counts and statuses. Does not modify records.",
    suggestedCommand: "Analyse current AJ CRM leads by status and source.",
    risk: "read",
    requiresApproval: false,
    crmApis: ["/api/v1/integrations/leads", "/api/crm/lists"],
    n8nWorkflows: [],
    knowledgeCategories: ["business_rules", "sales_scripts"],
  },
  {
    id: "follow_up_planning",
    label: "Follow-up planning",
    summary: "Draft a follow-up plan. Scheduling a CRM follow-up requires approval and stays dry-run.",
    suggestedCommand: "Plan follow-ups for new and contacted AJ leads due this week.",
    risk: "crm_write",
    requiresApproval: true,
    crmApis: ["/api/v1/integrations/leads/{id}/followups"],
    n8nWorkflows: ["lead-follow-up"],
    knowledgeCategories: ["sales_scripts", "business_rules"],
  },
  {
    id: "whatsapp_draft",
    label: "WhatsApp drafting",
    summary: "Draft a WhatsApp message from published knowledge. Sending requires approval and stays disabled.",
    suggestedCommand: "Draft a WhatsApp follow-up for a new website enquiry.",
    risk: "external_communication",
    requiresApproval: true,
    crmApis: ["/api/v1/integrations/activities"],
    n8nWorkflows: ["whatsapp-draft-review"],
    knowledgeCategories: ["sales_scripts", "templates", "brand_guidelines"],
  },
  {
    id: "email_draft",
    label: "Email drafting",
    summary: "Draft an email from published knowledge. Sending requires approval and stays disabled.",
    suggestedCommand: "Draft an email introducing AJ Academy courses to a new lead.",
    risk: "external_communication",
    requiresApproval: true,
    crmApis: ["/api/v1/integrations/activities", "/api/outreach/send-email"],
    n8nWorkflows: ["email-draft-review"],
    knowledgeCategories: ["templates", "courses_and_services", "brand_guidelines"],
  },
  {
    id: "proposal_preparation",
    label: "Proposal preparation",
    summary: "Prepare a proposal outline from published pricing and course information.",
    suggestedCommand: "Prepare a proposal outline for a digital marketing programme.",
    risk: "draft",
    requiresApproval: false,
    crmApis: ["/api/proposals/list"],
    n8nWorkflows: [],
    knowledgeCategories: ["pricing", "courses_and_services", "templates"],
  },
  {
    id: "daily_business_report",
    label: "Daily business report",
    summary: "Summarise the daily AJ CRM report. Read-only.",
    suggestedCommand: "Prepare today's AJ business report.",
    risk: "read",
    requiresApproval: false,
    crmApis: ["/api/v1/integrations/reports/daily"],
    n8nWorkflows: [],
    knowledgeCategories: ["business_rules", "company_profile"],
  },
  {
    id: "social_content_planning",
    label: "Social media planning",
    summary: "Plan social content from published brand and course information. Publishing requires approval and stays disabled.",
    suggestedCommand: "Plan this week's social media posts for AJ Academy courses.",
    risk: "external_communication",
    requiresApproval: true,
    crmApis: [],
    n8nWorkflows: ["social-content-plan"],
    knowledgeCategories: ["brand_guidelines", "courses_and_services", "company_profile"],
  },
];

const KEYWORDS: Array<{ id: GuruCommandCapability; terms: string[] }> = [
  { id: "whatsapp_draft", terms: ["whatsapp", "wa.me"] },
  { id: "email_draft", terms: ["email draft", "draft email", "email"] },
  { id: "social_content_planning", terms: ["social", "instagram", "facebook", "linkedin", "content plan"] },
  { id: "proposal_preparation", terms: ["proposal", "quotation", "quote"] },
  { id: "daily_business_report", terms: ["daily report", "business report", "today's report", "eod"] },
  { id: "lead_generation", terms: ["lead generation", "generate lead", "new lead", "intake", "campaign lead"] },
  { id: "follow_up_planning", terms: ["follow-up", "follow up", "callback plan"] },
  { id: "crm_lead_analysis", terms: ["analyse", "analyze", "lead analysis", "pipeline", "crm lead"] },
];

export function getCapability(id: string): GuruCapabilityDefinition | null {
  return GURU_CAPABILITY_REGISTRY.find((item) => item.id === id) ?? null;
}

export function classifyCommand(command: string): GuruCapabilityDefinition {
  const text = command.trim().toLowerCase();
  for (const entry of KEYWORDS) {
    if (entry.terms.some((term) => text.includes(term))) {
      return getCapability(entry.id)!;
    }
  }
  return getCapability("crm_lead_analysis")!;
}

export function suggestedCommands() {
  return GURU_CAPABILITY_REGISTRY.map((item) => ({
    capability: item.id,
    label: item.label,
    command: item.suggestedCommand,
  }));
}
