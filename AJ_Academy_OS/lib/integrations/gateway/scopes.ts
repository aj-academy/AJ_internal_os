export const GATEWAY_SCOPES = [
  "leads.read",
  "leads.write",
  "followups.write",
  "tasks.read",
  "tasks.write",
  "activities.write",
  "reports.read",
  "n8n.callback",
  "runs.read",
] as const;

export type GatewayScope = (typeof GATEWAY_SCOPES)[number];

export const ALL_GATEWAY_SCOPES: GatewayScope[] = [...GATEWAY_SCOPES];

export function isGatewayScope(value: string): value is GatewayScope {
  return (GATEWAY_SCOPES as readonly string[]).includes(value);
}

export function requiredScopeForN8nAction(action: string): GatewayScope | null {
  if (action === "lead.intake" || action === "lead.assign" || action === "lead.update_status") return "leads.write";
  if (action === "lead.add_activity") return "activities.write";
  if (action === "lead.create_followup") return "followups.write";
  if (action === "task.create") return "tasks.write";
  if (action === "report.daily") return "reports.read";
  return null;
}

export function requiredScopeForAction(action: string): GatewayScope | null {
  if (action === "health") return null;
  if (action === "runs") return "runs.read";
  if (action === "n8n.callback" || action === "n8n.events") return "n8n.callback";
  if (action === "reports.daily") return "reports.read";
  if (action.startsWith("leads.") || action === "leads.create") {
    return action.endsWith(".list") || action.endsWith(".get") ? "leads.read" : "leads.write";
  }
  if (action.startsWith("followups.")) {
    return action.endsWith(".list") ? "leads.read" : "followups.write";
  }
  if (action.startsWith("tasks.")) {
    return action.endsWith(".list") || action.endsWith(".get") ? "tasks.read" : "tasks.write";
  }
  if (action.startsWith("activities.")) {
    return action.endsWith(".list") ? "leads.read" : "activities.write";
  }
  return null;
}

export function hasScope(scopes: readonly string[], required: GatewayScope | null): boolean {
  if (!required) return true;
  return scopes.includes(required) || scopes.includes("*");
}
