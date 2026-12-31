import { getCrmAdapter } from "./adapters";
import type { CrmAdapter } from "./adapters/types";
import { normalizeEmail, normalizePhone } from "./phone";
import {
  canAssignLead,
  canAssignTask,
  isAllowedFollowUpStatus,
  isAllowedFollowUpType,
  isAllowedLeadSource,
  isAllowedLeadStatus,
  leadBlocksFollowUp,
  normalizeLeadStatus,
} from "./rules";
import type { GatewayResult } from "./types";
import {
  ACTIVITY_CHANNELS,
  ACTIVITY_DIRECTIONS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  isDateOnly,
  isEmail,
  optionalUuid,
  trimText,
} from "./validate";

function fail(status: number, error: string): GatewayResult {
  return { status, body: { error } };
}

function ok(body: Record<string, unknown>, status = 200): GatewayResult {
  return { status, body };
}

function writesBlocked(adapter: CrmAdapter): GatewayResult | null {
  if (!adapter.mocked && !adapter.liveWrites) {
    return fail(403, "Live CRM writes are disabled.");
  }
  return null;
}

function meta(adapter: CrmAdapter) {
  return { mocked: adapter.mocked, live_writes: adapter.liveWrites };
}

async function requireLeadAssignee(adapter: CrmAdapter, assignedTo: string | null) {
  if (!assignedTo) return null;
  const person = await adapter.getPerson(assignedTo);
  if (!canAssignLead(person)) return fail(400, "assigned_to must be an active AJ counsellor.");
  return null;
}

async function requireTaskAssignee(adapter: CrmAdapter, assignedTo: string | null) {
  if (!assignedTo) return fail(400, "assigned_to is required.");
  const person = await adapter.getPerson(assignedTo);
  if (!canAssignTask(person)) return fail(400, "assigned_to must be an active AJ task assignee.");
  return null;
}

export async function createLead(body: Record<string, unknown>, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const blocked = writesBlocked(adapter);
  if (blocked) return blocked;

  const leadName = trimText(body.lead_name, 200);
  const phone = trimText(body.phone, 40);
  const email = normalizeEmail(trimText(body.email, 200));
  const source = trimText(body.source, 80) || "Website";
  const notes = trimText(body.notes, 2000);
  const assignedTo = body.assigned_to == null || body.assigned_to === "" ? null : optionalUuid(body.assigned_to);

  if (!leadName) return fail(400, "lead_name is required.");
  if (!phone && !email) return fail(400, "phone or email is required.");
  if (phone && normalizePhone(phone).length < 8) return fail(400, "phone is invalid.");
  if (email && !isEmail(email)) return fail(400, "email is invalid.");
  if (!isAllowedLeadSource(source)) return fail(400, "source is not an allowed CRM source.");
  if (body.assigned_to && !assignedTo) return fail(400, "assigned_to must be a UUID.");
  const assigneeError = await requireLeadAssignee(adapter, assignedTo);
  if (assigneeError) return assigneeError;

  const duplicate = await adapter.findDuplicateLead(phone, email);
  if (duplicate) {
    return ok({
      correlation_id: correlationId,
      result: "duplicate_skipped",
      client_id: duplicate.lead.id,
      matched_on: duplicate.matchedOn,
      lead: duplicate.lead,
      ...meta(adapter),
    });
  }

  let lead;
  try {
    lead = await adapter.createLead({
      lead_name: leadName,
      phone,
      email,
      source,
      status: "New",
      assigned_to: assignedTo,
      notes,
    });
  } catch (error) {
    if (error instanceof Error && error.message === "duplicate") {
      const raced = await adapter.findDuplicateLead(phone, email);
      if (raced) {
        return ok({
          correlation_id: correlationId,
          result: "duplicate_skipped",
          client_id: raced.lead.id,
          matched_on: raced.matchedOn,
          lead: raced.lead,
          ...meta(adapter),
        });
      }
    }
    throw error;
  }

  return ok(
    {
      correlation_id: correlationId,
      result: "created",
      client_id: lead.id,
      matched_on: null,
      lead,
      ...meta(adapter),
    },
    201,
  );
}

export async function listLeads(url: URL, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const leads = await adapter.listLeads({
    phone: url.searchParams.get("phone") || undefined,
    email: url.searchParams.get("email") || undefined,
    status: url.searchParams.get("status") || undefined,
  });
  return ok({ correlation_id: correlationId, leads, ...meta(adapter) });
}

