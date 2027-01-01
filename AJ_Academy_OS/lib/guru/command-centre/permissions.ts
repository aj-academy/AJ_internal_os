import type { GuruCommandCapability } from "@/types/guru-command-centre";

export type GuruActorRole = "super_admin" | "admin" | "employee" | "mentor";

const EMPLOYEE_CAPABILITIES = new Set<GuruCommandCapability>([
  "lead_create",
  "lead_search",
  "college_visit_record",
  "counselling_update",
  "follow_up_reminder",
  "task_assign",
  "daily_business_report",
  "whatsapp_draft",
  "email_draft",
  "crm_lead_analysis",
]);

export function isAdminRole(role: string): boolean {
  const normalized = role.trim().toLowerCase();
  return normalized === "admin" || normalized === "super_admin";
}

export function isSuperAdminRole(role: string | null | undefined): boolean {
  return (role || "").trim().toLowerCase() === "super_admin";
}

export function canUseCapability(role: string, capability: GuruCommandCapability): boolean {
  if (isAdminRole(role)) return true;
  if (role.trim().toLowerCase() === "employee" || role.trim().toLowerCase() === "mentor") {
    return EMPLOYEE_CAPABILITIES.has(capability);
  }
  return false;
}

export function canApproveConsequentialActions(role: string): boolean {
  return isAdminRole(role);
}
