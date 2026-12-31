import { randomUUID } from "node:crypto";
import { normalizeEmail, normalizePhone } from "../phone";
import type { DirectoryPerson } from "../rules";
import type { LiveCrmDb, LiveLeadRow } from "./liveDb";

export function createFakeLiveDb(seed?: {
  leads?: LiveLeadRow[];
  people?: DirectoryPerson[];
}): LiveCrmDb & { writes: number; failFollowupAfterInsert?: boolean } {
  const leads = [...(seed?.leads ?? [])];
  const people = [...(seed?.people ?? [])];
  const followups: Record<string, unknown>[] = [];
  const tasks: Record<string, unknown>[] = [];
  const activities: Record<string, unknown>[] = [];
  const leadKeys = new Set<string>();
  const db: LiveCrmDb & { writes: number; failFollowupAfterInsert?: boolean } = {
    writes: 0,
    async listLeads() {
      return [...leads];
    },
    async getLead(id) {
      return leads.find((row) => row.id === id) ?? null;
    },
    async findDuplicateLead(phone, email) {
      const phoneKey = normalizePhone(phone);
      const emailKey = normalizeEmail(email);
      for (const row of leads) {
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
      db.writes += 1;
      const inserted: LiveLeadRow = {
        id: randomUUID(),
        lead_name: String(row.lead_name || row.name || ""),
        name: String(row.name || row.lead_name || ""),
        phone: row.phone ? String(row.phone) : null,
        email: row.email ? String(row.email) : null,
        source: row.source ? String(row.source) : null,
        status: row.status ? String(row.status) : "New",
        assigned_to: row.assigned_to ? String(row.assigned_to) : null,
        requirement: row.requirement ? String(row.requirement) : null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      leads.push(inserted);
      return inserted;
    },
    async claimLeadKeys(clientId, phone, email) {
      const phoneKey = normalizePhone(phone);
      const emailKey = normalizeEmail(email);
      if (phoneKey && leadKeys.has(`phone:${phoneKey}`)) return false;
      if (emailKey && leadKeys.has(`email:${emailKey}`)) return false;
      if (phoneKey) leadKeys.add(`phone:${phoneKey}`);
      if (emailKey) leadKeys.add(`email:${emailKey}`);
      void clientId;
      return true;
    },
    async createLeadTxn(input) {
      const snapshotLeads = leads.map((row) => ({ ...row }));
      const snapshotKeys = new Set(leadKeys);
      try {
        const duplicate = await db.findDuplicateLead(input.phone, input.email);
        if (duplicate) {
          return { ok: false, duplicate: true, id: duplicate.id, matchedOn: duplicate.matchedOn };
        }
        const inserted = await db.insertLead({
          name: input.leadName,
          lead_name: input.leadName,
          phone: input.phone || null,
          email: input.email || null,
          source: input.source,
          status: input.status,
          assigned_to: input.assignedTo,
          requirement: input.notes || null,
        });
        const claimed = await db.claimLeadKeys(inserted.id, input.phone, input.email);
        if (!claimed) {
          throw new Error("duplicate");
        }
        return { ok: true, lead: inserted };
      } catch (error) {
        leads.splice(0, leads.length, ...snapshotLeads);
        leadKeys.clear();
        for (const key of snapshotKeys) leadKeys.add(key);
        if (error instanceof Error && error.message === "duplicate") {
          const raced = await db.findDuplicateLead(input.phone, input.email);
          return {
            ok: false,
            duplicate: true,
            id: raced?.id ?? null,
            matchedOn: raced?.matchedOn ?? "phone",
          };
        }
        throw error;
      }
    },
    async updateLead(id, patch) {
      db.writes += 1;
      const current = leads.find((row) => row.id === id);
      if (!current) return null;
      Object.assign(current, patch, { updated_at: new Date().toISOString() });
      return current;
    },
    async createFollowupTxn(input) {
      const snapshot = {
        followups: followups.map((row) => ({ ...row })),
        activities: activities.map((row) => ({ ...row })),
        leads: leads.map((row) => ({ ...row })),
      };
      try {
        db.writes += 1;
        const inserted = {
          id: randomUUID(),
          client_id: input.leadId,
          follow_up_date: input.followUpDate,
          follow_up_type: input.followUpType,
          status: "Pending",
          notes: input.notes,
          created_at: new Date().toISOString(),
        };
        followups.push(inserted);
        if (db.failFollowupAfterInsert) throw new Error("follow-up snapshot failed");
        const lead = leads.find((row) => row.id === input.leadId);
        if (lead) {
          Object.assign(lead, {
            follow_up_date: input.followUpDate,
            follow_up_type: input.followUpType,
            updated_at: new Date().toISOString(),
          });
        }
        activities.push({
          id: randomUUID(),
          client_id: input.leadId,
          activity_type: "Follow-up Added",
          notes: input.notes || `Scheduled ${input.followUpDate} · ${input.followUpType}`,
          created_at: new Date().toISOString(),
        });
        return inserted;
      } catch (error) {
        followups.splice(0, followups.length, ...snapshot.followups);
        activities.splice(0, activities.length, ...snapshot.activities);
        leads.splice(0, leads.length, ...snapshot.leads);
        throw error;
      }
    },
    async listFollowups(leadId) {
      return followups.filter((row) => row.client_id === leadId);
    },
    async insertTask(row) {
      db.writes += 1;
      const inserted = {
        id: randomUUID(),
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...row,
      };
      tasks.push(inserted);
      return inserted;
    },
    async getTask(id) {
      return tasks.find((row) => row.id === id) ?? null;
    },
    async listTasks() {
      return [...tasks];
    },
    async updateTask(id, patch) {
      db.writes += 1;
      const current = tasks.find((row) => row.id === id);
      if (!current) return null;
      Object.assign(current, patch, { updated_at: new Date().toISOString() });
      return current;
    },
    async insertActivity(row) {
      db.writes += 1;
      const inserted = { id: randomUUID(), created_at: new Date().toISOString(), ...row };
      activities.push(inserted);
      return inserted;
    },
    async listActivities(leadId) {
      return leadId ? activities.filter((row) => row.client_id === leadId) : [...activities];
    },
    async dailyReport(date) {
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
      return people.find((row) => row.id === id) ?? null;
    },
  };
  for (const lead of leads) {
    const phoneKey = normalizePhone(lead.phone);
    const emailKey = normalizeEmail(lead.email);
    if (phoneKey) leadKeys.add(`phone:${phoneKey}`);
    if (emailKey) leadKeys.add(`email:${emailKey}`);
  }
  return db;
}