export async function getLead(id: string, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const lead = await adapter.getLead(id);
  if (!lead) return fail(404, "Lead not found.");
  return ok({ correlation_id: correlationId, lead, ...meta(adapter) });
}

export async function patchLead(id: string, body: Record<string, unknown>, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const blocked = writesBlocked(adapter);
  if (blocked) return blocked;
  const lead = await adapter.getLead(id);
  if (!lead) return fail(404, "Lead not found.");

  const patch: { status?: string; assigned_to?: string | null; notes?: string; lead_name?: string } = {};
  if (body.status !== undefined) {
    const status = normalizeLeadStatus(trimText(body.status, 80));
    if (!isAllowedLeadStatus(status)) return fail(400, "status is not an allowed CRM lead status.");
    patch.status = status;
  }
  if (body.assigned_to !== undefined) {
    if (body.assigned_to === null || body.assigned_to === "") {
      patch.assigned_to = null;
    } else {
      const assignedTo = optionalUuid(body.assigned_to);
      if (!assignedTo) return fail(400, "assigned_to must be a UUID.");
      const assigneeError = await requireLeadAssignee(adapter, assignedTo);
      if (assigneeError) return assigneeError;
      patch.assigned_to = assignedTo;
    }
  }
  if (body.notes !== undefined) patch.notes = trimText(body.notes, 2000);
  if (body.lead_name !== undefined) {
    const leadName = trimText(body.lead_name, 200);
    if (!leadName) return fail(400, "lead_name cannot be empty.");
    patch.lead_name = leadName;
  }
  if (!Object.keys(patch).length) return fail(400, "No updatable fields provided.");

  const updated = await adapter.updateLead(id, patch);
  return ok({ correlation_id: correlationId, lead: updated, ...meta(adapter) });
}

export async function createFollowup(
  leadId: string,
  body: Record<string, unknown>,
  correlationId: string,
): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const blocked = writesBlocked(adapter);
  if (blocked) return blocked;
  const lead = await adapter.getLead(leadId);
  if (!lead) return fail(404, "Lead not found.");
  if (leadBlocksFollowUp(lead.status)) {
    return fail(400, "Follow-ups cannot be scheduled for Admitted, Lost, or Not Interested leads.");
  }
  const followUpDate = trimText(body.follow_up_date, 10);
  if (!isDateOnly(followUpDate)) return fail(400, "follow_up_date must be YYYY-MM-DD.");
  const followUpType = trimText(body.follow_up_type, 80) || "Call";
  if (!isAllowedFollowUpType(followUpType)) return fail(400, "follow_up_type is not allowed.");
  const status = trimText(body.status, 40) || "Pending";
  if (status !== "Pending" || !isAllowedFollowUpStatus(status)) {
    return fail(400, "New follow-ups must start as Pending.");
  }
  const followup = await adapter.createFollowup({
    lead_id: leadId,
    follow_up_date: followUpDate,
    follow_up_type: followUpType,
    status: "Pending",
    notes: trimText(body.notes, 2000),
  });
  return ok({ correlation_id: correlationId, followup, ...meta(adapter) }, 201);
}

export async function listFollowups(leadId: string, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  if (!(await adapter.getLead(leadId))) return fail(404, "Lead not found.");
  return ok({ correlation_id: correlationId, followups: await adapter.listFollowups(leadId), ...meta(adapter) });
}

export async function createTask(body: Record<string, unknown>, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const blocked = writesBlocked(adapter);
  if (blocked) return blocked;
  const title = trimText(body.title, 200);
  if (!title) return fail(400, "title is required.");
  const assignedTo = body.assigned_to == null || body.assigned_to === "" ? null : optionalUuid(body.assigned_to);
  if (body.assigned_to && !assignedTo) return fail(400, "assigned_to must be a UUID.");
  const assigneeError = await requireTaskAssignee(adapter, assignedTo);
  if (assigneeError) return assigneeError;
  const leadId = body.lead_id == null || body.lead_id === "" ? null : optionalUuid(body.lead_id);
  if (body.lead_id && !leadId) return fail(400, "lead_id must be a UUID.");
  if (leadId && !(await adapter.getLead(leadId))) return fail(404, "Lead not found.");
  const status = trimText(body.status, 40) || "Pending";
  const priority = trimText(body.priority, 40) || "Medium";
  if (!(TASK_STATUSES as readonly string[]).includes(status)) return fail(400, "Invalid task status.");
  if (!(TASK_PRIORITIES as readonly string[]).includes(priority)) return fail(400, "Invalid task priority.");
  const dueDate = body.due_date == null || body.due_date === "" ? null : trimText(body.due_date, 10);
  if (dueDate && !isDateOnly(dueDate)) return fail(400, "due_date must be YYYY-MM-DD.");

  const task = await adapter.createTask({
    title,
    description: trimText(body.description, 2000),
    assigned_to: assignedTo,
    lead_id: leadId,
    status,
    priority,
    due_date: dueDate,
  });
  return ok({ correlation_id: correlationId, task, ...meta(adapter) }, 201);
}

