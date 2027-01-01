import { GURU_COMMAND_CAPABILITIES, type GuruCommandCapability, type GuruIntentFields, type GuruIntentResult } from "@/types/guru-command-centre";
import { completeGuruPrompt } from "@/lib/guru/command-centre/providers";
import { resolveRelativeDate } from "@/lib/guru/command-centre/dates";
import { findDirectoryMatches, readCrmDirectory } from "@/lib/guru/command-centre/directory";
import { isBirthmarkBrahmaRequest } from "@/lib/guru/command-centre/isolation";
import { getCapability } from "@/lib/guru/command-centre/registry";
import { canUseCapability } from "@/lib/guru/command-centre/permissions";
import type { GuruCrmActor } from "@/lib/guru/command-centre/actor";
import { extractFields, extractPhone, isValidPhone, likelyBareName } from "@/lib/guru/command-centre/fields";
import { classifySemantically } from "@/lib/guru/command-centre/semanticIntent";
import { GURU_INTENT_INSTRUCTIONS } from "@/lib/guru/command-centre/masterInstructions";
import { GURU_INTENT_JSON_SCHEMA, parseStructuredIntent } from "@/lib/guru/command-centre/intentSchema";
import { vocabularyDigest } from "@/lib/guru/command-centre/vocabulary";
import { detectLanguages, preferredReplyLanguage } from "@/lib/guru/command-centre/language";

export { extractPhone, isValidPhone };

export type IntentContext = {
  actor?: GuruCrmActor | null;
  pending?: GuruIntentResult | null;
  history?: string;
  userId?: string;
  actorRole?: string;
};

export function requiredFieldsFor(action: GuruCommandCapability): string[] {
  if (action === "lead_create") return ["name", "phone"];
  if (action === "lead_search") return ["query"];
  if (action === "college_visit_record") return ["college_name"];
  if (action === "counselling_update" || action === "follow_up_reminder") return ["lead"];
  if (action === "task_assign") return ["task"];
  return [];
}

function fieldValue(fields: GuruIntentFields, key: string): string {
  const value = fields[key as keyof GuruIntentFields];
  return typeof value === "string" ? value.trim() : "";
}

export function missingFieldsFor(action: GuruCommandCapability, fields: GuruIntentFields): string[] {
  return requiredFieldsFor(action).filter((key) => {
    const value = fieldValue(fields, key);
    if (!value) return true;
    if (key === "phone") return !isValidPhone(value);
    return false;
  });
}

export function validateActionFields(intent: GuruIntentResult | null | undefined): {
  ok: boolean;
  missing_fields: string[];
  error: string | null;
} {
  if (!intent) return { ok: false, missing_fields: ["intent"], error: "The proposed action is missing a validated intent." };
  const fields = intent.fields ?? {};
  const missing = missingFieldsFor(intent.action, fields);
  if (intent.action === "lead_create" && fields.phone && !isValidPhone(fields.phone)) {
    if (!missing.includes("phone")) missing.push("phone");
  }
  if (missing.length) {
    return {
      ok: false,
      missing_fields: missing,
      error: `Required fields are missing or invalid: ${missing.join(", ")}. Approval is blocked until they are validated.`,
    };
  }
  if (intent.records.length > 1 && (intent.action === "lead_search" || intent.action === "follow_up_reminder" || intent.action === "counselling_update")) {
    return {
      ok: false,
      missing_fields: ["lead"],
      error: "Several AJ records match. Confirm the exact lead before approval.",
    };
  }
  return { ok: true, missing_fields: [], error: null };
}

