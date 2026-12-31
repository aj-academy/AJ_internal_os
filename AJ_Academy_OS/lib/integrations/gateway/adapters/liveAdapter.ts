import { createAdminClient } from "@/lib/supabase/admin";
import { getGatewayConfig } from "../config";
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

function requireWrites(liveWrites: boolean) {
  if (!liveWrites) {
    throw new Error(WRITE_BLOCKED);
  }
}

export function createSupabaseLiveDb(): LiveCrmDb {
  const admin = createAdminClient();
  return {
    async listLeads() {
      const { data, error } = await admin
        .from("clients")
        .select("id,lead_name,name,phone,whatsapp,email,source,status,assigned_to,requirement,created_at,updated_at")
        .limit(500);
      if (error) throw new Error(error.message);
      return (data ?? []) as LiveLeadRow[];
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
    async insertLead(row) {
      const { data, error } = await admin.from("clients").insert(row).select("*").single();
      if (error) throw new Error(error.message);
      return data as LiveLeadRow;
    },
    async updateLead(id, patch) {
      const { data, error } = await admin.from("clients").update(patch).eq("id", id).select("*").maybeSingle();
      if (error) throw new Error(error.message);
      return (data as LiveLeadRow | null) ?? null;
    },
    async insertFollowup(row) {
      const { data, error } = await admin.from("lead_followups").insert(row).select("*").single();
      if (error) throw new Error(error.message);
      return data as Record<string, unknown>;
    },
    async listFollowups(leadId) {
      const { data, error } = await admin.from("lead_followups").select("*").eq("client_id", leadId);
      if (error) throw new Error(error.message);
      return (data ?? []) as Record<string, unknown>[];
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
      const { data, error } = await admin.from("tasks").select("*").limit(500);
      if (error) throw new Error(error.message);
      return (data ?? []) as Record<string, unknown>[];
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
      let query = admin.from("lead_activities").select("*").limit(500);
      if (leadId) query = query.eq("client_id", leadId);
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return (data ?? []) as Record<string, unknown>[];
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
      const phoneKey = normalizePhone(phone);
      const emailKey = normalizeEmail(email);
      const rows = await db.listLeads();
      for (const row of rows) {
        const lead = mapLiveLead(row);
        if (phoneKey && (normalizePhone(row.phone) === phoneKey || normalizePhone(row.whatsapp) === phoneKey)) {
          return { lead, matchedOn: "phone" };
        }
        if (emailKey && normalizeEmail(row.email) === emailKey) {
          return { lead, matchedOn: "email" };
        }
      }
      return null;
    },
    async createLead(input) {
      requireWrites(liveWrites);
      const inserted = await db.insertLead({
        name: input.lead_name,
        lead_name: input.lead_name,
        phone: input.phone || null,
        email: input.email || null,
        source: input.source,
        status: input.status,
        assigned_to: input.assigned_to,
        requirement: input.notes || null,
      });
      return mapLiveLead(inserted);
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
      const inserted = await db.insertFollowup({
        client_id: input.lead_id,
        follow_up_date: input.follow_up_date,
        follow_up_type: input.follow_up_type,
        status: "Pending",
        notes: input.notes || null,
      });
      await db.updateLead(input.lead_id, {
        follow_up_date: input.follow_up_date,
        follow_up_type: input.follow_up_type,
      });
      await db.insertActivity({
        client_id: input.lead_id,
        activity_type: "Follow-up Added",
        notes: input.notes || `Scheduled ${input.follow_up_date} · ${input.follow_up_type}`,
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
      const leads = (await db.listLeads()).map(mapLiveLead);
      const tasks = (await db.listTasks()).map(mapLiveTask);
      const activities = (await db.listActivities()).map(mapLiveActivity);
      const followupLists = await Promise.all(leads.map((lead) => db.listFollowups(lead.id)));
      const followups = followupLists.flat().map(mapLiveFollowup);
      return {
        date,
        brand: "aj",
        mocked: false,
        leads_total: leads.length,
        leads_created_on_date: leads.filter((row) => row.created_at.startsWith(date)).length,
        followups_due: followups.filter((row) => row.follow_up_date === date && row.status === "Pending").length,
        tasks_open: tasks.filter((row) => row.status !== "Completed").length,
        activities_on_date: activities.filter((row) => row.created_at.startsWith(date)).length,
      };
    },
    async getPerson(id) {
      return db.getPerson(id);
    },
  };
}
