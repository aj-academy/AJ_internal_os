import type { GuruCapabilityDefinition, GuruCommandCapability } from "@/types/guru-command-centre";

export const GURU_CAPABILITY_REGISTRY: GuruCapabilityDefinition[] = [
  {
    id: "lead_create",
    label: "Create lead",
    summary: "Prepare a new AJ lead from a spoken or typed command. Missing contact details are never invented.",
    suggestedCommand: "Create a lead for Priya with phone 9876543210 interested in digital marketing.",
    risk: "crm_write",
    requiresApproval: true,
    crmApis: ["/api/v1/integrations/leads"],
    n8nWorkflows: [],
    knowledgeCategories: ["courses_and_services", "business_rules"],
  },
  {
    id: "lead_search",
    label: "Search leads",
    summary: "Search existing AJ leads by name or phone. Read-only.",
    suggestedCommand: "Search AJ leads named Priya.",
    risk: "read",
    requiresApproval: false,
    crmApis: ["/api/crm/lists", "/api/v1/integrations/leads"],
    n8nWorkflows: [],
    knowledgeCategories: ["business_rules"],
  },
  {
    id: "college_visit_record",
    label: "Record college visit",
    summary: "Prepare a college visit update through the existing college visits API.",
    suggestedCommand: "Record a college visit at ABC College today.",
    risk: "crm_write",
    requiresApproval: true,
    crmApis: ["/api/college-visits"],
    n8nWorkflows: [],
    knowledgeCategories: ["business_rules"],
  },
  {
    id: "counselling_update",
    label: "Counselling update",
    summary: "Prepare a counselling status update for an existing AJ lead.",
    suggestedCommand: "Update counselling notes for Priya after today's session.",
    risk: "crm_write",
    requiresApproval: true,
    crmApis: ["/api/leads/call/complete"],
    n8nWorkflows: [],
    knowledgeCategories: ["sales_scripts", "business_rules"],
  },
  {
    id: "follow_up_reminder",
    label: "Follow-up reminder",
    summary: "Prepare a follow-up reminder in Asia/Kolkata. Scheduling requires approval.",
    suggestedCommand: "Set a follow-up reminder for Priya tomorrow.",
    risk: "crm_write",
    requiresApproval: true,
    crmApis: ["/api/reminders", "/api/v1/integrations/leads/{id}/followups"],
    n8nWorkflows: ["lead-follow-up"],
    knowledgeCategories: ["sales_scripts"],
  },
  {
    id: "task_assign",
    label: "Assign task",
    summary: "Prepare a task assignment using existing task APIs.",
    suggestedCommand: "Assign a follow-up task to the counsellor for Priya.",
    risk: "crm_write",
    requiresApproval: true,
    crmApis: ["/api/v1/integrations/tasks"],
    n8nWorkflows: [],
    knowledgeCategories: ["business_rules"],
  },
  {
    id: "n8n_workflow_request",
    label: "Request n8n workflow",
    summary: "Request an already registered hosted n8n workflow. Execution stays gated.",
    suggestedCommand: "Request the website lead intake workflow.",
    risk: "workflow",
    requiresApproval: true,
    crmApis: ["/api/v1/integrations/n8n/events"],
    n8nWorkflows: ["website-lead-intake"],
    knowledgeCategories: ["business_rules"],
  },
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
  { id: "whatsapp_draft", terms: ["whatsapp", "wa.me", "வாட்ஸ்அப்", "வ्हाट्सऐप"] },
  { id: "email_draft", terms: ["email draft", "draft email", "email", "மின்னஞ்சல்"] },
  { id: "social_content_planning", terms: ["social", "instagram", "facebook", "linkedin", "content plan"] },
  { id: "proposal_preparation", terms: ["proposal", "quotation", "quote"] },
  { id: "daily_business_report", terms: ["daily report", "business report", "today's report", "eod", "அறிக்கை"] },
  { id: "lead_create", terms: ["create lead", "create a lead", "new lead", "lead create", "லீட் உருவாக்கு", "lead pannu"] },
  { id: "college_visit_record", terms: ["college visit", "கல்லூரி", "college visit pannu", "campus visit"] },
  { id: "counselling_update", terms: ["counselling update", "counseling update", "கவுன்சலிங்"] },
  { id: "follow_up_reminder", terms: ["reminder", "follow-up reminder", "நினைவூட்டல்", "naalai follow"] },
  { id: "task_assign", terms: ["assign task", "task assign", "பணி"] },
  { id: "n8n_workflow_request", terms: ["n8n", "workflow request", "website-lead-intake"] },
  { id: "lead_search", terms: ["search lead", "find lead", "லீட் தேடு", "lead thedu"] },
  { id: "lead_generation", terms: ["lead generation", "generate lead", "intake", "campaign lead"] },
  { id: "follow_up_planning", terms: ["follow-up", "follow up", "callback plan"] },
  { id: "crm_lead_analysis", terms: ["analyse", "analyze", "lead analysis", "pipeline", "crm lead"] },
];

export function getCapability(id: string): GuruCapabilityDefinition | null {
  return GURU_CAPABILITY_REGISTRY.find((item) => item.id === id) ?? null;
}

export function matchedCapability(command: string): GuruCapabilityDefinition | null {
  const text = command.trim().toLowerCase();
  for (const entry of KEYWORDS) {
    if (entry.terms.some((term) => text.includes(term))) {
      return getCapability(entry.id)!;
    }
  }
  return null;
}

export function classifyCommand(command: string): GuruCapabilityDefinition {
  return matchedCapability(command) ?? getCapability("crm_lead_analysis")!;
}

export function isConversationalCommand(command: string): boolean {
  return matchedCapability(command) == null;
}

function commandCards(items: GuruCapabilityDefinition[]) {
  return items.map((item) => ({
    capability: item.id,
    label: item.label,
    command: item.suggestedCommand,
  }));
}

export function suggestedCommands() {
  return commandCards(GURU_CAPABILITY_REGISTRY.slice(0, 4));
}

export function capabilityCommands() {
  return commandCards(GURU_CAPABILITY_REGISTRY);
}
