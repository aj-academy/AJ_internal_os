import { randomUUID } from "node:crypto";
import { isValidUuid } from "@/lib/security/validate";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  GuruCommandAction,
  GuruCommandCapability,
  GuruCommandDecision,
  GuruCommandExecution,
  GuruCommandMessage,
  GuruCommandRisk,
  GuruCommandSession,
} from "@/types/guru-command-centre";

export type CreateActionInput = {
  sessionId: string;
  messageId: string | null;
  capability: GuruCommandCapability;
  title: string;
  preview: Record<string, unknown>;
  risk: GuruCommandRisk;
  requiresApproval: boolean;
};

export type CommandCentreStore = {
  listSessions(): Promise<GuruCommandSession[]>;
  createSession(input: { title: string; createdBy: string | null }): Promise<GuruCommandSession>;
  getSession(id: string): Promise<GuruCommandSession | null>;
  touchSession(id: string, title?: string): Promise<void>;
  addMessage(input: {
    sessionId: string;
    role: GuruCommandMessage["role"];
    content: string;
    capability: GuruCommandCapability | null;
    mocked: boolean;
    provider: string | null;
  }): Promise<GuruCommandMessage>;
  listMessages(sessionId: string): Promise<GuruCommandMessage[]>;
  createAction(input: CreateActionInput): Promise<GuruCommandAction>;
  getAction(id: string): Promise<GuruCommandAction | null>;
  listActions(sessionId: string): Promise<GuruCommandAction[]>;
  updateAction(
    id: string,
    patch: Partial<Pick<GuruCommandAction, "status" | "decided_by" | "decided_at">>,
  ): Promise<GuruCommandAction | null>;
  createExecution(input: {
    sessionId: string;
    actionId: string | null;
    status: GuruCommandExecution["status"];
    mocked: boolean;
    result: Record<string, unknown>;
    safeError: string | null;
    createdBy: string | null;
  }): Promise<GuruCommandExecution>;
  listExecutions(sessionId: string): Promise<GuruCommandExecution[]>;
  updateExecution(
    actionId: string,
    patch: Partial<Pick<GuruCommandExecution, "status" | "mocked" | "workflow_triggered" | "result" | "safe_error">>,
  ): Promise<GuruCommandExecution | null>;
  decideAction(input: {
    actionId: string;
    decision: GuruCommandDecision;
    actorId: string | null;
    result: Record<string, unknown>;
  }): Promise<
    | { ok: true; sessionId: string; idempotent: boolean }
    | { ok: false; status: number; error: string }
  >;
};

function nowIso(): string {
  return new Date().toISOString();
}

function decisionMessage(decision: GuruCommandDecision): string {
  if (decision === "approve") {
    return "Mock result: action approved and recorded as a dry-run. No CRM write, WhatsApp, email, social post, or n8n workflow was executed.";
  }
  if (decision === "reject") return "Action rejected. Nothing was executed.";
  return "Action cancelled. Nothing was executed.";
}

