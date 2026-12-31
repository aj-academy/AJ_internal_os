import { CALL_FOLLOW_UP_TYPES } from "@/lib/leadCallWorkflow";
import {
  CRM_FOLLOW_UP_TYPES_UI,
  CRM_LEAD_STATUSES,
  CRM_SOURCES,
  FOLLOWUP_ROW_STATUSES,
} from "@/components/student-lead-master/studentMasterConfig";

export const LEAD_ASSIGNEE_ROLES = ["employee", "manager", "admin", "super_admin"] as const;
export const TASK_ASSIGNEE_ROLES = [
  "student",
  "freelancer",
  "mentor",
  "employee",
  "admin",
  "super_admin",
  "manager",
] as const;

export type DirectoryPerson = {
  id: string;
  role: string;
  status: string;
};

export function normalizeLeadStatus(value: string): string {
  const status = value.trim();
  if (!status || status === "Lead" || status === "New Lead") return "New";
  return status;
}

export function isAllowedLeadStatus(value: string, allowed: readonly string[] = CRM_LEAD_STATUSES): boolean {
  return allowed.includes(normalizeLeadStatus(value));
}

export function isAllowedLeadSource(value: string, allowed: readonly string[] = CRM_SOURCES): boolean {
  return allowed.includes(value.trim());
}

export function allowedFollowUpTypes(): string[] {
  return [...new Set([...CRM_FOLLOW_UP_TYPES_UI, ...CALL_FOLLOW_UP_TYPES])];
}

export function isAllowedFollowUpType(value: string): boolean {
  return allowedFollowUpTypes().includes(value.trim());
}

export function isAllowedFollowUpStatus(value: string): boolean {
  return (FOLLOWUP_ROW_STATUSES as readonly string[]).includes(value.trim());
}

export function isActivePerson(person: DirectoryPerson | null): boolean {
  if (!person) return false;
  const status = person.status.trim().toLowerCase();
  return !status || status === "active";
}

export function canAssignLead(person: DirectoryPerson | null): boolean {
  return Boolean(person && isActivePerson(person) && (LEAD_ASSIGNEE_ROLES as readonly string[]).includes(person.role));
}

export function canAssignTask(person: DirectoryPerson | null): boolean {
  return Boolean(person && isActivePerson(person) && (TASK_ASSIGNEE_ROLES as readonly string[]).includes(person.role));
}

export function leadBlocksFollowUp(status: string): boolean {
  const normalized = normalizeLeadStatus(status);
  return normalized === "Lost" || normalized === "Not Interested" || normalized === "Admitted";
}
