import { isValidUuid, trimString } from "@/lib/security/validate";
import { readCrmSnapshot } from "@/lib/guru/command-centre/crm";
import { bbUnavailableMessage, isBirthmarkBrahmaRequest } from "@/lib/guru/command-centre/isolation";
import { publishedKnowledgeSource, readPublishedKnowledge } from "@/lib/guru/command-centre/knowledge";
import { completeGuruPrompt, getGuruProviderStatus } from "@/lib/guru/command-centre/providers";
import { getCachedN8nRuntimeConfig } from "@/lib/integrations/runtimeSecrets";
import { detectIntent } from "@/lib/guru/command-centre/intent";
import { canApproveConsequentialActions, canUseCapability, isAdminRole } from "@/lib/guru/command-centre/permissions";
import { getCapability, suggestedCommands } from "@/lib/guru/command-centre/registry";
import { buildMockReply, buildProviderPrompt } from "@/lib/guru/command-centre/simulate";
import { getCommandCentreStore } from "@/lib/guru/command-centre/store";
import { executeRegisteredN8nWorkflow } from "@/lib/integrations/n8nOutbound";
import type {
  GuruCommandAction,
  GuruCommandDecision,
  GuruCommandExecution,
  GuruCommandMessage,
  GuruCommandSession,
} from "@/types/guru-command-centre";

export const GURU_COMMAND_MAX = 2000;

export type CommandCentreTurn = {
  session: GuruCommandSession;
  messages: GuruCommandMessage[];
  actions: GuruCommandAction[];
  executions: GuruCommandExecution[];
  mocked: boolean;
  knowledge_source: string;
};

function sessionTitle(command: string): string {
  return command.slice(0, 80) || "New command";
}

async function dryRunResult(action: GuruCommandAction): Promise<Record<string, unknown>> {
  const capability = getCapability(action.capability);
  const workflow = capability?.n8nWorkflows[0];
  const outbound =
    capability?.risk === "workflow" && workflow
      ? await executeRegisteredN8nWorkflow({
          workflowKey: workflow,
          payload: { action_id: action.id, capability: action.capability },
          idempotencyKey: action.id,
        })
      : null;
  return {
    dry_run: true,
    mocked: true,
    live_writes: false,
    outbound_communication: false,
    workflow_triggered: Boolean(outbound?.workflow_triggered),
    capability: action.capability,
    crm_apis: capability?.crmApis ?? [],
    n8n_workflows: capability?.n8nWorkflows ?? [],
    n8n_result: outbound,
    preview: action.preview,
    note: outbound
      ? `Approved. Dry-run recorded. ${outbound.note}`
      : "Approved. This phase records a dry-run only. No CRM write, external message, or n8n workflow was executed.",
  };
}

export async function loadCommandCentreSession(sessionId: string | null): Promise<CommandCentreTurn | null> {
  if (!sessionId) return null;
  const store = getCommandCentreStore();
  const session = await store.getSession(sessionId);
  if (!session) return null;
  return {
    session,
    messages: await store.listMessages(sessionId),
    actions: await store.listActions(sessionId),
    executions: await store.listExecutions(sessionId),
    mocked: true,
    knowledge_source: publishedKnowledgeSource(),
  };
}

export async function listCommandCentreSessions(actor?: { id: string | null; role: string }): Promise<GuruCommandSession[]> {
  const sessions = await getCommandCentreStore().listSessions();
  if (!actor || isAdminRole(actor.role)) return sessions;
  return sessions.filter((session) => session.created_by === actor.id);
}

