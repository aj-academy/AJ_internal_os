import { EMAIL_RE, UUID_RE } from "@/lib/security/validate";

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function trimText(value: unknown, maxLength = 500): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

export function optionalUuid(value: unknown): string | null {
  const text = trimText(value, 80);
  if (!text) return null;
  return UUID_RE.test(text) ? text : null;
}

export function isDateOnly(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function isEmail(value: string): boolean {
  return EMAIL_RE.test(value);
}

export function readIdempotencyKey(request: Request, body: Record<string, unknown> | null): string {
  const header = (request.headers.get("idempotency-key") || "").trim();
  const bodyKey = trimText(body?.idempotency_key, 200);
  return (header || bodyKey).slice(0, 200);
}

export function parseJsonBody(rawBody: string): { ok: true; value: unknown } | { ok: false; error: string } {
  if (!rawBody.trim()) return { ok: true, value: {} };
  try {
    return { ok: true, value: JSON.parse(rawBody) as unknown };
  } catch {
    return { ok: false, error: "Invalid JSON body." };
  }
}

export const N8N_CALLBACK_ACTIONS = [
  "lead.intake",
  "lead.add_activity",
  "lead.create_followup",
  "lead.assign",
  "lead.update_status",
  "task.create",
  "report.daily",
] as const;

export type N8nCallbackAction = (typeof N8N_CALLBACK_ACTIONS)[number];

export function isN8nCallbackAction(value: string): value is N8nCallbackAction {
  return (N8N_CALLBACK_ACTIONS as readonly string[]).includes(value);
}

export const TASK_STATUSES = ["Pending", "In Progress", "Completed"] as const;
export const TASK_PRIORITIES = ["Low", "Medium", "High"] as const;
export const ACTIVITY_CHANNELS = ["email", "whatsapp", "call", "note"] as const;
export const ACTIVITY_DIRECTIONS = ["in", "out", "internal"] as const;
