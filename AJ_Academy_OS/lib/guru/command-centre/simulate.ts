import type {
  GuruCapabilityDefinition,
  GuruCrmSnapshot,
  GuruPublishedKnowledge,
} from "@/types/guru-command-centre";

function knowledgeDigest(entries: GuruPublishedKnowledge[]): string {
  if (!entries.length) {
    return "No published Knowledge Base entries were available. Drafts stay generic until AJ knowledge is published.";
  }
  return entries
    .slice(0, 4)
    .map((entry) => `- ${entry.title} (${entry.category}): ${entry.content.slice(0, 180)}`)
    .join("\n");
}

function crmDigest(snapshot: GuruCrmSnapshot): string {
  const statuses = Object.entries(snapshot.leads_by_status)
    .map(([status, count]) => `${status}: ${count}`)
    .join(", ");
  const source = snapshot.mocked ? "mock CRM snapshot" : "AJ CRM read";
  return `${source}. Leads: ${snapshot.leads_total}. Pending follow-ups: ${snapshot.followups_pending}. Status mix: ${statuses || "none"}.`;
}

export function buildMockReply(
  command: string,
  capability: GuruCapabilityDefinition,
  knowledge: GuruPublishedKnowledge[],
  snapshot: GuruCrmSnapshot,
): { reply: string; preview: Record<string, unknown> } {
  const knowledgeText = knowledgeDigest(knowledge);
  const crmText = crmDigest(snapshot);
  const header = `Mock result for ${capability.label}. No external message was sent and no CRM record was changed.`;

  if (capability.id === "crm_lead_analysis") {
    return {
      reply: `${header}\n\n${crmText}\n\nPublished knowledge used:\n${knowledgeText}`,
      preview: { type: "analysis", crm: snapshot, knowledge_titles: knowledge.map((row) => row.title) },
    };
  }
  if (capability.id === "daily_business_report") {
    return {
      reply: `${header}\n\nDaily AJ report\n${crmText}\n\nPublished knowledge used:\n${knowledgeText}`,
      preview: { type: "report", crm: snapshot },
    };
  }
  if (capability.id === "proposal_preparation") {
    return {
      reply: `${header}\n\nProposal outline\n1. AJ Academy introduction\n2. Recommended programme\n3. Published pricing notes\n4. Next counselling step\n\n${knowledgeText}`,
      preview: { type: "proposal", outline: ["Introduction", "Programme", "Pricing", "Next step"] },
    };
  }
  if (capability.id === "whatsapp_draft" || capability.id === "email_draft") {
    const channel = capability.id === "whatsapp_draft" ? "WhatsApp" : "Email";
    const draft = `${channel} draft for AJ Academy:\nHello, thank you for your interest in AJ Academy. A counsellor can share course options and the next admission step.`;
    return {
      reply: `${header}\n\n${draft}\n\nApproval is required before any send. Sending remains disabled in this phase.\n\n${knowledgeText}`,
      preview: { type: "draft", channel: channel.toLowerCase(), draft, send: false },
    };
  }
  if (capability.id === "follow_up_planning") {
    return {
      reply: `${header}\n\nFollow-up plan\n- Review new leads today\n- Call contacted leads within 24 hours\n- Do not schedule Admitted, Lost, or Not Interested leads\n\n${crmText}\n\n${knowledgeText}`,
      preview: {
        type: "follow_up_plan",
        steps: ["Review new leads", "Call contacted leads", "Skip closed statuses"],
        crm_write: false,
      },
    };
  }
  if (
    capability.id === "lead_create" ||
    capability.id === "lead_search" ||
    capability.id === "college_visit_record" ||
    capability.id === "counselling_update" ||
    capability.id === "follow_up_reminder" ||
    capability.id === "task_assign" ||
    capability.id === "n8n_workflow_request"
  ) {
    return {
      reply: `${header}\n\n${capability.summary}\n\nCommand: ${command}\n\nApproval is required before any CRM write or workflow execution. Missing details are never invented.\n\n${knowledgeText}`,
      preview: {
        type: capability.id,
        crm_apis: capability.crmApis,
        n8n_workflows: capability.n8nWorkflows,
        live_writes: false,
      },
    };
  }
  if (capability.id === "lead_generation") {
    return {
      reply: `${header}\n\nLead generation request prepared for the existing website intake gateway and hosted n8n workflow. Execution stays blocked until approval, and this phase records a dry-run only.\n\nCommand: ${command}\n\n${knowledgeText}`,
      preview: {
        type: "lead_generation",
        crm_api: "/api/v1/integrations/leads/intake",
        n8n_workflow: "website-lead-intake",
        live_writes: false,
      },
    };
  }
  return {
    reply: `${header}\n\nWeekly social plan\n- Course spotlight\n- Student counselling reminder\n- Brand-safe call to enquire\n\nPublishing stays disabled.\n\n${knowledgeText}`,
    preview: { type: "social_plan", posts: 3, publish: false },
  };
}

export function buildConversationalMockReply(command: string, knowledge: GuruPublishedKnowledge[]): { reply: string; preview: Record<string, unknown> } {
  const knowledgeText = knowledgeDigest(knowledge);
  return {
    reply: `Mock result. I can answer AJ Academy questions, draft messages, and prepare approved business actions.\n\nYou asked: ${command}\n\nPublished knowledge used:\n${knowledgeText}\n\nNo CRM record was changed and no message was sent.`,
    preview: { type: "conversation" },
  };
}

export function conversationDigest(messages: Array<{ role: string; content: string }>): string {
  if (!messages.length) return "";
  return messages
    .slice(-8)
    .map((message) => `${message.role}: ${message.content.slice(0, 400)}`)
    .join("\n");
}

export function buildProviderPrompt(
  command: string,
  capability: GuruCapabilityDefinition,
  knowledge: GuruPublishedKnowledge[],
  snapshot: GuruCrmSnapshot,
  history = "",
): string {
  return [
    `Capability: ${capability.label}`,
    history ? `Recent conversation:\n${history}` : "",
    `Command: ${command}`,
    crmDigest(snapshot),
    "Published AJ knowledge:",
    knowledgeDigest(knowledge),
    "Return a concise operational answer. Ask a natural clarification question when required information is missing. Do not claim that a message was sent or a CRM write occurred.",
  ]
    .filter(Boolean)
    .join("\n");
}
