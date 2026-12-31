import { GURU_COMMAND_CAPABILITIES, type GuruCommandCapability, type GuruIntentFields, type GuruIntentResult } from "@/types/guru-command-centre";
import { completeGuruPrompt } from "@/lib/guru/command-centre/providers";
import { resolveRelativeDate } from "@/lib/guru/command-centre/dates";
import { findDirectoryMatches, readCrmDirectory } from "@/lib/guru/command-centre/directory";
import { isBirthmarkBrahmaRequest } from "@/lib/guru/command-centre/isolation";
import { classifyCommand, getCapability } from "@/lib/guru/command-centre/registry";
import { canUseCapability } from "@/lib/guru/command-centre/permissions";
import type { GuruCrmActor } from "@/lib/guru/command-centre/actor";

const PHONE = /(?:\+91[\s-]?)?[6-9]\d{9}/;

export type IntentContext = {
  actor?: GuruCrmActor | null;
  pending?: GuruIntentResult | null;
};

export function extractPhone(command: string): string | null {
  const match = command.replace(/\s+/g, "").match(PHONE);
  return match ? match[0] : null;
}

export function isValidPhone(value: string | undefined): boolean {
  if (!value) return false;
  return PHONE.test(value.replace(/\s+/g, ""));
}

function extractName(command: string): string | null {
  const match = command.match(/\b(?:for|named|to)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
  if (match) return match[1];
  const tamil = command.match(/(?:க்கு|பெயர்|peyar|peru)\s*([A-Za-z][A-Za-z\s]{1,40})/i);
  if (tamil) return tamil[1].trim();
  const tanglish = command.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s+(?:ku|க்கு)\b/);
  return tanglish ? tanglish[1] : null;
}

function extractCollege(command: string): string | null {
  const match = command.match(/(?:college|கல்லூரி|campus)\s+(?:visit\s+)?(?:at\s+|in\s+)?([A-Za-z][A-Za-z0-9\s]{1,60})/i);
  if (match) return match[1].trim();
  const named = command.match(/([A-Za-z][A-Za-z0-9\s]{1,40})\s+College/i);
  return named ? `${named[1].trim()} College` : null;
}

function likelyBareName(command: string): string | null {
  const trimmed = command.trim();
  if (!trimmed || extractPhone(trimmed)) return null;
  if (/^(yes|no|ok|okay|haan|illa|சரி|இல்லை)$/i.test(trimmed)) return null;
  if (/^[A-Za-z][A-Za-z\s]{1,40}$/.test(trimmed) && trimmed.split(/\s+/).length <= 3) return trimmed;
  return null;
}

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

function collectFields(command: string, action: GuruCommandCapability, pending?: GuruIntentFields): GuruIntentFields {
  const fields: GuruIntentFields = { ...(pending ?? {}) };
  const name = extractName(command) || (pending && !fields.name ? likelyBareName(command) : null);
  const phone = extractPhone(command);
  const college = extractCollege(command);
  if (name) fields.name = name;
  if (phone) fields.phone = phone;
  if (college) fields.college_name = college;
  if (name || phone) {
    fields.query = name || phone || fields.query;
    fields.lead = name || phone || fields.lead;
  } else if (action === "lead_search" && command.trim() && !pending) {
    fields.query = command.trim();
  } else if ((action === "lead_search" || action === "follow_up_reminder" || action === "counselling_update") && pending) {
    const bare = likelyBareName(command) || extractPhone(command);
    if (bare) {
      fields.query = fields.query || bare;
      fields.lead = fields.lead || bare;
    }
  }
  if (action === "task_assign" && /task|பணி/i.test(command)) fields.task = command.trim();
  if (action === "task_assign" && pending && !fields.task && command.trim()) fields.task = command.trim();
  if (action === "college_visit_record" && !fields.college_name && pending && /college|கல்லூரி|campus/i.test(command)) {
    fields.college_name = command.trim();
  }
  return fields;
}

function isFollowUpFill(command: string, pending: GuruIntentResult): boolean {
  if (!pending.missing_fields.length && pending.records.length <= 1) return false;
  const classified = classifyCommand(command);
  if (classified.id === pending.action) return true;
  if (classified.id !== "crm_lead_analysis") return false;
  return true;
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

async function heuristicIntent(command: string, role: string, context?: IntentContext): Promise<GuruIntentResult> {
  const pending = context?.pending && isFollowUpFill(command, context.pending) ? context.pending : null;
  const capability = pending ? getCapability(pending.action) ?? classifyCommand(command) : classifyCommand(command);
  const directory = await readCrmDirectory(context?.actor);
  const fields = collectFields(command, capability.id, pending?.fields);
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
  };
  return { ...draft, clarification: clarificationFor(draft, role) };
}

export async function detectIntent(command: string, role: string, context?: IntentContext): Promise<GuruIntentResult> {
  const fallback = await heuristicIntent(command, role, context);
  if (context?.pending && isFollowUpFill(command, context.pending)) return fallback;
  const prompt = [
    "Return only JSON with keys: action, company, missing_fields, clarification.",
    `Allowed actions: ${GURU_COMMAND_CAPABILITIES.join(", ")}`,
    "company must be aj or bb.",
    "Do not invent names, phones, or addresses.",
    "Do not include URLs or SQL.",
    context?.pending ? `Pending intent: ${JSON.stringify({ action: context.pending.action, missing_fields: context.pending.missing_fields, fields: context.pending.fields })}` : "",
    `Command: ${command}`,
  ]
    .filter(Boolean)
    .join("\n");
  const completion = await completeGuruPrompt(prompt, JSON.stringify({ action: fallback.action, company: fallback.company }), true);
  if (completion.mocked) return fallback;
  const parsed = parseJsonIntent(completion.text);
  if (!parsed) return fallback;
  const validated = validateIntentPayload(parsed);
  if (!validated) return fallback;
  if (!canUseCapability(role, validated.action)) {
    return { ...fallback, clarification: "This role cannot run that workflow." };
  }
  const capability = getCapability(validated.action);
  const fields = collectFields(command, validated.action, fallback.fields);
  const missing = missingFieldsFor(validated.action, fields);
  const merged: GuruIntentResult = {
    ...fallback,
    action: validated.action,
    company: validated.company,
    fields,
    required_fields: requiredFieldsFor(validated.action),
    missing_fields: missing,
    clarification: validated.clarification ?? fallback.clarification,
    requires_approval: capability?.requiresApproval ?? fallback.requires_approval,
    crm_api: capability?.crmApis[0] ?? fallback.crm_api,
    n8n_workflow: capability?.n8nWorkflows[0] ?? fallback.n8n_workflow,
  };
  return { ...merged, clarification: clarificationFor(merged, role) ?? merged.clarification };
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
