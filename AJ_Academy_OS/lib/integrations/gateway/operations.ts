import {
  buildDailyReport,
  findDuplicateLead,
  getMockLead,
  getMockTask,
  insertMockActivity,
  insertMockFollowup,
  insertMockLead,
  insertMockTask,
  listMockActivities,
  listMockFollowups,
  listMockLeads,
  listMockTasks,
  updateMockLead,
  updateMockTask,
} from "./mockStore";
import { normalizeEmail, normalizePhone } from "./phone";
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

export function createLead(body: Record<string, unknown>, correlationId: string): GatewayResult {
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
  if (body.assigned_to && !assignedTo) return fail(400, "assigned_to must be a UUID.");

  const duplicate = findDuplicateLead(phone, email);
  if (duplicate) {
    const matchedOn = normalizePhone(phone) && normalizePhone(duplicate.phone) === normalizePhone(phone) ? "phone" : "email";
    return ok({
      correlation_id: correlationId,
      result: "duplicate_skipped",
      client_id: duplicate.id,
      matched_on: matchedOn,
      lead: duplicate,
      mocked: true,
      live_writes: false,
    });
  }

  const lead = insertMockLead({
    lead_name: leadName,
    phone,
    email,
    source,
    status: "New Lead",
    assigned_to: assignedTo,
    notes,
  });

  return ok(
    {
      correlation_id: correlationId,
      result: "created",
      client_id: lead.id,
      matched_on: null,
      lead,
      mocked: true,
      live_writes: false,
    },
    201,
  );
}

export function listLeads(url: URL, correlationId: string): GatewayResult {
  const leads = listMockLeads({
    phone: url.searchParams.get("phone") || undefined,
    email: url.searchParams.get("email") || undefined,
    status: url.searchParams.get("status") || undefined,
  });
  return ok({ correlation_id: correlationId, leads, mocked: true });
}

export function getLead(id: string, correlationId: string): GatewayResult {
  const lead = getMockLead(id);
  if (!lead) return fail(404, "Lead not found.");
  return ok({ correlation_id: correlationId, lead, mocked: true });
}

