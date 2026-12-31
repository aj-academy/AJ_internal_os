import { randomUUID } from "node:crypto";
import type { DirectoryPerson } from "../rules";
import type { LiveCrmDb, LiveLeadRow } from "./liveDb";

export function createFakeLiveDb(seed?: {
  leads?: LiveLeadRow[];
  people?: DirectoryPerson[];
}): LiveCrmDb & { writes: number } {
  const leads = [...(seed?.leads ?? [])];
  const people = [...(seed?.people ?? [])];
  const followups: Record<string, unknown>[] = [];
  const tasks: Record<string, unknown>[] = [];
  const activities: Record<string, unknown>[] = [];
  const db: LiveCrmDb & { writes: number } = {
    writes: 0,
    async listLeads() {
      return [...leads];
    },
    async getLead(id) {
      return leads.find((row) => row.id === id) ?? null;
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
    async updateLead(id, patch) {
      db.writes += 1;
      const current = leads.find((row) => row.id === id);
      if (!current) return null;
      Object.assign(current, patch, { updated_at: new Date().toISOString() });
      return current;
    },
    async insertFollowup(row) {
      db.writes += 1;
      const inserted = { id: randomUUID(), created_at: new Date().toISOString(), ...row };
      followups.push(inserted);
      return inserted;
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
    async getPerson(id) {
      return people.find((row) => row.id === id) ?? null;
    },
  };
  return db;
}
