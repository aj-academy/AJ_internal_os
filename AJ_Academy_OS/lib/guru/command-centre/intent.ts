import { GURU_COMMAND_CAPABILITIES, type GuruCommandCapability, type GuruIntentResult } from "@/types/guru-command-centre";
import { completeGuruPrompt } from "@/lib/guru/command-centre/providers";
import { resolveRelativeDate } from "@/lib/guru/command-centre/dates";
import { findDirectoryMatches, readCrmDirectory } from "@/lib/guru/command-centre/directory";
import { isBirthmarkBrahmaRequest } from "@/lib/guru/command-centre/isolation";
import { classifyCommand, getCapability } from "@/lib/guru/command-centre/registry";
import { canUseCapability } from "@/lib/guru/command-centre/permissions";

const PHONE = /(?:\+91[\s-]?)?[6-9]\d{9}/;

function extractPhone(command: string): string | null {
  const match = command.replace(/\s+/g, "").match(PHONE);
  return match ? match[0] : null;
}

function extractName(command: string): string | null {
  const match = command.match(/\b(?:for|named|to)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
  if (match) return match[1];
  const tamil = command.match(/(?:க்கு|பெயர்)\s*([A-Za-z][A-Za-z\s]{1,40})/);
  return tamil ? tamil[1].trim() : null;
}

function requiredFieldsFor(action: GuruCommandCapability): string[] {
  if (action === "lead_create") return ["name", "phone"];
  if (action === "lead_search") return ["query"];
  if (action === "college_visit_record") return ["college_name"];
  if (action === "counselling_update" || action === "follow_up_reminder") return ["lead"];
  if (action === "task_assign") return ["task"];
  return [];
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
    records: Array.isArray(payload.records) ? [] : [],
    required_fields: requiredFieldsFor(payload.action),
    missing_fields: Array.isArray(payload.missing_fields)
      ? payload.missing_fields.filter((item): item is string => typeof item === "string")
      : [],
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

async function heuristicIntent(command: string, role: string): Promise<GuruIntentResult> {
  const capability = classifyCommand(command);
  const directory = await readCrmDirectory();
  const name = extractName(command);
  const phone = extractPhone(command);
  const query = name || phone || "";
  const matches = query ? findDirectoryMatches(directory, query) : [];
  const required = requiredFieldsFor(capability.id);
  const missing: string[] = [];
  if (capability.id === "lead_create") {
    if (!name) missing.push("name");
    if (!phone) missing.push("phone");
  }
  if ((capability.id === "lead_search" || capability.id === "follow_up_reminder" || capability.id === "counselling_update") && !query) {
    missing.push(capability.id === "lead_search" ? "query" : "lead");
  }
  if (capability.id === "college_visit_record" && !/college|கல்லூரி|campus/i.test(command)) {
    missing.push("college_name");
  }
  let clarification: string | null = null;
  if (missing.length) {
    clarification = `I need ${missing.join(" and ")} before continuing. I will not invent missing contact details.`;
  } else if (matches.length > 1) {
    clarification = `Several AJ records match that name. Please confirm which person you mean.`;
  }
  const allowed = canUseCapability(role, capability.id);
  if (!allowed) {
    clarification = "This role cannot run that workflow.";
  }
  return {
    action: capability.id,
    company: isBirthmarkBrahmaRequest({ command }) ? "bb" : "aj",
    records: matches.map((row) => ({ id: row.id, name: row.name, phone: row.phone })),
    required_fields: required,
    missing_fields: missing,
    datetime: resolveRelativeDate(command),
    requires_approval: capability.requiresApproval,
    crm_api: capability.crmApis[0] ?? null,
    n8n_workflow: capability.n8nWorkflows[0] ?? null,
    clarification,
    invented_details: false,
  };
}

export async function detectIntent(command: string, role: string): Promise<GuruIntentResult> {
  const fallback = await heuristicIntent(command, role);
  const prompt = [
    "Return only JSON with keys: action, company, missing_fields, clarification.",
    `Allowed actions: ${GURU_COMMAND_CAPABILITIES.join(", ")}`,
    "company must be aj or bb.",
    "Do not invent names, phones, or addresses.",
    "Do not include URLs or SQL.",
    `Command: ${command}`,
  ].join("\n");
  const completion = await completeGuruPrompt(prompt, JSON.stringify({ action: fallback.action, company: fallback.company }), true);
  if (completion.mocked) return fallback;
  const parsed = parseJsonIntent(completion.text);
  if (!parsed) return fallback;
  const validated = validateIntentPayload(parsed);
  if (!validated) return fallback;
  if (!canUseCapability(role, validated.action)) {
    return { ...fallback, clarification: "This role cannot run that workflow." };
  }
  return {
    ...fallback,
    action: validated.action,
    company: validated.company,
    missing_fields: validated.missing_fields.length ? validated.missing_fields : fallback.missing_fields,
    clarification: validated.clarification ?? fallback.clarification,
    requires_approval: getCapability(validated.action)?.requiresApproval ?? fallback.requires_approval,
    crm_api: getCapability(validated.action)?.crmApis[0] ?? fallback.crm_api,
    n8n_workflow: getCapability(validated.action)?.n8nWorkflows[0] ?? fallback.n8n_workflow,
  };
}