export async function submitCommand(input: {
  command: unknown;
  sessionId?: unknown;
  brand?: unknown;
  actorId: string | null;
  actorRole?: string;
}): Promise<{ ok: true; turn: CommandCentreTurn } | { ok: false; status: number; error: string }> {
  const command = trimString(input.command, GURU_COMMAND_MAX);
  if (!command) return { ok: false, status: 400, error: "Enter a command." };
  if (isBirthmarkBrahmaRequest({ command, brand: input.brand })) {
    return { ok: false, status: 403, error: bbUnavailableMessage() };
  }

  const store = getCommandCentreStore();
  const role = input.actorRole || "admin";
  let session: GuruCommandSession | null = null;
  if (typeof input.sessionId === "string" && input.sessionId) {
    if (!isValidUuid(input.sessionId)) return { ok: false, status: 400, error: "session_id must be a UUID." };
    session = await store.getSession(input.sessionId);
    if (!session) return { ok: false, status: 404, error: "Command session not found." };
    if (!isAdminRole(role) && session.created_by !== input.actorId) {
      return { ok: false, status: 403, error: "You can only continue your own conversations." };
    }
  } else {
    session = await store.createSession({ title: sessionTitle(command), createdBy: input.actorId });
  }

  const intent = await detectIntent(command, role);
  if (intent.company === "bb") {
    return { ok: false, status: 403, error: bbUnavailableMessage() };
  }
  const capability = getCapability(intent.action) ?? getCapability("crm_lead_analysis")!;
  if (!canUseCapability(role, capability.id)) {
    return { ok: false, status: 403, error: "This role cannot run that workflow." };
  }
  const knowledge = await readPublishedKnowledge(capability.knowledgeCategories);
  const snapshot = await readCrmSnapshot();
  const mock = buildMockReply(command, capability, knowledge, snapshot);
  const completion = await completeGuruPrompt(
    buildProviderPrompt(command, capability, knowledge, snapshot),
    intent.clarification ? `Mock result. ${intent.clarification}` : mock.reply,
  );
  const reply = intent.clarification
    ? completion.mocked
      ? `Mock result. ${intent.clarification}`
      : intent.clarification
    : completion.mocked && !completion.text.startsWith("Mock result")
      ? `Mock result. ${completion.text}`
      : completion.text;

  await store.addMessage({
    sessionId: session.id,
    role: "user",
    content: command,
    capability: capability.id,
    mocked: false,
    provider: null,
  });
  const assistant = await store.addMessage({
    sessionId: session.id,
    role: "assistant",
    content: reply,
    capability: capability.id,
    mocked: completion.mocked,
    provider: completion.provider,
  });

  const action = await store.createAction({
    sessionId: session.id,
    messageId: assistant.id,
    capability: capability.id,
    title: capability.label,
    preview: {
      ...mock.preview,
      command,
      knowledge_source: publishedKnowledgeSource(),
      knowledge_titles: knowledge.map((row) => row.title),
      crm_apis: capability.crmApis,
      n8n_workflows: capability.n8nWorkflows,
      mocked: completion.mocked || snapshot.mocked,
      approval_required: capability.requiresApproval,
      intent,
    },
    risk: capability.risk,
    requiresApproval: capability.requiresApproval,
  });

  if (!capability.requiresApproval) {
    await store.createExecution({
      sessionId: session.id,
      actionId: action.id,
      status: "completed",
      mocked: completion.mocked || snapshot.mocked,
      result: {
        dry_run: true,
        mocked: completion.mocked || snapshot.mocked,
        live_writes: false,
        outbound_communication: false,
        workflow_triggered: false,
        preview: action.preview,
        note: "Read or draft completed without CRM writes or outbound communication.",
      },
      safeError: null,
      createdBy: input.actorId,
    });
  }

  await store.touchSession(session.id, sessionTitle(command));
  const turn = await loadCommandCentreSession(session.id);
  if (!turn) return { ok: false, status: 500, error: "Command session could not be reloaded." };
  return { ok: true, turn: { ...turn, mocked: completion.mocked } };
}

export async function decideCommandAction(input: {
  actionId: unknown;
  decision: unknown;
  actorId: string | null;
  actorRole?: string;
}): Promise<{ ok: true; turn: CommandCentreTurn } | { ok: false; status: number; error: string }> {
  const actionId = typeof input.actionId === "string" ? input.actionId : "";
  const decision = input.decision as GuruCommandDecision;
  if (!isValidUuid(actionId)) return { ok: false, status: 400, error: "action_id must be a UUID." };
  if (decision !== "approve" && decision !== "reject" && decision !== "cancel") {
    return { ok: false, status: 400, error: "Choose approve, reject, or cancel." };
  }

  const store = getCommandCentreStore();
  const action = await store.getAction(actionId);
  if (!action) return { ok: false, status: 404, error: "Proposed action not found." };
  const role = input.actorRole || "admin";
  if (decision === "approve" && action.requires_approval && !canApproveConsequentialActions(role)) {
    return { ok: false, status: 403, error: "Admin approval is required for this action." };
  }
  const session = await store.getSession(action.session_id);
  if (!isAdminRole(role) && session?.created_by !== input.actorId) {
    return { ok: false, status: 403, error: "You can only decide your own conversations." };
  }

  const decided = await store.decideAction({
    actionId,
    decision,
    actorId: input.actorId,
    result: await dryRunResult(action),
  });
  if (!decided.ok) return decided;

  const turn = await loadCommandCentreSession(decided.sessionId);
  if (!turn) return { ok: false, status: 500, error: "Command session could not be reloaded." };
  return { ok: true, turn };
}

export function commandCentreBootstrap() {
  const providers = getGuruProviderStatus();
  const n8n = getCachedN8nRuntimeConfig();
  return {
    brand: "aj" as const,
    bb_execution: "unavailable",
    live_writes: false,
    outbound_communication: false,
    workflow_execution: false,
    knowledge_source: publishedKnowledgeSource(),
    providers,
    n8n: {
      configured: Boolean(n8n.baseUrl),
      callback_path: n8n.callbackPath,
      workflows: n8n.workflows.map((item) => ({
        key: item.key,
        name: item.name,
        mapped: Boolean(item.webhook_url),
      })),
    },
    suggested_commands: suggestedCommands(),
    capabilities: suggestedCommands(),
  };
}
