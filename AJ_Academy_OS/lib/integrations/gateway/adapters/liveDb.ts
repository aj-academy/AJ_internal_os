import type { DirectoryPerson } from "../rules";
import type { MockActivity, MockFollowup, MockLead, MockTask } from "../types";

export type LiveLeadRow = {
  id: string;
  lead_name?: string | null;
  name?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  email?: string | null;
  source?: string | null;
  status?: string | null;
  assigned_to?: string | null;
  requirement?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
};

export type LiveCrmDb = {
  listLeads(): Promise<LiveLeadRow[]>;
  getLead(id: string): Promise<LiveLeadRow | null>;
  findDuplicateLead(phone: string, email: string): Promise<{ id: string; matchedOn: "phone" | "email" } | null>;
  insertLead(row: Record<string, unknown>): Promise<LiveLeadRow>;
  claimLeadKeys(clientId: string, phone: string, email: string): Promise<boolean>;
  createLeadTxn(input: {
    leadName: string;
    phone: string;
    email: string;
    source: string;
    status: string;
    assignedTo: string | null;
    notes: string;
    dataMode?: string;
    action?: string;
    idempotencyKey?: string;
  }): Promise<{ ok: true; lead: LiveLeadRow } | { ok: false; duplicate: true; id: string | null; matchedOn: "phone" | "email" }>;
  updateLead(id: string, patch: Record<string, unknown>): Promise<LiveLeadRow | null>;
  createFollowupTxn(input: {
    leadId: string;
    followUpDate: string;
    followUpType: string;
    notes: string;
    dataMode?: string;
    action?: string;
    idempotencyKey?: string;
  }): Promise<Record<string, unknown>>;
  listFollowups(leadId: string): Promise<Record<string, unknown>[]>;
  insertTask(row: Record<string, unknown>): Promise<Record<string, unknown>>;
  getTask(id: string): Promise<Record<string, unknown> | null>;
  listTasks(): Promise<Record<string, unknown>[]>;
  updateTask(id: string, patch: Record<string, unknown>): Promise<Record<string, unknown> | null>;
  insertActivity(row: Record<string, unknown>): Promise<Record<string, unknown>>;
  listActivities(leadId?: string): Promise<Record<string, unknown>[]>;
  dailyReport(date: string): Promise<Record<string, unknown>>;
  getPerson(id: string): Promise<DirectoryPerson | null>;
};

export function mapLiveLead(row: LiveLeadRow): MockLead {
  return {
    id: row.id,
    brand: "aj",
    lead_name: (row.lead_name || row.name || "").trim(),
    phone: row.phone || "",
    email: row.email || "",
    source: row.source || "",
    status: row.status || "New",
    assigned_to: row.assigned_to || null,
    notes: row.requirement || "",
    created_at: row.created_at || new Date().toISOString(),
    updated_at: row.updated_at || row.created_at || new Date().toISOString(),
  };
}

export function mapLiveFollowup(row: Record<string, unknown>): MockFollowup {
  return {
    id: String(row.id || ""),
    lead_id: String(row.client_id || row.lead_id || ""),
    follow_up_date: String(row.follow_up_date || "").slice(0, 10),
    follow_up_type: String(row.follow_up_type || "Call"),
    status: String(row.status || "Pending"),
    notes: String(row.notes || ""),
    created_at: String(row.created_at || new Date().toISOString()),
  };
}

export function mapLiveTask(row: Record<string, unknown>): MockTask {
  const clientIds = Array.isArray(row.client_ids) ? row.client_ids : [];
  return {
    id: String(row.id || ""),
    title: String(row.title || ""),
    description: String(row.description || ""),
    assigned_to: row.assigned_to ? String(row.assigned_to) : null,
    lead_id: clientIds[0] ? String(clientIds[0]) : row.lead_id ? String(row.lead_id) : null,
    status: String(row.status || "Pending"),
    priority: String(row.priority || "Medium"),
    due_date: row.due_date ? String(row.due_date).slice(0, 10) : null,
    created_at: String(row.created_at || new Date().toISOString()),
    updated_at: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export function mapLiveActivity(row: Record<string, unknown>): MockActivity {
  const channelRaw = String(row.activity_type || row.channel || "note").toLowerCase();
  const channel = channelRaw.includes("whatsapp")
    ? "whatsapp"
    : channelRaw.includes("email")
      ? "email"
      : channelRaw.includes("call")
        ? "call"
        : "note";
  return {
    id: String(row.id || ""),
    lead_id: String(row.client_id || row.lead_id || ""),
    channel,
    direction: row.direction === "in" || row.direction === "out" ? row.direction : "internal",
    notes: String(row.notes || ""),
    created_at: String(row.created_at || new Date().toISOString()),
  };
}