export async function listTasks(correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  return ok({ correlation_id: correlationId, tasks: await adapter.listTasks(), ...meta(adapter) });
}

export async function getTask(id: string, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const task = await adapter.getTask(id);
  if (!task) return fail(404, "Task not found.");
  return ok({ correlation_id: correlationId, task, ...meta(adapter) });
}

export async function patchTask(id: string, body: Record<string, unknown>, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const blocked = writesBlocked(adapter);
  if (blocked) return blocked;
  if (!(await adapter.getTask(id))) return fail(404, "Task not found.");
  const patch: { status?: string; assigned_to?: string | null; priority?: string; due_date?: string | null } = {};
  if (body.status !== undefined) {
    const status = trimText(body.status, 40);
    if (!(TASK_STATUSES as readonly string[]).includes(status)) return fail(400, "Invalid task status.");
    patch.status = status;
  }
  if (body.priority !== undefined) {
    const priority = trimText(body.priority, 40);
    if (!(TASK_PRIORITIES as readonly string[]).includes(priority)) return fail(400, "Invalid task priority.");
    patch.priority = priority;
  }
  if (body.assigned_to !== undefined) {
    if (body.assigned_to === null || body.assigned_to === "") return fail(400, "assigned_to is required.");
    const assignedTo = optionalUuid(body.assigned_to);
    if (!assignedTo) return fail(400, "assigned_to must be a UUID.");
    const assigneeError = await requireTaskAssignee(adapter, assignedTo);
    if (assigneeError) return assigneeError;
    patch.assigned_to = assignedTo;
  }
  if (body.due_date !== undefined) {
    if (body.due_date === null || body.due_date === "") patch.due_date = null;
    else {
      const dueDate = trimText(body.due_date, 10);
      if (!isDateOnly(dueDate)) return fail(400, "due_date must be YYYY-MM-DD.");
      patch.due_date = dueDate;
    }
  }
  if (!Object.keys(patch).length) return fail(400, "No updatable fields provided.");
  return ok({ correlation_id: correlationId, task: await adapter.updateTask(id, patch), ...meta(adapter) });
}

export async function createActivity(body: Record<string, unknown>, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const blocked = writesBlocked(adapter);
  if (blocked) return blocked;
  const leadId = optionalUuid(body.lead_id);
  if (!leadId) return fail(400, "lead_id must be a UUID.");
  if (!(await adapter.getLead(leadId))) return fail(404, "Lead not found.");
  const channel = trimText(body.channel, 20).toLowerCase();
  const direction = trimText(body.direction, 20).toLowerCase() || "internal";
  const notes = trimText(body.notes, 2000);
  if (!(ACTIVITY_CHANNELS as readonly string[]).includes(channel)) return fail(400, "Invalid activity channel.");
  if (!(ACTIVITY_DIRECTIONS as readonly string[]).includes(direction)) return fail(400, "Invalid activity direction.");
  if (!notes) return fail(400, "notes is required.");

  const activity = await adapter.createActivity({
    lead_id: leadId,
    channel: channel as "email" | "whatsapp" | "call" | "note",
    direction: direction as "in" | "out" | "internal",
    notes,
  });
  return ok(
    {
      correlation_id: correlationId,
      activity,
      sent: false,
      outbound_automation: false,
      ...meta(adapter),
      note: "Communication activity is logged only. No email, WhatsApp, or call is sent.",
    },
    201,
  );
}

export async function listActivities(url: URL, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const leadId = url.searchParams.get("lead_id");
  if (leadId && !optionalUuid(leadId)) return fail(400, "lead_id must be a UUID.");
  return ok({
    correlation_id: correlationId,
    activities: await adapter.listActivities(leadId || undefined),
    ...meta(adapter),
  });
}

export async function dailyReport(url: URL, correlationId: string): Promise<GatewayResult> {
  const adapter = getCrmAdapter();
  const date = url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
  if (!isDateOnly(date)) return fail(400, "date must be YYYY-MM-DD.");
  return ok({ correlation_id: correlationId, report: await adapter.dailyReport(date) });
}
