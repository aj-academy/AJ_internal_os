import type { GuruCommandAction, GuruCommandExecution, GuruCommandMessage, GuruIntentResult } from "@/types/guru-command-centre";
import { preferredReplyLanguage, type GuruLanguage } from "@/lib/guru/command-centre/language";

export type GuruConversationMemory = {
  preferred_language: GuruLanguage;
  pending_action: string | null;
  missing_fields: string[];
  referenced_records: Array<{ id: string; name: string }>;
  last_verified_outcome: string | null;
  history: string;
};

export function buildConversationMemory(input: {
  messages: GuruCommandMessage[];
  actions: GuruCommandAction[];
  executions: GuruCommandExecution[];
  pending?: GuruIntentResult | null;
}): GuruConversationMemory {
  const lastUser = [...input.messages].reverse().find((message) => message.role === "user");
  const latestAction = input.actions[0];
  const latestExecution = input.executions[0];
  const records = Array.isArray(latestAction?.preview.intent && (latestAction.preview.intent as GuruIntentResult).records)
    ? ((latestAction?.preview.intent as GuruIntentResult).records ?? []).map((row) => ({ id: row.id, name: row.name }))
    : [];
  return {
    preferred_language: preferredReplyLanguage(lastUser?.content ?? "", null),
    pending_action: input.pending?.action ?? latestAction?.capability ?? null,
    missing_fields: input.pending?.missing_fields ?? [],
    referenced_records: records,
    last_verified_outcome: latestExecution
      ? latestExecution.status === "completed"
        ? "Previous action was recorded as a dry-run. No live CRM write or outbound message occurred."
        : latestExecution.safe_error
      : null,
    history: input.messages
      .slice(-10)
      .map((message) => `${message.role}: ${message.content.slice(0, 400)}`)
      .join("\n"),
  };
}

export function memoryDigest(memory: GuruConversationMemory): string {
  return [
    `Preferred reply language: ${memory.preferred_language}`,
    memory.pending_action ? `Pending task: ${memory.pending_action}` : "",
    memory.missing_fields.length ? `Missing fields: ${memory.missing_fields.join(", ")}` : "",
    memory.referenced_records.length
      ? `Previously referenced records: ${memory.referenced_records.map((row) => row.name).join(", ")}`
      : "",
    memory.last_verified_outcome ? `Previous verified outcome: ${memory.last_verified_outcome}` : "",
    memory.history ? `Recent conversation:\n${memory.history}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}
