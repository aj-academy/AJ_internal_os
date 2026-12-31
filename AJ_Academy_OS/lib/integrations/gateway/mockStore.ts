import { randomUUID } from "node:crypto";
import { resetGatewayPersistence } from "./persist";
import type { GatewayLog, MockActivity, MockFollowup, MockLead, MockTask } from "./types";
import { normalizeEmail, normalizePhone } from "./phone";

type IdempotentResult = { status: number; body: Record<string, unknown> };

const leads = new Map<string, MockLead>();
const followups = new Map<string, MockFollowup>();
const tasks = new Map<string, MockTask>();
const activities = new Map<string, MockActivity>();
const logs: GatewayLog[] = [];
const idempotency = new Map<string, IdempotentResult>();

function nowIso() {
  return new Date().toISOString();
}

export function resetMockStore() {
  leads.clear();
  followups.clear();
  tasks.clear();
  activities.clear();
  logs.length = 0;
  idempotency.clear();
  resetGatewayPersistence();
}

export function listMockLeads(query?: { phone?: string; email?: string; status?: string }) {
  return [...leads.values()].filter((lead) => {
    if (query?.phone && normalizePhone(lead.phone) !== normalizePhone(query.phone)) return false;
    if (query?.email && normalizeEmail(lead.email) !== normalizeEmail(query.email)) return false;
    if (query?.status && lead.status !== query.status) return false;
    return true;
  });
}

export function getMockLead(id: string) {
  return leads.get(id) ?? null;
}

export function findDuplicateLead(phone: string, email: string) {
  const phoneKey = normalizePhone(phone);
  const emailKey = normalizeEmail(email);
  return (
    [...leads.values()].find((lead) => {
      if (phoneKey && normalizePhone(lead.phone) === phoneKey) return true;
      if (emailKey && normalizeEmail(lead.email) === emailKey) return true;
      return false;
    }) ?? null
  );
}

export function insertMockLead(input: Omit<MockLead, "id" | "brand" | "created_at" | "updated_at">) {
  const stamp = nowIso();
  const lead: MockLead = {
    ...input,
    id: randomUUID(),
    brand: "aj",
    created_at: stamp,
    updated_at: stamp,
  };
  leads.set(lead.id, lead);
  return lead;
}

export function updateMockLead(id: string, patch: Partial<Pick<MockLead, "status" | "assigned_to" | "notes" | "lead_name">>) {
  const current = leads.get(id);
  if (!current) return null;
  const next = { ...current, ...patch, updated_at: nowIso() };
  leads.set(id, next);
  return next;
}

export function insertMockFollowup(input: Omit<MockFollowup, "id" | "created_at">) {
  const followup: MockFollowup = { ...input, id: randomUUID(), created_at: nowIso() };
  followups.set(followup.id, followup);
  return followup;
}

export function listMockFollowups(leadId: string) {
  return [...followups.values()].filter((row) => row.lead_id === leadId);
}

export function insertMockTask(input: Omit<MockTask, "id" | "created_at" | "updated_at">) {
  const stamp = nowIso();
  const task: MockTask = { ...input, id: randomUUID(), created_at: stamp, updated_at: stamp };
  tasks.set(task.id, task);
  return task;
}

export function getMockTask(id: string) {
  return tasks.get(id) ?? null;
}

export function listMockTasks() {
  return [...tasks.values()];
}

export function updateMockTask(id: string, patch: Partial<Pick<MockTask, "status" | "assigned_to" | "priority" | "due_date">>) {
  const current = tasks.get(id);
  if (!current) return null;
  const next = { ...current, ...patch, updated_at: nowIso() };
  tasks.set(id, next);
  return next;
}

export function insertMockActivity(input: Omit<MockActivity, "id" | "created_at">) {
  const activity: MockActivity = { ...input, id: randomUUID(), created_at: nowIso() };
  activities.set(activity.id, activity);
  return activity;
}

export function listMockActivities(leadId?: string) {
  const rows = [...activities.values()];
  return leadId ? rows.filter((row) => row.lead_id === leadId) : rows;
}

export function appendGatewayLog(entry: Omit<GatewayLog, "id" | "created_at">) {
  const log: GatewayLog = { ...entry, id: randomUUID(), created_at: nowIso() };
  logs.unshift(log);
  if (logs.length > 200) logs.length = 200;
  return log;
}

export function listGatewayLogs() {
  return [...logs];
}

export function getIdempotentResult(key: string) {
  return idempotency.get(key) ?? null;
}

export function saveIdempotentResult(key: string, result: IdempotentResult) {
  idempotency.set(key, result);
}

export function buildDailyReport(date: string) {
  const leadRows = [...leads.values()];
  const followupRows = [...followups.values()];
  const taskRows = [...tasks.values()];
  const activityRows = [...activities.values()];
  return {
    date,
    brand: "aj",
    mocked: true,
    leads_total: leadRows.length,
    leads_created_on_date: leadRows.filter((row) => row.created_at.startsWith(date)).length,
    followups_due: followupRows.filter((row) => row.follow_up_date === date && row.status === "Pending").length,
    tasks_open: taskRows.filter((row) => row.status !== "Completed").length,
    activities_on_date: activityRows.filter((row) => row.created_at.startsWith(date)).length,
  };
}