function createMemoryStore(): CommandCentreStore {
  const sessions = new Map<string, GuruCommandSession>();
  const messages = new Map<string, GuruCommandMessage[]>();
  const actions = new Map<string, GuruCommandAction>();
  const executions = new Map<string, GuruCommandExecution[]>();
  const actionLocks = new Map<string, Promise<void>>();

  async function withActionLock<T>(actionId: string, work: () => Promise<T>): Promise<T> {
    const previous = actionLocks.get(actionId) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    actionLocks.set(
      actionId,
      previous.then(() => current),
    );
    await previous;
    try {
      return await work();
    } finally {
      release();
    }
  }

  return {
    async listSessions() {
      return [...sessions.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    },
    async createSession(input) {
      const session: GuruCommandSession = {
        id: randomUUID(),
        brand: "aj",
        title: input.title,
        created_by: input.createdBy,
        created_at: nowIso(),
        updated_at: nowIso(),
      };
      sessions.set(session.id, session);
      messages.set(session.id, []);
      executions.set(session.id, []);
      return session;
    },
    async getSession(id) {
      return sessions.get(id) ?? null;
    },
    async touchSession(id, title) {
      const session = sessions.get(id);
      if (!session) return;
      session.updated_at = nowIso();
      if (title) session.title = title;
    },
    async addMessage(input) {
      const message: GuruCommandMessage = {
        id: randomUUID(),
        session_id: input.sessionId,
        role: input.role,
        content: input.content,
        capability: input.capability,
        mocked: input.mocked,
        provider: input.provider,
        created_at: nowIso(),
      };
      const list = messages.get(input.sessionId) ?? [];
      list.push(message);
      messages.set(input.sessionId, list);
      return message;
    },
    async listMessages(sessionId) {
      return [...(messages.get(sessionId) ?? [])];
    },
    async createAction(input) {
      const action: GuruCommandAction = {
        id: randomUUID(),
        session_id: input.sessionId,
        message_id: input.messageId,
        capability: input.capability,
        title: input.title,
        preview: input.preview,
        risk: input.risk,
        requires_approval: input.requiresApproval,
        status: input.requiresApproval ? "proposed" : "executed",
        decided_by: null,
        decided_at: null,
        created_at: nowIso(),
      };
      actions.set(action.id, action);
      return action;
    },
    async getAction(id) {
      return actions.get(id) ?? null;
    },
    async listActions(sessionId) {
      return [...actions.values()]
        .filter((action) => action.session_id === sessionId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },
    async updateAction(id, patch) {
      const action = actions.get(id);
      if (!action) return null;
      Object.assign(action, patch);
      return action;
    },
    async createExecution(input) {
      if (input.actionId) {
        const existing = [...executions.values()]
          .flat()
          .find((row) => row.action_id === input.actionId);
        if (existing) return existing;
      }
      const execution: GuruCommandExecution = {
        id: randomUUID(),
        session_id: input.sessionId,
        action_id: input.actionId,
        status: input.status,
        mocked: input.mocked,
        live_writes: false,
        outbound_communication: false,
        workflow_triggered: false,
        result: input.result,
        safe_error: input.safeError,
        created_by: input.createdBy,
        created_at: nowIso(),
      };
      const list = executions.get(input.sessionId) ?? [];
      list.push(execution);
      executions.set(input.sessionId, list);
      return execution;
    },
    async listExecutions(sessionId) {
      return [...(executions.get(sessionId) ?? [])];
    },
    async updateExecution(actionId, patch) {
      const row = [...executions.values()].flat().find((item) => item.action_id === actionId);
      if (!row) return null;
      Object.assign(row, patch, {
        live_writes: false,
        outbound_communication: false,
      });
      return row;
    },
    async decideAction(input) {
      return withActionLock(input.actionId, async () => {
        const action = actions.get(input.actionId);
        if (!action) return { ok: false, status: 404, error: "Proposed action not found." };

        const sameDecision =
          (input.decision === "approve" && (action.status === "approved" || action.status === "executed")) ||
          (input.decision === "reject" && action.status === "rejected") ||
          (input.decision === "cancel" && action.status === "cancelled");

        if (sameDecision) {
          if (input.decision === "approve") {
            await this.createExecution({
              sessionId: action.session_id,
              actionId: action.id,
              status: "completed",
              mocked: true,
              result: input.result,
              safeError: null,
              createdBy: input.actorId,
            });
            action.status = "executed";
          }
          return { ok: true, sessionId: action.session_id, idempotent: true };
        }

        if (action.status !== "proposed") {
          return { ok: false, status: 409, error: "This action is no longer waiting for a decision." };
        }
        if (input.decision === "approve" && !action.requires_approval) {
          return { ok: false, status: 409, error: "This action does not require approval." };
        }

        action.status = input.decision === "approve" ? "executed" : input.decision === "reject" ? "rejected" : "cancelled";
        action.decided_by = input.actorId;
        action.decided_at = nowIso();

        await this.addMessage({
          sessionId: action.session_id,
          role: "system",
          content: decisionMessage(input.decision),
          capability: action.capability,
          mocked: true,
          provider: "mock",
        });

        if (input.decision === "approve") {
          await this.createExecution({
            sessionId: action.session_id,
            actionId: action.id,
            status: "completed",
            mocked: true,
            result: input.result,
            safeError: null,
            createdBy: input.actorId,
          });
        }

        return { ok: true, sessionId: action.session_id, idempotent: false };
      });
    },
  };
}

function asSession(row: Record<string, unknown>): GuruCommandSession {
  return {
    id: String(row.id),
    brand: "aj",
    title: typeof row.title === "string" ? row.title : "New command",
    created_by: typeof row.created_by === "string" ? row.created_by : null,
    created_at: String(row.created_at ?? ""),
    updated_at: String(row.updated_at ?? ""),
  };
}

function asMessage(row: Record<string, unknown>): GuruCommandMessage {
  return {
    id: String(row.id),
    session_id: String(row.session_id),
    role: row.role === "assistant" || row.role === "system" ? row.role : "user",
    content: typeof row.content === "string" ? row.content : "",
    capability: typeof row.capability === "string" ? (row.capability as GuruCommandCapability) : null,
    mocked: row.mocked !== false,
    provider: typeof row.provider === "string" ? row.provider : null,
    created_at: String(row.created_at ?? ""),
  };
}

function asAction(row: Record<string, unknown>): GuruCommandAction {
  return {
    id: String(row.id),
    session_id: String(row.session_id),
    message_id: typeof row.message_id === "string" ? row.message_id : null,
    capability: row.capability as GuruCommandCapability,
    title: typeof row.title === "string" ? row.title : "",
    preview: row.preview && typeof row.preview === "object" ? (row.preview as Record<string, unknown>) : {},
    risk: row.risk as GuruCommandRisk,
    requires_approval: row.requires_approval !== false,
    status: row.status as GuruCommandAction["status"],
    decided_by: typeof row.decided_by === "string" ? row.decided_by : null,
    decided_at: typeof row.decided_at === "string" ? row.decided_at : null,
    created_at: String(row.created_at ?? ""),
  };
}

function asExecution(row: Record<string, unknown>): GuruCommandExecution {
  return {
    id: String(row.id),
    session_id: String(row.session_id),
    action_id: typeof row.action_id === "string" ? row.action_id : null,
    status: row.status === "failed" || row.status === "blocked" ? row.status : "completed",
    mocked: row.mocked !== false,
    live_writes: false,
    outbound_communication: false,
    workflow_triggered: row.workflow_triggered === true,
    result: row.result && typeof row.result === "object" ? (row.result as Record<string, unknown>) : {},
    safe_error: typeof row.safe_error === "string" ? row.safe_error : null,
    created_by: typeof row.created_by === "string" ? row.created_by : null,
    created_at: String(row.created_at ?? ""),
  };
}

function createSupabaseStore(): CommandCentreStore {
  const admin = createAdminClient();

  async function assertOk(error: { message?: string } | null, fallback: string) {
    if (error) throw new Error(error.message || fallback);
  }

  return {
    async listSessions() {
      const { data, error } = await admin
        .from("aj_guru_command_sessions")
        .select("*")
        .eq("brand", "aj")
        .order("updated_at", { ascending: false })
        .limit(20);
      await assertOk(error, "Could not load command sessions.");
      return (data ?? []).map((row) => asSession(row as Record<string, unknown>));
    },
    async createSession(input) {
      const { data, error } = await admin
        .from("aj_guru_command_sessions")
        .insert({ brand: "aj", title: input.title, created_by: input.createdBy })
        .select("*")
        .single();
      await assertOk(error, "Could not create command session.");
      return asSession(data as Record<string, unknown>);
    },
    async getSession(id) {
      const { data, error } = await admin
        .from("aj_guru_command_sessions")
        .select("*")
        .eq("id", id)
        .eq("brand", "aj")
        .maybeSingle();
      await assertOk(error, "Could not load command session.");
      return data ? asSession(data as Record<string, unknown>) : null;
    },
    async touchSession(id, title) {
      const patch: Record<string, unknown> = { updated_at: nowIso() };
      if (title) patch.title = title;
      const { error } = await admin.from("aj_guru_command_sessions").update(patch).eq("id", id).eq("brand", "aj");
      await assertOk(error, "Could not update command session.");
    },
    async addMessage(input) {
      const { data, error } = await admin
        .from("aj_guru_command_messages")
        .insert({
          brand: "aj",
          session_id: input.sessionId,
          role: input.role,
          content: input.content,
          capability: input.capability,
          mocked: input.mocked,
          provider: input.provider,
        })
        .select("*")
        .single();
      await assertOk(error, "Could not store command message.");
      return asMessage(data as Record<string, unknown>);
    },
    async listMessages(sessionId) {
      const { data, error } = await admin
        .from("aj_guru_command_messages")
        .select("*")
        .eq("session_id", sessionId)
        .eq("brand", "aj")
        .order("created_at", { ascending: true });
      await assertOk(error, "Could not load command messages.");
      return (data ?? []).map((row) => asMessage(row as Record<string, unknown>));
    },
    async createAction(input) {
      const { data, error } = await admin
        .from("aj_guru_command_actions")
        .insert({
          brand: "aj",
          session_id: input.sessionId,
          message_id: input.messageId,
          capability: input.capability,
          title: input.title,
          preview: input.preview,
          risk: input.risk,
          requires_approval: input.requiresApproval,
          status: input.requiresApproval ? "proposed" : "executed",
        })
        .select("*")
        .single();
      await assertOk(error, "Could not store proposed action.");
      return asAction(data as Record<string, unknown>);
    },
    async getAction(id) {
      const { data, error } = await admin
        .from("aj_guru_command_actions")
        .select("*")
        .eq("id", id)
        .eq("brand", "aj")
        .maybeSingle();
      await assertOk(error, "Could not load proposed action.");
      return data ? asAction(data as Record<string, unknown>) : null;
    },
    async listActions(sessionId) {
      const { data, error } = await admin
        .from("aj_guru_command_actions")
        .select("*")
        .eq("session_id", sessionId)
        .eq("brand", "aj")
        .order("created_at", { ascending: false });
      await assertOk(error, "Could not load proposed actions.");
      return (data ?? []).map((row) => asAction(row as Record<string, unknown>));
    },
    async updateAction(id, patch) {
      const { data, error } = await admin
        .from("aj_guru_command_actions")
        .update(patch)
        .eq("id", id)
        .eq("brand", "aj")
        .select("*")
        .maybeSingle();
      await assertOk(error, "Could not update proposed action.");
      return data ? asAction(data as Record<string, unknown>) : null;
    },
    async createExecution(input) {
      const { data, error } = await admin
        .from("aj_guru_command_executions")
        .insert({
          brand: "aj",
          session_id: input.sessionId,
          action_id: input.actionId,
          status: input.status,
          mocked: input.mocked,
          live_writes: false,
          outbound_communication: false,
          workflow_triggered: false,
          result: input.result,
          safe_error: input.safeError,
          created_by: input.createdBy,
        })
        .select("*")
        .single();
      if (error && input.actionId && /duplicate|unique/i.test(error.message ?? "")) {
        const existing = await admin
          .from("aj_guru_command_executions")
          .select("*")
          .eq("action_id", input.actionId)
          .eq("brand", "aj")
          .maybeSingle();
        await assertOk(existing.error, "Could not load execution record.");
        if (existing.data) return asExecution(existing.data as Record<string, unknown>);
      }
      await assertOk(error, "Could not store execution record.");
      return asExecution(data as Record<string, unknown>);
    },
    async listExecutions(sessionId) {
      const { data, error } = await admin
        .from("aj_guru_command_executions")
        .select("*")
        .eq("session_id", sessionId)
        .eq("brand", "aj")
        .order("created_at", { ascending: false });
      await assertOk(error, "Could not load execution records.");
      return (data ?? []).map((row) => asExecution(row as Record<string, unknown>));
    },
    async updateExecution(actionId, patch) {
      const { data, error } = await admin
        .from("aj_guru_command_executions")
        .update({
          ...patch,
          live_writes: false,
          outbound_communication: false,
        })
        .eq("action_id", actionId)
        .eq("brand", "aj")
        .select("*")
        .maybeSingle();
      await assertOk(error, "Could not update execution record.");
      return data ? asExecution(data as Record<string, unknown>) : null;
    },
    async decideAction(input) {
      const actorId = input.actorId && isValidUuid(input.actorId) ? input.actorId : null;
      const { data, error } = await admin.rpc("aj_guru_command_decide_action", {
        p_action_id: input.actionId,
        p_decision: input.decision,
        p_actor_id: actorId,
        p_result: input.result,
      });
      await assertOk(error, "Could not record the decision.");
      const payload = (data ?? {}) as Record<string, unknown>;
      if (payload.ok !== true) {
        return {
          ok: false,
          status: typeof payload.status === "number" ? payload.status : 409,
          error: typeof payload.error === "string" ? payload.error : "Could not record the decision.",
        };
      }
      return {
        ok: true,
        sessionId: String(payload.session_id ?? ""),
        idempotent: payload.idempotent === true,
      };
    },
  };
}

const memoryStore = createMemoryStore();
let storeOverride: CommandCentreStore | null = null;

export function setCommandCentreStoreForTests(store: CommandCentreStore | null) {
  storeOverride = store;
}

export function createMemoryCommandCentreStore(): CommandCentreStore {
  return createMemoryStore();
}

export function getCommandCentreStore(): CommandCentreStore {
  if (storeOverride) return storeOverride;
  if ((process.env.AJ_GURU_COMMAND_PERSIST || "").trim().toLowerCase() === "memory") {
    return memoryStore;
  }
  return createSupabaseStore();
}

export function commandCentreTableMissingMessage(errorMessage: string | undefined): string | null {
  const message = errorMessage ?? "";
  if (/aj_guru_command_|aj_guru_workflow_|schema cache|does not exist|Could not find the table/i.test(message)) {
    return "Command Centre tables are missing. Run AJ_Academy_SB/aj_guru_command_centre_schema.sql and AJ_Academy_SB/aj_guru_command_release_fixes_schema.sql after the Knowledge Base SQL, then reload.";
  }
  return null;
}
