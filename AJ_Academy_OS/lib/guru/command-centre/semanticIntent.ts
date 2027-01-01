import type { GuruCommandCapability } from "@/types/guru-command-centre";
import { detectLanguages } from "@/lib/guru/command-centre/language";

export type SemanticKind = "conversation" | "action";

export type SemanticClassification = {
  kind: SemanticKind;
  action: GuruCommandCapability | null;
  execution_requested: boolean;
  draft_only: boolean;
  correction: boolean;
  languages: ReturnType<typeof detectLanguages>;
  scores: Record<string, number>;
};

type Feature = { action: GuruCommandCapability; weight: number; patterns: RegExp[] };

const FEATURES: Feature[] = [
  {
    action: "whatsapp_draft",
    weight: 6,
    patterns: [/whats?app/i, /வாட்ஸ்அப்/, /wa\.me/i, /send panna vendam/i, /draft mattum/i],
  },
  {
    action: "email_draft",
    weight: 6,
    patterns: [/\bemail\b/i, /மின்னஞ்சல்/, /mail draft/i],
  },
  {
    action: "social_content_planning",
    weight: 6,
    patterns: [/\bsocial\b/i, /instagram/i, /facebook/i, /linkedin/i, /content plan/i, /posts?\b/i],
  },
  {
    action: "proposal_preparation",
    weight: 6,
    patterns: [/proposal/i, /quotation/i, /\bquote\b/i, /முன்மொழிவு/],
  },
  {
    action: "daily_business_report",
    weight: 6,
    patterns: [/daily report/i, /business report/i, /today'?s report/i, /\beod\b/i, /அறிக்கை/, /रिपोर्ट/],
  },
  {
    action: "lead_create",
    weight: 7,
    patterns: [
      /create (a )?lead/i,
      /new lead/i,
      /lead create/i,
      /லீட் உருவாக்கு/,
      /lead pannu/i,
      /lead create pannu/i,
      /लीड बना/i,
    ],
  },
  {
    action: "college_visit_record",
    weight: 7,
    patterns: [/college visit/i, /campus visit/i, /கல்லூரி/, /visit பதிவு/, /visit pann/i],
  },
  {
    action: "counselling_update",
    weight: 6,
    patterns: [/counselling update/i, /counseling update/i, /counselling notes/i, /counseling notes/i, /கவுன்சலிங்/, /session notes/i],
  },
  {
    action: "follow_up_reminder",
    weight: 7,
    patterns: [/reminder/i, /follow-up reminder/i, /நினைவூட்டல்/, /reminder podu/i, /naalai follow/i],
  },
  {
    action: "task_assign",
    weight: 6,
    patterns: [/assign task/i, /task assign/i, /பணி/, /\btask\b/i],
  },
  {
    action: "n8n_workflow_request",
    weight: 6,
    patterns: [/\bn8n\b/i, /workflow request/i, /website-lead-intake/i],
  },
  {
    action: "lead_search",
    weight: 6,
    patterns: [/search lead/i, /find lead/i, /லீட் தேடு/, /lead thedu/i, /search .*lead/i, /named /i],
  },
  {
    action: "lead_generation",
    weight: 6,
    patterns: [/lead generation/i, /generate lead/i, /campaign lead/i, /intake/i],
  },
  {
    action: "follow_up_planning",
    weight: 5,
    patterns: [/follow-up/i, /follow up/i, /callback plan/i, /follow-up பண்ணு/, /follow up pannu/i],
  },
  {
    action: "crm_lead_analysis",
    weight: 5,
    patterns: [/analyse/i, /analyze/i, /lead analysis/i, /pipeline/i, /crm lead/i, /எத்தனை leads/i, /kitne leads/i, /convert/i],
  },
];

const CONVERSATION_PATTERNS = [
  /^(hi|hello|hey|vanakkam|வணக்கம்|नमस्ते)\b/i,
  /what courses/i,
  /which courses/i,
  /how (can|does|do)/i,
  /tell me about/i,
  /என்ன course/i,
  /क्या कोर्स/i,
  /\?$/,
];

const CORRECTION_PATTERNS = [/actually/i, /instead/i, /illa/i, /vendam/i, /not tomorrow/i, /மாற்ற/];
const DRAFT_ONLY_PATTERNS = [/draft mattum/i, /first draft/i, /send panna vendam/i, /only draft/i, /plan only/i, /do not send/i];

function scoreText(command: string): Record<string, number> {
  const scores: Record<string, number> = {};
  for (const feature of FEATURES) {
    if (feature.patterns.some((pattern) => pattern.test(command))) {
      scores[feature.action] = feature.weight;
    }
  }
  if (/follow[- ]?up/i.test(command) && /reminder|podu|set pannu|naalai|tomorrow|monday/i.test(command)) {
    scores.follow_up_reminder = (scores.follow_up_reminder ?? 0) + 8;
  }
  if (/create|pannu|உருவாக்கு|banao/i.test(command) && /lead|லீட்/i.test(command)) {
    scores.lead_create = (scores.lead_create ?? 0) + 6;
  }
  if (/college|கல்லூரி|campus/i.test(command) && /visit|பதிவு/i.test(command)) {
    scores.college_visit_record = (scores.college_visit_record ?? 0) + 6;
  }
  if (/proposal/i.test(command) && /ready|pannu|prepare|draft|kekkuranga|கேக்குறாங்க/i.test(command)) {
    scores.proposal_preparation = (scores.proposal_preparation ?? 0) + 10;
  }
  if (/\bemail\b/i.test(command) && /draft|introduc/i.test(command)) {
    scores.email_draft = (scores.email_draft ?? 0) + 10;
    scores.lead_create = Math.max(0, (scores.lead_create ?? 0) - 8);
  }
  if (/phone number/i.test(command) || /already exists/i.test(command)) {
    scores.lead_search = (scores.lead_search ?? 0) + 10;
  }
  if (/don't create|do not create|vendaam|vendam/i.test(command) && /counselling|counseling/i.test(command)) {
    scores.counselling_update = (scores.counselling_update ?? 0) + 12;
    scores.follow_up_reminder = Math.max(0, (scores.follow_up_reminder ?? 0) - 8);
  }
  if (/first search/i.test(command)) {
    scores.lead_search = (scores.lead_search ?? 0) + 12;
  }
  if (/follow-up plan/i.test(command)) {
    scores.follow_up_planning = (scores.follow_up_planning ?? 0) + 12;
  }
  if (/list today's visits|today's visits/i.test(command)) {
    scores.college_visit_record = (scores.college_visit_record ?? 0) + 12;
  }
  if (/follow[- ]?up/i.test(command) && /(tomorrow|naalai|monday|மணி|கிட்ட|kitta|reminder)/i.test(command)) {
    scores.follow_up_reminder = (scores.follow_up_reminder ?? 0) + 8;
  }
  if (/\bcall\b/i.test(command) && /tomorrow|monday|reminder/i.test(command)) {
    scores.follow_up_reminder = (scores.follow_up_reminder ?? 0) + 10;
  }
  return scores;
}

export function classifySemantically(command: string, pendingAction?: GuruCommandCapability | null): SemanticClassification {
  const text = command.trim();
  const languages = detectLanguages(text);
  const correction = CORRECTION_PATTERNS.some((pattern) => pattern.test(text));
  const draftOnly = DRAFT_ONLY_PATTERNS.some((pattern) => pattern.test(text));
  const scores = scoreText(text);
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  let action = (ranked[0]?.[0] as GuruCommandCapability | undefined) ?? null;
  if (correction && pendingAction) action = pendingAction;
  if (draftOnly && /whats?app|message/i.test(text) && !/\bcall\b/i.test(text)) action = "whatsapp_draft";
  if (draftOnly && /email/i.test(text)) action = "email_draft";
  const conversational =
    !action &&
    (CONVERSATION_PATTERNS.some((pattern) => pattern.test(text)) ||
      (!/lead|crm|visit|proposal|reminder|whatsapp|email|task|report|n8n|follow/i.test(text) && text.split(/\s+/).length <= 12));
  if (conversational) {
    return {
      kind: "conversation",
      action: null,
      execution_requested: false,
      draft_only: false,
      correction,
      languages,
      scores,
    };
  }
  if (!action) {
    return {
      kind: "conversation",
      action: null,
      execution_requested: false,
      draft_only: false,
      correction,
      languages,
      scores,
    };
  }
  return {
    kind: "action",
    action,
    execution_requested: !draftOnly,
    draft_only: draftOnly,
    correction,
    languages,
    scores,
  };
}
