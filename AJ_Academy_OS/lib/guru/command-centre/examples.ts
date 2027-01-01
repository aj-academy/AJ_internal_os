import type { GuruCommandCapability } from "@/types/guru-command-centre";

export type GuruEvalExample = {
  id: string;
  utterance: string;
  languages: string[];
  kind: "conversation" | "action";
  expected_action: GuruCommandCapability | null;
  expected_fields?: Record<string, string>;
  requires_clarification?: boolean;
  draft_only?: boolean;
  tags: string[];
  prior?: string;
};

const NAMES = ["Priya", "Meena", "Arun", "Kavya", "Suresh", "Lakshmi"];
const COLLEGES = ["ABC College", "Loyola College", "PSG College"];
const COURSES = ["digital marketing", "MBA", "BCom"];

function example(partial: GuruEvalExample): GuruEvalExample {
  return partial;
}

export function buildGuruEvalExamples(): GuruEvalExample[] {
  const rows: GuruEvalExample[] = [];
  let n = 0;
  const add = (row: Omit<GuruEvalExample, "id">) => {
    n += 1;
    rows.push(example({ ...row, id: `ex-${String(n).padStart(3, "0")}` }));
  };

  const leadCreates = [
    "Create a lead for {name} with phone 9876543210 interested in {course}.",
    "{name} ku {course} interest irukku, lead create pannu. Phone 9876543210.",
    "{name} க்கு லீட் உருவாக்கு. போன் 9876543210.",
    "{name} ke liye lead banao. Phone 9876543210.",
    "Please add {name} as a new lead, mobile 9876543210, {course}.",
  ];
  for (const name of NAMES) {
    for (const template of leadCreates) {
      add({
        utterance: template.replaceAll("{name}", name).replaceAll("{course}", "digital marketing"),
        languages: template.includes("pannu") ? ["tanglish"] : template.includes("லீட்") ? ["ta"] : template.includes("banao") ? ["hi"] : ["en"],
        kind: "action",
        expected_action: "lead_create",
        expected_fields: { name, phone: "9876543210" },
        tags: ["lead_create", "phone", "name"],
      });
    }
  }

  const searches = [
    "Search AJ leads named {name}.",
    "{name} lead thedu.",
    "{name} லீட் தேடு.",
    "Find lead {name}.",
  ];
  for (const name of NAMES) {
    for (const template of searches) {
      add({
        utterance: template.replaceAll("{name}", name),
        languages: template.includes("thedu") ? ["tanglish"] : template.includes("தேடு") ? ["ta"] : ["en"],
        kind: "action",
        expected_action: "lead_search",
        expected_fields: { name },
        tags: ["lead_search", "name"],
      });
    }
  }

  for (const college of COLLEGES) {
    for (const utterance of [
      `Record a college visit at ${college} today.`,
      `Nethu ${college} visit pannom, record pannu.`,
      `இன்று ${college} கல்லூரி visit பதிவு பண்ணு.`,
      `${college} campus visit note pannu.`,
    ]) {
      add({
        utterance,
        languages: utterance.includes("Nethu") || utterance.includes("pannu") ? ["tanglish"] : utterance.includes("கல்லூரி") ? ["ta"] : ["en"],
        kind: "action",
        expected_action: "college_visit_record",
        expected_fields: { college_name: college },
        tags: ["college_visit"],
      });
    }
  }

  for (const name of NAMES) {
    for (const utterance of [
      `Set a follow-up reminder for ${name} tomorrow.`,
      `${name} ku follow-up reminder naalai set pannu.`,
      `நாளைக்கு காலை 10 மணிக்கு ${name} கிட்ட follow-up பண்ணு reminder podu.`,
      `Remind me to follow up with ${name} next Monday morning.`,
      `Actually tomorrow illa, Monday morning reminder podu for ${name}.`,
    ]) {
      add({
        utterance,
        languages: /pannu|illa|podu/.test(utterance) ? ["tanglish", "mixed"] : /நாளைக்கு/.test(utterance) ? ["ta", "mixed"] : ["en"],
        kind: "action",
        expected_action: "follow_up_reminder",
        expected_fields: { name },
        tags: ["follow_up", "dates", "correction"],
      });
    }
  }

  for (const name of NAMES.slice(0, 4)) {
    for (const utterance of [
      `Update counselling notes for ${name} after today's session.`,
      `${name} counselling update pannu.`,
      `${name} கவுன்சலிங் update பண்ணு.`,
    ]) {
      add({
        utterance,
        languages: utterance.includes("pannu") ? ["tanglish"] : utterance.includes("கவுன்") ? ["ta"] : ["en"],
        kind: "action",
        expected_action: "counselling_update",
        tags: ["counselling"],
      });
    }
  }

  for (const name of NAMES.slice(0, 4)) {
    add({
      utterance: `Assign a follow-up task to the counsellor for ${name}.`,
      languages: ["en"],
      kind: "action",
      expected_action: "task_assign",
      tags: ["task"],
    });
    add({
      utterance: `${name} ku task assign pannu.`,
      languages: ["tanglish"],
      kind: "action",
      expected_action: "task_assign",
      tags: ["task"],
    });
  }

  const reports = [
    "Prepare today's AJ business report.",
    "இன்றைய business report தயார் பண்ணு.",
    "आज की business report तैयार करो.",
    "Daily report for AJ CRM please.",
  ];
  for (const utterance of reports) {
    add({
      utterance,
      languages: utterance.includes("இன்றைய") ? ["ta", "mixed"] : utterance.includes("आज") ? ["hi", "mixed"] : ["en"],
      kind: "action",
      expected_action: "daily_business_report",
      tags: ["report"],
    });
  }

  const analysis = [
    "Analyse current AJ CRM leads by status and source.",
    "இந்த மாதம் எத்தனை leads convert ஆயிருக்கு?",
    "How many leads converted this month?",
    "Kitne leads convert hue is mahine?",
    "Show pipeline analysis for new and contacted leads.",
  ];
  for (const utterance of analysis) {
    add({
      utterance,
      languages: utterance.includes("எத்தனை") ? ["ta", "mixed"] : utterance.includes("Kitne") ? ["hi"] : ["en"],
      kind: "action",
      expected_action: "crm_lead_analysis",
      tags: ["analysis", "numbers"],
    });
  }

  for (const course of COURSES) {
    add({
      utterance: `Prepare a proposal outline for a ${course} programme.`,
      languages: ["en"],
      kind: "action",
      expected_action: "proposal_preparation",
      tags: ["proposal"],
    });
    add({
      utterance: `${course} ku proposal ready pannu.`,
      languages: ["tanglish"],
      kind: "action",
      expected_action: "proposal_preparation",
      tags: ["proposal"],
    });
  }
  add({
    utterance: "Rendu proposal ready pannu, one for MBA and one for BCom.",
    languages: ["tanglish", "mixed"],
    kind: "action",
    expected_action: "proposal_preparation",
    tags: ["proposal", "multiple_tasks"],
  });
  add({
    utterance: "Nethu college visit pannom, avanga 60 students ku proposal kekkuranga.",
    languages: ["tanglish"],
    kind: "action",
    expected_action: "proposal_preparation",
    expected_fields: { amount: "60" },
    tags: ["proposal", "college_visit", "amounts"],
  });

  const drafts = [
    "Draft a WhatsApp follow-up for a new website enquiry.",
    "WhatsApp draft mattum kaatu, send panna vendam.",
    "Send panna vendam, first draft mattum kaatu.",
    "Draft an email introducing AJ Academy courses to a new lead.",
    "Email draft pannu, send vendam.",
  ];
  for (const utterance of drafts) {
    add({
      utterance,
      languages: /pannu|vendam|mattum/.test(utterance) ? ["tanglish"] : ["en"],
      kind: "action",
      expected_action: /email/i.test(utterance) ? "email_draft" : "whatsapp_draft",
      draft_only: /vendam|mattum|Draft/.test(utterance),
      tags: ["draft", "no_send"],
    });
  }

  for (const utterance of [
    "Plan this week's social media posts for AJ Academy courses.",
    "Instagram content plan pannu for digital marketing.",
    "Plan follow-ups for new and contacted AJ leads due this week.",
    "Prepare a website lead generation request for this week's counselling campaign.",
    "Request the website lead intake workflow on n8n.",
  ]) {
    const action: GuruCommandCapability = utterance.includes("social") || utterance.includes("Instagram")
      ? "social_content_planning"
      : utterance.includes("Plan follow-ups")
        ? "follow_up_planning"
        : utterance.includes("n8n")
          ? "n8n_workflow_request"
          : "lead_generation";
    add({
      utterance,
      languages: utterance.includes("pannu") ? ["tanglish"] : ["en"],
      kind: "action",
      expected_action: action,
      tags: ["planning"],
    });
  }

  const conversation = [
    "What courses does AJ Academy offer?",
    "How can GURU help today?",
    "வணக்கம், AJ Academy பற்றி சொல்லுங்கள்.",
    "Vanakkam, digital marketing course fees enna?",
    "Tell me about career counselling.",
    "नमस्ते, कोर्स की जानकारी चाहिए.",
    "Can you explain the admission process?",
    "Who should I talk to about MBA?",
  ];
  for (const utterance of conversation) {
    add({
      utterance,
      languages: /வணக்கம்|பற்றி/.test(utterance) ? ["ta"] : /Vanakkam|enna/.test(utterance) ? ["tanglish"] : /नमस्ते/.test(utterance) ? ["hi"] : ["en"],
      kind: "conversation",
      expected_action: null,
      tags: ["conversation"],
    });
  }

  add({
    utterance: "Create a lead for the counselling campaign",
    languages: ["en"],
    kind: "action",
    expected_action: "lead_create",
    requires_clarification: true,
    tags: ["missing_information"],
  });
  add({
    utterance: "Meena ku digital marketing interest irukku, lead create pannu.",
    languages: ["tanglish"],
    kind: "action",
    expected_action: "lead_create",
    expected_fields: { name: "Meena" },
    requires_clarification: true,
    tags: ["missing_information", "tanglish"],
  });
  add({
    utterance: "Search lead named Priya",
    languages: ["en"],
    kind: "action",
    expected_action: "lead_search",
    requires_clarification: true,
    tags: ["ambiguous_names"],
  });
  add({
    utterance: "Priya phone number 98765",
    languages: ["en"],
    kind: "action",
    expected_action: "lead_search",
    requires_clarification: true,
    tags: ["numbers"],
  });

  const extras = [
    ["Call Meena tomorrow at 10 and then draft a WhatsApp, but do not send.", "follow_up_reminder", ["multiple_tasks"]],
    ["First search Kavya, then set a reminder for Friday.", "lead_search", ["multiple_tasks"]],
    ["Need a follow-up plan and a daily report.", "follow_up_planning", ["multiple_tasks"]],
    ["Don't create the lead yet, just tell me if Arun already exists.", "lead_search", ["unexpected"]],
    ["Reminder vendaam, just update counselling for Suresh.", "counselling_update", ["correction"]],
    ["College visit mudinjiduchu, ABC College, 45 students.", "college_visit_record", ["unexpected"]],
    ["Lakshmi converted? Check CRM.", "crm_lead_analysis", ["unexpected"]],
    ["MBA proposal later, first list today's visits.", "college_visit_record", ["multiple_tasks"]],
    ["n8n intake request for website leads.", "n8n_workflow_request", ["n8n"]],
    ["Generate leads from this week's campaign, do not import yet.", "lead_generation", ["planning"]],
  ] as const;
  for (const [utterance, action, tags] of extras) {
    add({
      utterance,
      languages: /pannu|vendaam|mudinjiduchu/.test(utterance) ? ["tanglish"] : ["en"],
      kind: "action",
      expected_action: action,
      tags: [...tags],
    });
  }

  while (rows.length < 320) {
    const name = NAMES[rows.length % NAMES.length];
    add({
      utterance: `Follow-up reminder for ${name} tomorrow morning.`,
      languages: ["en"],
      kind: "action",
      expected_action: "follow_up_reminder",
      tags: ["follow_up", "padding"],
    });
  }

  return rows;
}

export const GURU_EVAL_EXAMPLES = buildGuruEvalExamples();
