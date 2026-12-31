import { createAdminClient } from "@/lib/supabase/admin";
import { getGatewayConfig } from "../config";
import { currentIdempotencyWrite } from "../persistRemote";
import { normalizeEmail, normalizePhone } from "../phone";
import type { CrmAdapter } from "./types";
import {
  mapLiveActivity,
  mapLiveFollowup,
  mapLiveLead,
  mapLiveTask,
  type LiveCrmDb,
  type LiveLeadRow,
} from "./liveDb";

const WRITE_BLOCKED = "Live CRM writes are disabled.";
const PAGE_SIZE = 1000;

function requireWrites(liveWrites: boolean) {
  if (!liveWrites) {
    throw new Error(WRITE_BLOCKED);
  }
}

async function fetchAllRows<T>(
  loadPage: (from: number, to: number) => Promise<T[]>,
): Promise<T[]> {
  const rows: T[] = [];
  let from = 0;
  while (true) {
    const page = await loadPage(from, from + PAGE_SIZE - 1);
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return rows;
}

export function createSupabaseLiveDb(): LiveCrmDb {
  const admin = createAdminClient();
  return {
    async listLeads() {
      return fetchAllRows(async (from, to) => {
        const { data, error } = await admin
          .from("clients")
          .select("id,lead_name,name,phone,whatsapp,email,source,status,assigned_to,requirement,created_at,updated_at")
          .range(from, to);
        if (error) throw new Error(error.message);
        return (data ?? []) as LiveLeadRow[];
      });
    },
    async getLead(id) {
      const { data, error } = await admin
        .from("clients")
        .select("id,lead_name,name,phone,whatsapp,email,source,status,assigned_to,requirement,created_at,updated_at")
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return (data as LiveLeadRow | null) ?? null;
    },
    async findDuplicateLead(phone, email) {
      const { data, error } = await admin.rpc("aj_integration_find_duplicate_lead", {
        p_phone: phone,
        p_email: email,
      });
      if (!error && Array.isArray(data) && data[0]?.id) {
        return { id: String(data[0].id), matchedOn: data[0].matched_on === "email" ? "email" : "phone" };
      }
      const phoneKey = normalizePhone(phone);
      const emailKey = normalizeEmail(email);
      const rows = await this.listLeads();
      for (const row of rows) {
        if (phoneKey && (normalizePhone(row.phone) === phoneKey || normalizePhone(row.whatsapp) === phoneKey)) {
          return { id: row.id, matchedOn: "phone" };
        }
        if (emailKey && normalizeEmail(row.email) === emailKey) {
          return { id: row.id, matchedOn: "email" };
        }
      }
      return null;
    },
    async insertLead(row) {
      const { data, error } = await admin.from("clients").insert(row).select("*").single();
      if (error) throw new Error(error.message);
      return data as LiveLeadRow;
    },
    async claimLeadKeys(clientId, phone, email) {
      const { data, error } = await admin.rpc("aj_integration_claim_lead_keys", {
        p_client_id: clientId,
        p_phone: phone,
        p_email: email,
      });
      if (error) throw new Error(error.message);
      return (data as { ok?: boolean } | null)?.ok !== false;
    },
    async createLeadTxn(input) {
      const claim = currentIdempotencyWrite();
      const { data, error } = await admin.rpc("aj_integration_create_lead_txn", {
        p_lead_name: input.leadName,
        p_phone: input.phone,
        p_email: input.email,
        p_source: input.source,
        p_status: input.status,
        p_assigned_to: input.assignedTo,
        p_notes: input.notes,
        p_data_mode: claim ? getGatewayConfig().mode : null,
        p_action: claim?.action ?? null,
        p_idempotency_key: input.idempotencyKey ?? claim?.key ?? null,
      });
      if (error) throw new Error(error.message);
      const payload = (data ?? {}) as {
        ok?: boolean;
        duplicate?: boolean;
        id?: string | null;
        matched_on?: string;
        lead?: LiveLeadRow;
      };
      if (payload.duplicate || payload.ok === false) {
        return {
          ok: false,
          duplicate: true,
          id: payload.id ? String(payload.id) : null,
          matchedOn: payload.matched_on === "email" ? "email" : "phone",
        };
      }
      if (!payload.lead?.id) throw new Error("Lead create transaction did not return a row.");
      return { ok: true, lead: payload.lead };
    },
    async updateLead(id, patch) {
      const { data, error } = await admin.from("clients").update(patch).eq("id", id).select("*").maybeSingle();
      if (error) throw new Error(error.message);
      return (data as LiveLeadRow | null) ?? null;
    },
    async createFollowupTxn(input) {
      const claim = currentIdempotencyWrite();
      const { data, error } = await admin.rpc("aj_integration_create_followup_txn", {
        p_lead_id: input.leadId,
        p_follow_up_date: input.followUpDate,
        p_follow_up_type: input.followUpType,
        p_notes: input.notes,
        p_data_mode: claim ? getGatewayConfig().mode : null,
        p_action: claim?.action ?? null,
        p_idempotency_key: input.idempotencyKey ?? claim?.key ?? null,
      });
      if (error) throw new Error(error.message);
      return (data ?? {}) as Record<string, unknown>;
    },
    async listFollowups(leadId) {
      return fetchAllRows(async (from, to) => {
        const { data, error } = await admin.from("lead_followups").select("*").eq("client_id", leadId).range(from, to);
        if (error) throw new Error(error.message);
        return (data ?? []) as Record<string, unknown>[];
      });
    },
    async insertTask(row) {
      const { data, error } = await admin.from("tasks").insert(row).select("*").single();
      if (error) throw new Error(error.message);
      return data as Record<string, unknown>;
    },
    async getTask(id) {
      const { data, error } = await admin.from("tasks").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      return (data as Record<string, unknown> | null) ?? null;
    },
    async listTasks() {
      return fetchAllRows(async (from, to) => {
        const { data, error } = await admin.from("tasks").select("*").range(from, to);
        if (error) throw new Error(error.message);
        return (data ?? []) as Record<string, unknown>[];
      });
    },
    async updateTask(id, patch) {
      const { data, error } = await admin.from("tasks").update(patch).eq("id", id).select("*").maybeSingle();
      if (error) throw new Error(error.message);
      return (data as Record<string, unknown> | null) ?? null;
    },
    async insertActivity(row) {
      const { data, error } = await admin.from("lead_activities").insert(row).select("*").single();
      if (error) throw new Error(error.message);
      return data as Record<string, unknown>;
    },
    async listActivities(leadId) {
      return fetchAllRows(async (from, to) => {
        let query = admin.from("lead_activities").select("*").range(from, to);
        if (leadId) query = query.eq("client_id", leadId);
        const { data, error } = await query;
        if (error) throw new Error(error.message);
        return (data ?? []) as Record<string, unknown>[];
      });
    },
    async dailyReport(date) {
      const { data, error } = await admin.rpc("aj_integration_daily_report", { p_date: date });
      if (!error && data && typeof data === "object") return data as Record<string, unknown>;
      const leads = await this.listLeads();
      const tasks = await this.listTasks();
      const activities = await this.listActivities();
      const followups = (
        await Promise.all(leads.map((lead) => this.listFollowups(lead.id)))
      ).flat();
      return {
        date,
        brand: "aj",
        mocked: false,
        leads_total: leads.length,
        leads_created_on_date: leads.filter((row) => String(row.created_at || "").startsWith(date)).length,
        followups_due: followups.filter(
          (row) => String(row.follow_up_date || "").slice(0, 10) === date && String(row.status || "") === "Pending",
        ).length,
        tasks_open: tasks.filter((row) => String(row.status || "") !== "Completed").length,
        activities_on_date: activities.filter((row) => String(row.created_at || "").startsWith(date)).length,
      };
    },
    async getPerson(id) {
      const { data, error } = await admin.from("profiles").select("id,role,status").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      if (!data) return null;
      return {
        id: String(data.id),
        role: String(data.role || ""),
        status: String(data.status || "active"),
      };
    },
  };
}

export function createLiveAdapter(db: LiveCrmDb = createSupabaseLiveDb()): CrmAdapter {
  const liveWrites = getGatewayConfig().liveWrites;
  return {
    mocked: false,
    liveWrites,
    async listLeads(query) {
      const rows = (await db.listLeads()).map(mapLiveLead);
      return rows.filter((lead) => {
        if (query?.phone && normalizePhone(lead.phone) !== normalizePhone(query.phone)) return false;
        if (query?.email && normalizeEmail(lead.email) !== normalizeEmail(query.email)) return false;
        if (query?.status && lead.status !== query.status) return false;
        return true;
      });
    },
    async getLead(id) {
      const row = await db.getLead(id);
      return row ? mapLiveLead(row) : null;
    },
    async findDuplicateLead(phone, email) {
      const match = await db.findDuplicateLead(phone, email);
      if (!match) return null;
      const row = await db.getLead(match.id);
      if (!row) return null;
      return { lead: mapLiveLead(row), matchedOn: match.matchedOn };
    },
    async createLead(input) {
      requireWrites(liveWrites);
      const created = await db.createLeadTxn({
        leadName: input.lead_name,
        phone: input.phone,
        email: input.email,
        source: input.source,
        status: input.status,
        assignedTo: input.assigned_to,
        notes: input.notes,
      });
      if (!created.ok) {
        throw new Error("duplicate");
      }
      return mapLiveLead(created.lead);
    },
    async updateLead(id, patch) {
      requireWrites(liveWrites);
      const updated = await db.updateLead(id, {
        ...(patch.status ? { status: patch.status } : {}),
        ...(patch.assigned_to !== undefined ? { assigned_to: patch.assigned_to } : {}),
        ...(patch.notes !== undefined ? { requirement: patch.notes } : {}),
        ...(patch.lead_name ? { lead_name: patch.lead_name, name: patch.lead_name } : {}),
      });
      return updated ? mapLiveLead(updated) : null;
    },
    async createFollowup(input) {
      requireWrites(liveWrites);
      const inserted = await db.createFollowupTxn({
        leadId: input.lead_id,
        followUpDate: input.follow_up_date,
        followUpType: input.follow_up_type,
        notes: input.notes,
      });
      return mapLiveFollowup(inserted);
    },
    async listFollowups(leadId) {
      return (await db.listFollowups(leadId)).map(mapLiveFollowup);
    },
    async createTask(input) {
      requireWrites(liveWrites);
      if (!input.assigned_to) throw new Error("assigned_to is required for CRM tasks.");
      const inserted = await db.insertTask({
        title: input.title,
        description: input.description || null,
        assigned_to: input.assigned_to,
        status: input.status,
        priority: input.priority,
        due_date: input.due_date,
        assignment_type: input.lead_id ? "lead" : null,
        client_ids: input.lead_id ? [input.lead_id] : [],
      });
      return mapLiveTask(inserted);
    },
    async getTask(id) {
      const row = await db.getTask(id);
      return row ? mapLiveTask(row) : null;
    },
    async listTasks() {
      return (await db.listTasks()).map(mapLiveTask);
    },
    async updateTask(id, patch) {
      requireWrites(liveWrites);
      const updated = await db.updateTask(id, patch);
      return updated ? mapLiveTask(updated) : null;
    },
    async createActivity(input) {
      requireWrites(liveWrites);
      const inserted = await db.insertActivity({
        client_id: input.lead_id,
        activity_type: input.channel,
        notes: input.notes,
      });
      return mapLiveActivity({ ...inserted, channel: input.channel, direction: input.direction });
    },
    async listActivities(leadId) {
      return (await db.listActivities(leadId)).map(mapLiveActivity);
    },
    async dailyReport(date) {
      return db.dailyReport(date);
    },
    async getPerson(id) {
      return db.getPerson(id);
    },
  };
}