function parseJsonIntent(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function isCapability(value: unknown): value is GuruCommandCapability {
  return typeof value === "string" && (GURU_COMMAND_CAPABILITIES as readonly string[]).includes(value);
}

export function validateIntentPayload(payload: Record<string, unknown>): GuruIntentResult | null {
  if (!isCapability(payload.action)) return null;
  if (payload.company && payload.company !== "aj" && payload.company !== "bb") return null;
  if (typeof payload.crm_api === "string" && (payload.crm_api.includes("http") || payload.crm_api.toLowerCase().includes("select "))) {
    return null;
  }
  const capability = getCapability(payload.action);
  if (!capability) return null;
  return {
    action: payload.action,
    company: payload.company === "bb" ? "bb" : "aj",
    records: [],
    required_fields: requiredFieldsFor(payload.action),
    missing_fields: Array.isArray(payload.missing_fields)
      ? payload.missing_fields.filter((item): item is string => typeof item === "string")
      : [],
    fields: {},
    datetime:
      payload.datetime && typeof payload.datetime === "object" && typeof (payload.datetime as { date?: unknown }).date === "string"
        ? { date: (payload.datetime as { date: string }).date, timezone: "Asia/Kolkata" }
        : null,
    requires_approval: capability.requiresApproval,
    crm_api: capability.crmApis[0] ?? null,
    n8n_workflow: capability.n8nWorkflows[0] ?? null,
    clarification: typeof payload.clarification === "string" ? payload.clarification : null,
    invented_details: false,
  };
}

function isFollowUpFill(command: string, pending: GuruIntentResult): boolean {
  if (!pending.missing_fields.length && pending.records.length <= 1) return false;
  const classified = classifySemantically(command, pending.action);
  if (classified.action === pending.action) return true;
  if (classified.kind === "conversation") return true;
  return classified.correction;
}

function clarificationFor(intent: Omit<GuruIntentResult, "clarification">, role: string): string | null {
  if (!canUseCapability(role, intent.action)) return "This role cannot run that workflow.";
  if (intent.missing_fields.length) {
    return `I need ${intent.missing_fields.join(" and ")} before continuing. I will not invent missing contact details.`;
  }
  if (intent.records.length > 1) {
    return "Several AJ records match that name. Please confirm which person you mean.";
  }
  return null;
}

async function resolveIntent(
  command: string,
  role: string,
  action: GuruCommandCapability,
  context: IntentContext | undefined,
  extras?: Partial<GuruIntentResult>,
): Promise<GuruIntentResult> {
  const pending = context?.pending ?? null;
  const capability = getCapability(action) ?? getCapability("crm_lead_analysis")!;
  const directory = await readCrmDirectory(context?.actor);
  const fields = extractFields(command, pending?.fields);
  if (!fields.name && pending && likelyBareName(command)) {
    fields.name = likelyBareName(command) ?? fields.name;
    fields.lead = fields.lead || fields.name;
    fields.query = fields.query || fields.name;
  }
  if (action === "lead_search" && !fields.query) fields.query = command.trim();
  if (action === "task_assign" && !fields.task) fields.task = command.trim();
  if (action === "college_visit_record" && !fields.college_name && pending) fields.college_name = command.trim();
  const query = fields.query || fields.lead || fields.name || fields.phone || "";
  const matches = query ? findDirectoryMatches(directory, query) : pending?.records ?? [];
  const missing = missingFieldsFor(capability.id, fields);
  const draft: Omit<GuruIntentResult, "clarification"> = {
    action: capability.id,
    company: isBirthmarkBrahmaRequest({ command }) ? "bb" : "aj",
    records: matches.map((row) => ({ id: row.id, name: row.name, phone: row.phone })),
    required_fields: requiredFieldsFor(capability.id),
    missing_fields: missing,
    fields,
    datetime: resolveRelativeDate(command) ?? pending?.datetime ?? null,
    requires_approval: capability.requiresApproval,
    crm_api: capability.crmApis[0] ?? null,
    n8n_workflow: capability.n8nWorkflows[0] ?? null,
    invented_details: false,
    goal: extras?.goal,
    languages: extras?.languages ?? detectLanguages(command),
    preferred_language: extras?.preferred_language ?? preferredReplyLanguage(command),
    execution_requested: extras?.execution_requested,
    actions: extras?.actions,
  };
  return { ...draft, clarification: extras?.clarification ?? clarificationFor(draft, role) };
}

export async function detectIntent(command: string, role: string, context?: IntentContext): Promise<GuruIntentResult> {
  const pending = context?.pending && isFollowUpFill(command, context.pending) ? context.pending : null;
  const semantic = classifySemantically(command, pending?.action);
  const fallbackAction = pending?.action ?? semantic.action ?? "crm_lead_analysis";
  const fallback = await resolveIntent(command, role, fallbackAction, { ...context, pending }, {
    languages: semantic.languages,
    execution_requested: semantic.execution_requested,
  });

  const prompt = [
    GURU_INTENT_INSTRUCTIONS,
    `Allowed actions: ${GURU_COMMAND_CAPABILITIES.join(", ")}`,
    "company must be aj or bb.",
    "Do not invent names, phones, or addresses.",
    "Do not include URLs or SQL.",
    `Vocabulary:\n${vocabularyDigest()}`,
    context?.history ? `Recent conversation:\n${context.history}` : "",
    pending ? `Pending intent: ${JSON.stringify({ action: pending.action, missing_fields: pending.missing_fields, fields: pending.fields })}` : "",
    `Command: ${command}`,
  ]
    .filter(Boolean)
    .join("\n");

  const completion = await completeGuruPrompt(prompt, JSON.stringify({ kind: semantic.kind, action: fallback.action, company: fallback.company }), true, context?.userId ?? "system", {
    jsonSchema: GURU_INTENT_JSON_SCHEMA,
    system: GURU_INTENT_INSTRUCTIONS,
    actorRole: context?.actorRole ?? role,
  });
  if (completion.mocked) return fallback;
  const parsed = parseJsonIntent(completion.text);
  const structured = parsed ? parseStructuredIntent({ ...parsed, amounts: parsed.amounts ?? [], actions: parsed.actions ?? [], people: parsed.people ?? [], organizations: parsed.organizations ?? [], missing_fields: parsed.missing_fields ?? [], crm_references: parsed.crm_references ?? [], languages: parsed.languages ?? [], requires_approval: parsed.requires_approval ?? true, execution_requested: parsed.execution_requested ?? true, goal: parsed.goal ?? command }) : null;
  if (!structured || structured.kind === "conversation" || !structured.action) return fallback;
  const validated = validateIntentPayload({
    action: structured.action,
    company: structured.company ?? "aj",
    missing_fields: structured.missing_fields,
    clarification: structured.clarification,
  });
  if (!validated) return fallback;
  if (!canUseCapability(role, validated.action)) {
    return { ...fallback, clarification: "This role cannot run that workflow." };
  }
  const merged = await resolveIntent(command, role, validated.action, { ...context, pending }, {
    goal: structured.goal,
    languages: structured.languages,
    preferred_language: structured.preferred_language ?? preferredReplyLanguage(command),
    execution_requested: structured.execution_requested,
    actions: structured.actions,
    clarification: structured.clarification ?? undefined,
  });
  if (structured.contacts?.name && !merged.fields.name) merged.fields.name = structured.contacts.name;
  if (structured.contacts?.phone && isValidPhone(structured.contacts.phone) && !merged.fields.phone) {
    merged.fields.phone = structured.contacts.phone.replace(/\s+/g, "");
  }
  merged.missing_fields = missingFieldsFor(merged.action, merged.fields);
  merged.clarification = clarificationFor(merged, role) ?? merged.clarification;
  return merged;
}

export function intentFromPreview(preview: Record<string, unknown> | null | undefined): GuruIntentResult | null {
  const raw = preview?.intent;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const payload = raw as Record<string, unknown>;
  const validated = validateIntentPayload({
    action: payload.action,
    company: payload.company,
    missing_fields: payload.missing_fields,
    clarification: payload.clarification,
    crm_api: payload.crm_api,
  });
  if (!validated) return null;
  const fields = payload.fields && typeof payload.fields === "object" && !Array.isArray(payload.fields)
    ? (payload.fields as GuruIntentFields)
    : {};
  const records = Array.isArray(payload.records)
    ? payload.records
        .filter((row): row is { id: string; name: string; phone?: string } => Boolean(row && typeof row === "object" && typeof (row as { id?: unknown }).id === "string"))
        .map((row) => ({ id: row.id, name: typeof row.name === "string" ? row.name : "", phone: typeof row.phone === "string" ? row.phone : undefined }))
    : [];
  const missing = missingFieldsFor(validated.action, fields);
  return {
    ...validated,
    fields,
    records,
    required_fields: requiredFieldsFor(validated.action),
    missing_fields: missing,
    datetime:
      payload.datetime && typeof payload.datetime === "object" && typeof (payload.datetime as { date?: unknown }).date === "string"
        ? { date: (payload.datetime as { date: string }).date, timezone: "Asia/Kolkata" }
        : null,
  };
}