export function patchLead(id: string, body: Record<string, unknown>, correlationId: string): GatewayResult {
  const lead = getMockLead(id);
  if (!lead) return fail(404, "Lead not found.");

  const patch: { status?: string; assigned_to?: string | null; notes?: string; lead_name?: string } = {};
  if (body.status !== undefined) {
    const status = trimText(body.status, 80);
    if (!status) return fail(400, "status cannot be empty.");
    patch.status = status;
  }
  if (body.assigned_to !== undefined) {
    if (body.assigned_to === null || body.assigned_to === "") {
      patch.assigned_to = null;
    } else {
      const assignedTo = optionalUuid(body.assigned_to);
      if (!assignedTo) return fail(400, "assigned_to must be a UUID.");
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

  const updated = updateMockLead(id, patch);
  return ok({ correlation_id: correlationId, lead: updated, mocked: true, live_writes: false });
}

export function createFollowup(leadId: string, body: Record<string, unknown>, correlationId: string): GatewayResult {
  if (!getMockLead(leadId)) return fail(404, "Lead not found.");
  const followUpDate = trimText(body.follow_up_date, 10);
  if (!isDateOnly(followUpDate)) return fail(400, "follow_up_date must be YYYY-MM-DD.");
  const followup = insertMockFollowup({
    lead_id: leadId,
    follow_up_date: followUpDate,
    follow_up_type: trimText(body.follow_up_type, 80) || "Call",
    status: trimText(body.status, 40) || "Pending",
    notes: trimText(body.notes, 2000),
  });
  return ok({ correlation_id: correlationId, followup, mocked: true, live_writes: false }, 201);
}

export function listFollowups(leadId: string, correlationId: string): GatewayResult {
  if (!getMockLead(leadId)) return fail(404, "Lead not found.");
  return ok({ correlation_id: correlationId, followups: listMockFollowups(leadId), mocked: true });
}

export function createTask(body: Record<string, unknown>, correlationId: string): GatewayResult {
  const title = trimText(body.title, 200);
  if (!title) return fail(400, "title is required.");
  const assignedTo = body.assigned_to == null || body.assigned_to === "" ? null : optionalUuid(body.assigned_to);
  if (body.assigned_to && !assignedTo) return fail(400, "assigned_to must be a UUID.");
  const leadId = body.lead_id == null || body.lead_id === "" ? null : optionalUuid(body.lead_id);
  if (body.lead_id && !leadId) return fail(400, "lead_id must be a UUID.");
  if (leadId && !getMockLead(leadId)) return fail(404, "Lead not found.");
  const status = trimText(body.status, 40) || "Pending";
  const priority = trimText(body.priority, 40) || "Medium";
  if (!(TASK_STATUSES as readonly string[]).includes(status)) return fail(400, "Invalid task status.");
  if (!(TASK_PRIORITIES as readonly string[]).includes(priority)) return fail(400, "Invalid task priority.");
  const dueDate = body.due_date == null || body.due_date === "" ? null : trimText(body.due_date, 10);
  if (dueDate && !isDateOnly(dueDate)) return fail(400, "due_date must be YYYY-MM-DD.");

  const task = insertMockTask({
    title,
    description: trimText(body.description, 2000),
    assigned_to: assignedTo,
    lead_id: leadId,
    status,
    priority,
    due_date: dueDate,
  });
  return ok({ correlation_id: correlationId, task, mocked: true, live_writes: false }, 201);
}

export function listTasks(correlationId: string): GatewayResult {
  return ok({ correlation_id: correlationId, tasks: listMockTasks(), mocked: true });
}

export function getTask(id: string, correlationId: string): GatewayResult {
  const task = getMockTask(id);
  if (!task) return fail(404, "Task not found.");
  return ok({ correlation_id: correlationId, task, mocked: true });
}

export function patchTask(id: string, body: Record<string, unknown>, correlationId: string): GatewayResult {
  if (!getMockTask(id)) return fail(404, "Task not found.");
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
    if (body.assigned_to === null || body.assigned_to === "") patch.assigned_to = null;
    else {
      const assignedTo = optionalUuid(body.assigned_to);
      if (!assignedTo) return fail(400, "assigned_to must be a UUID.");
      patch.assigned_to = assignedTo;
    }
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
  return ok({ correlation_id: correlationId, task: updateMockTask(id, patch), mocked: true, live_writes: false });
}

export function createActivity(body: Record<string, unknown>, correlationId: string): GatewayResult {
  const leadId = optionalUuid(body.lead_id);
  if (!leadId) return fail(400, "lead_id must be a UUID.");
  if (!getMockLead(leadId)) return fail(404, "Lead not found.");
  const channel = trimText(body.channel, 20).toLowerCase();
  const direction = trimText(body.direction, 20).toLowerCase() || "internal";
  const notes = trimText(body.notes, 2000);
  if (!(ACTIVITY_CHANNELS as readonly string[]).includes(channel)) return fail(400, "Invalid activity channel.");
  if (!(ACTIVITY_DIRECTIONS as readonly string[]).includes(direction)) return fail(400, "Invalid activity direction.");
  if (!notes) return fail(400, "notes is required.");

  const activity = insertMockActivity({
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
      mocked: true,
      live_writes: false,
      note: "Communication activity is logged only. No email, WhatsApp, or call is sent.",
    },
    201,
  );
}

export function listActivities(url: URL, correlationId: string): GatewayResult {
  const leadId = url.searchParams.get("lead_id");
  if (leadId && !optionalUuid(leadId)) return fail(400, "lead_id must be a UUID.");
  return ok({
    correlation_id: correlationId,
    activities: listMockActivities(leadId || undefined),
    mocked: true,
  });
}

export function dailyReport(url: URL, correlationId: string): GatewayResult {
  const date = url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
  if (!isDateOnly(date)) return fail(400, "date must be YYYY-MM-DD.");
  return ok({ correlation_id: correlationId, report: buildDailyReport(date) });
}
