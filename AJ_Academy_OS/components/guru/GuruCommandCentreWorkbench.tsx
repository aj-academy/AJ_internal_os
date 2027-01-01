"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Copy, Loader2, Menu, PanelLeft, Paperclip, Send, Volume2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTimeIST } from "@/lib/datetime";
import { validateGuruAttachment } from "@/lib/guru/command-centre/attachmentRules";
import { GuruVoiceControls, playGuruReply } from "@/components/guru/GuruVoiceControls";
import type {
  GuruCommandAction,
  GuruCommandExecution,
  GuruCommandMessage,
  GuruCommandSession,
  GuruProviderStatus,
} from "@/types/guru-command-centre";

type SuggestedCommand = { capability: string; label: string; command: string };

type GatewayStatus = {
  enabled: boolean;
  mode: string;
  live_writes: boolean;
  outbound_automation: boolean;
};

type CommandTurn = {
  session: GuruCommandSession;
  messages: GuruCommandMessage[];
  actions: GuruCommandAction[];
  executions: GuruCommandExecution[];
  mocked: boolean;
};

type BootstrapPayload = {
  providers?: GuruProviderStatus;
  suggested_commands?: SuggestedCommand[];
  sessions?: GuruCommandSession[];
  turn?: CommandTurn | null;
  error?: string;
  live_writes?: boolean;
  outbound_communication?: boolean;
  workflow_execution?: boolean;
  bb_execution?: string;
  knowledge_source?: string;
};

type PendingAttachment = {
  name: string;
  size: number;
  preview: string;
  kind?: string;
};

function previewValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function actionFields(action: GuruCommandAction): Array<{ label: string; value: string }> {
  const intent = action.preview.intent && typeof action.preview.intent === "object" ? (action.preview.intent as Record<string, unknown>) : {};
  const fields = intent.fields && typeof intent.fields === "object" ? (intent.fields as Record<string, unknown>) : {};
  const rows = [
    { label: "Action", value: action.title },
    { label: "Name", value: previewValue(fields.name) },
    { label: "Phone", value: previewValue(fields.phone) },
    { label: "Lead", value: previewValue(fields.lead) || previewValue(fields.query) },
    { label: "College", value: previewValue(fields.college_name) },
    { label: "Task", value: previewValue(fields.task) },
  ].filter((row) => row.value);
  if (Array.isArray(intent.missing_fields) && intent.missing_fields.length) {
    rows.push({ label: "Still needed", value: intent.missing_fields.join(", ") });
  }
  return rows;
}

export function GuruCommandCentreWorkbench({
  apiBase = "/api/admin/guru/command-center",
  showGateway = true,
}: {
  apiBase?: string;
  showGateway?: boolean;
}) {
  const isAdminSurface = apiBase.startsWith("/api/admin/");
  const [command, setCommand] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [retryCommand, setRetryCommand] = useState<string | null>(null);
  const [deciding, setDeciding] = useState<"approve" | "reject" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<GuruCommandSession[]>([]);
  const [suggested, setSuggested] = useState<SuggestedCommand[]>([]);
  const [providers, setProviders] = useState<GuruProviderStatus | null>(null);
  const [knowledgeSource, setKnowledgeSource] = useState("aj_guru_knowledge_published");
  const [turn, setTurn] = useState<CommandTurn | null>(null);
  const [gateway, setGateway] = useState<GatewayStatus | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyCollapsed, setHistoryCollapsed] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [attachmentSummary, setAttachmentSummary] = useState("");
  const [uploading, setUploading] = useState(false);
  const [turnPhase, setTurnPhase] = useState<"idle" | "understanding" | "preparing">("idle");
  const [transcriptNote, setTranscriptNote] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const pendingAction = useMemo(
    () => turn?.actions.find((action) => action.status === "proposed" && action.requires_approval) ?? null,
    [turn],
  );

  const filteredSessions = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return sessions;
    return sessions.filter((session) => session.title.toLowerCase().includes(query));
  }, [search, sessions]);

  const conversationStarted = Boolean(turn?.messages.length);

  const applyPayload = useCallback((payload: BootstrapPayload) => {
    if (payload.sessions) setSessions(payload.sessions);
    if (payload.suggested_commands) setSuggested(payload.suggested_commands.slice(0, 4));
    if (payload.providers) setProviders(payload.providers);
    if (payload.knowledge_source) setKnowledgeSource(payload.knowledge_source);
    if (payload.turn !== undefined) setTurn(payload.turn);
  }, []);

  const load = useCallback(
    async (sessionId?: string) => {
      setLoading(true);
      setError(null);
      const qs = sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : "";
      const res = await fetch(`${apiBase}${qs}`);
      const payload = (await res.json()) as BootstrapPayload;
      if (!res.ok) {
        setError(payload.error ?? "Could not load GURU.");
        setLoading(false);
        return;
      }
      applyPayload(payload);
      setLoading(false);
    },
    [apiBase, applyPayload],
  );

  const loadGateway = useCallback(async () => {
    if (!showGateway) return;
    const res = await fetch("/api/admin/integrations/gateway");
    const payload = (await res.json()) as GatewayStatus & { error?: string };
    if (!res.ok) return;
    setGateway({
      enabled: payload.enabled,
      mode: payload.mode,
      live_writes: payload.live_writes,
      outbound_automation: payload.outbound_automation,
    });
  }, [showGateway]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load();
      void loadGateway();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load, loadGateway]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [turn?.messages.length, submitting]);

  async function submit(nextCommand = command) {
    const text = nextCommand.trim();
    if ((!text && !attachmentSummary) || submitting) return;
    setSubmitting(true);
    setTurnPhase("understanding");
    setError(null);
    setRetryCommand(text);
    const phaseTimer = window.setTimeout(() => setTurnPhase("preparing"), 700);
    const res = await fetch(apiBase, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        command: text,
        session_id: turn?.session.id,
        attachment_summary: attachmentSummary || undefined,
      }),
    });
    const payload = (await res.json()) as BootstrapPayload;
    window.clearTimeout(phaseTimer);
    if (!res.ok) {
      setError(payload.error ?? "Could not process the message.");
      setSubmitting(false);
      setTurnPhase("idle");
      return;
    }
    setCommand("");
    setAttachments([]);
    setAttachmentSummary("");
    setRetryCommand(null);
    setTranscriptNote(null);
    applyPayload(payload);
    await load(payload.turn?.session.id);
    if (payload.turn) setTurn(payload.turn);
    setSubmitting(false);
    setTurnPhase("idle");
  }

  async function decide(decision: "approve" | "reject" | "cancel") {
    if (!pendingAction || deciding) return;
    setDeciding(decision);
    setError(null);
    const res = await fetch(`${apiBase}/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action_id: pendingAction.id, decision }),
    });
    const payload = (await res.json()) as BootstrapPayload;
    if (!res.ok) {
      setError(payload.error ?? "Could not record the decision.");
      setDeciding(null);
      return;
    }
    applyPayload(payload);
    if (payload.turn) setTurn(payload.turn);
    setDeciding(null);
  }

  async function onFiles(files: FileList | null) {
    if (!files?.length) return;
    const chosen = Array.from(files).slice(0, 3);
    for (const file of chosen) {
      const valid = validateGuruAttachment({ name: file.name, type: file.type, size: file.size });
      if (!valid.ok) {
        setError(valid.error);
        return;
      }
    }
    setUploading(true);
    setError(null);
    const form = new FormData();
    for (const file of chosen) form.append("files", file);
    const res = await fetch(`${apiBase}/attachments`, { method: "POST", body: form });
    const payload = (await res.json()) as {
      error?: string;
      summary?: string;
      attachments?: PendingAttachment[];
    };
    setUploading(false);
    if (!res.ok) {
      setError(payload.error ?? "Could not read the attachment.");
      return;
    }
    setAttachments(payload.attachments ?? chosen.map((file) => ({ name: file.name, size: file.size, preview: file.name })));
    setAttachmentSummary(payload.summary ?? "");
  }

  function startNewConversation() {
    setTurn(null);
    setCommand("");
    setAttachments([]);
    setAttachmentSummary("");
    setError(null);
    setHistoryOpen(false);
  }

  const historyVisibleDesktop = !historyCollapsed;

  return (
    <section className="flex h-[calc(100dvh-7.5rem)] min-h-[32rem] flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#c9a227]">GURU AI</p>
          <h1 className="text-xl font-semibold text-[#3d3428]">AJ assistant</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={providers?.live_calls_enabled ? "default" : "secondary"}>
            {providers?.live_calls_enabled ? "AI reply" : "Mock reply"}
          </Badge>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="hidden lg:inline-flex"
            onClick={() => setHistoryCollapsed((value) => !value)}
          >
            <PanelLeft className="size-4" />
            {historyCollapsed ? "Show history" : "Hide history"}
          </Button>
          <Button type="button" variant="outline" size="sm" className="lg:hidden" onClick={() => setHistoryOpen(true)}>
            <Menu className="size-4" />
            History
          </Button>
          {isAdminSurface ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setDetailsOpen(true)}>
              Details
            </Button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          <p>{error}</p>
          {retryCommand ? (
            <Button type="button" size="sm" variant="outline" onClick={() => void submit(retryCommand)}>
              Retry
            </Button>
          ) : null}
        </div>
      ) : null}

      <div className="relative flex min-h-0 flex-1 overflow-hidden rounded-3xl border border-[#e8dcc8] bg-white">
        <aside
          className={`${
            historyOpen ? "absolute inset-0 z-20 flex" : "hidden"
          } w-full flex-col border-[#e8dcc8] bg-[#fffdf8] ${historyVisibleDesktop ? "lg:static lg:flex lg:w-72 lg:border-r" : "lg:hidden"}`}
        >
          <div className="flex items-center justify-between border-b border-[#e8dcc8] px-3 py-3">
            <p className="text-sm font-medium text-[#3d3428]">Conversations</p>
            <Button type="button" variant="ghost" size="sm" className="lg:hidden" onClick={() => setHistoryOpen(false)}>
              <X className="size-4" />
            </Button>
          </div>
          <div className="space-y-2 p-3">
            <Button variant="outline" className="w-full" onClick={startNewConversation}>
              New conversation
            </Button>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search conversations"
              className="h-10 w-full rounded-xl border border-[#e8dcc8] bg-white px-3 text-sm outline-none focus-visible:border-[#c9a227]"
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-[#6b6256]">Recent</p>
            {loading ? (
              <p className="flex items-center gap-2 text-sm text-[#6b6256]">
                <Loader2 className="size-4 animate-spin" /> Loading
              </p>
            ) : filteredSessions.length ? (
              <ul className="space-y-2">
                {filteredSessions.map((session) => (
                  <li key={session.id}>
                    <button
                      type="button"
                      className={`w-full rounded-xl border px-3 py-2 text-left text-sm ${
                        turn?.session.id === session.id
                          ? "border-[#c9a227] bg-[#faf3e3]"
                          : "border-[#e8dcc8] bg-white hover:bg-[#faf3e3]"
                      }`}
                      onClick={() => {
                        void load(session.id);
                        setHistoryOpen(false);
                      }}
                    >
                      <span className="block font-medium text-[#3d3428]">{session.title}</span>
                      <span className="block text-xs text-[#6b6256]">{formatDateTimeIST(session.updated_at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[#6b6256]">No recent conversations.</p>
            )}
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div ref={listRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[#fffdf8] px-4 py-4">
            {!conversationStarted ? (
              <div className="mx-auto flex max-w-2xl flex-col gap-4 py-10 text-center">
                <h2 className="text-2xl font-semibold text-[#3d3428]">How can GURU help today?</h2>
                <p className="text-sm text-[#6b6256]">
                  Type, speak, or attach a file. Tamil, English, Tanglish, and Hindi are supported. CRM changes still wait for approval.
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {suggested.slice(0, 4).map((item) => (
                    <button
                      key={item.capability}
                      type="button"
                      className="rounded-2xl border border-[#e8dcc8] bg-white px-4 py-3 text-left text-sm text-[#3d3428] hover:bg-[#faf3e3]"
                      onClick={() => {
                        setCommand(item.command);
                        composerRef.current?.focus();
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turn?.messages.map((message) => {
                const related = turn.actions.find((action) => action.message_id === message.id && action.requires_approval);
                return (
                  <div key={message.id} className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div
                      className={`max-w-[min(42rem,92%)] rounded-3xl px-4 py-3 text-sm whitespace-pre-wrap ${
                        message.role === "user" ? "bg-[#c9a227]/20 text-[#3d3428]" : "border border-[#e8dcc8] bg-white text-[#3d3428]"
                      }`}
                    >
                      {message.role === "assistant" ? (
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wide text-[#6b6256]">GURU</span>
                          <Badge variant={message.mocked ? "secondary" : "default"}>{message.mocked ? "Mock reply" : "AI reply"}</Badge>
                        </div>
                      ) : null}
                      {message.content}
                      {message.role === "assistant" ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() => void navigator.clipboard.writeText(message.content)}
                          >
                            <Copy className="size-3.5" />
                            Copy
                          </Button>
                          <Button type="button" size="sm" variant="ghost" onClick={() => void playGuruReply(apiBase, message.content)}>
                            <Volume2 className="size-3.5" />
                            Play
                          </Button>
                        </div>
                      ) : null}
                      {related && related.status === "proposed" ? (
                        <div className="mt-3 space-y-2 rounded-2xl border border-[#e8dcc8] bg-[#faf3e3] p-3">
                          {actionFields(related).map((row) => (
                            <p key={row.label} className="text-sm">
                              <span className="font-medium">{row.label}: </span>
                              {row.value}
                            </p>
                          ))}
                          {isAdminSurface ? (
                            <div className="flex flex-wrap gap-2">
                              <Button size="sm" onClick={() => void decide("approve")} disabled={Boolean(deciding)}>
                                {deciding === "approve" ? <Loader2 className="size-4 animate-spin" /> : null}
                                Confirm
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setCommand(typeof related.preview.command === "string" ? related.preview.command : "");
                                  composerRef.current?.focus();
                                }}
                              >
                                Edit
                              </Button>
                              <Button size="sm" variant="outline" onClick={() => void decide("cancel")} disabled={Boolean(deciding)}>
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <div className="space-y-2">
                              <p className="text-xs text-[#6b6256]">Admin approval is required before this action can continue.</p>
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setCommand(typeof related.preview.command === "string" ? related.preview.command : "");
                                    composerRef.current?.focus();
                                  }}
                                >
                                  Edit
                                </Button>
                                <Button size="sm" variant="outline" onClick={() => void decide("cancel")} disabled={Boolean(deciding)}>
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}
            {submitting ? (
              <p className="flex items-center gap-2 text-sm text-[#6b6256]">
                <Loader2 className="size-4 animate-spin" />
                {turnPhase === "preparing" ? "Preparing response…" : "Understanding…"}
              </p>
            ) : null}
            {pendingAction ? (
              <p className="text-xs text-[#6b6256]">Execution status: waiting for approval. Live CRM writes stay off.</p>
            ) : null}
          </div>

          <div className="sticky bottom-0 min-w-0 overflow-x-hidden border-t border-[#e8dcc8] bg-white p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {attachments.length ? (
              <div className="mb-2 flex flex-wrap gap-2">
                {attachments.map((file) => (
                  <span key={file.name} className="flex max-w-full items-center gap-2 rounded-2xl border border-[#e8dcc8] px-3 py-2 text-xs text-[#3d3428]">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{file.name}</span>
                      <span className="block truncate text-[#6b6256]">{file.preview}</span>
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => {
                        setAttachments((current) => current.filter((item) => item.name !== file.name));
                        setAttachmentSummary((current) =>
                          current
                            .split("\n")
                            .filter((line) => !line.startsWith(`${file.name} (`))
                            .join("\n"),
                        );
                      }}
                    >
                      <X className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
            {uploading ? <p className="mb-2 text-xs text-[#6b6256]">Uploading and reading attachment…</p> : null}
            {transcriptNote ? <p className="mb-2 text-xs text-[#6b6256]">{transcriptNote} You can edit the text before sending.</p> : null}
            <GuruVoiceControls
              apiBase={apiBase}
              disabled={submitting}
              onTranscript={(text, meta) => {
                setCommand(text);
                setTranscriptNote(meta?.sourceLabel ?? (meta?.fallback ? "Browser fallback transcript" : "AI transcription"));
                composerRef.current?.focus();
              }}
            >
              {({ micButton, recordingPanel, status }) => (
                <form
                  className="flex min-w-0 flex-col gap-2"
                  data-guru-composer=""
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                  }}
                >
                  {recordingPanel}
                  <div className="flex min-w-0 flex-wrap items-end gap-2 sm:flex-nowrap" data-guru-composer-row="">
                    <input
                      ref={fileRef}
                      type="file"
                      className="hidden"
                      multiple
                      accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg,.webp"
                      onChange={(event) => {
                        void onFiles(event.target.files);
                        event.target.value = "";
                      }}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 min-w-11 shrink-0"
                      onClick={() => fileRef.current?.click()}
                      aria-label="Attach file"
                    >
                      <Paperclip className="size-4" />
                    </Button>
                    <textarea
                      ref={composerRef}
                      value={command}
                      onChange={(event) => setCommand(event.target.value)}
                      placeholder="Message GURU"
                      maxLength={2000}
                      rows={1}
                      enterKeyHint="send"
                      aria-label="Message input"
                      className="max-h-36 min-h-11 min-w-0 flex-1 resize-none rounded-2xl border border-[#e8dcc8] bg-white px-3 py-2 text-sm text-[#3d3428] outline-none focus-visible:border-[#c9a227]"
                      onInput={(event) => {
                        const target = event.currentTarget;
                        target.style.height = "auto";
                        target.style.height = `${Math.min(target.scrollHeight, 144)}px`;
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.shiftKey) {
                          event.preventDefault();
                          void submit();
                        }
                      }}
                    />
                    {micButton ? <div className="max-sm:order-last max-sm:flex max-sm:w-full sm:contents">{micButton}</div> : null}
                    <Button
                      type="submit"
                      className="min-h-11 min-w-11 shrink-0"
                      disabled={submitting || (!command.trim() && !attachmentSummary)}
                    >
                      {submitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                      <span className="sr-only">Send</span>
                    </Button>
                  </div>
                  {status}
                </form>
              )}
            </GuruVoiceControls>
          </div>
        </div>
      </div>

      {isAdminSurface && detailsOpen ? (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={() => setDetailsOpen(false)}>
          <aside className="h-full w-full max-w-md overflow-y-auto bg-white p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#3d3428]">Administrator details</h2>
              <Button type="button" variant="ghost" size="sm" onClick={() => setDetailsOpen(false)}>
                Close
              </Button>
            </div>
            <div className="space-y-2 text-sm text-[#3d3428]">
              <p>Knowledge source: {knowledgeSource}</p>
              <p>Default provider: {providers?.default_provider ?? "mock"}</p>
              <p>Configured AI providers: {providers?.configured_providers?.join(", ") || "none"}</p>
              <p>Provider calls: {providers?.live_calls_enabled ? "enabled" : "disabled"}</p>
              <p>AI integration enabled: {providers?.ai_activation?.ai_integration_enabled ? "yes" : "no"}</p>
              <p>Gemini connected: {providers?.ai_activation?.gemini_connected ? "yes" : "no"}</p>
              <p>Conversation model ready: {providers?.ai_activation?.conversation_model_ready ? "yes" : "no"}</p>
              <p>Transcription model ready: {providers?.ai_activation?.transcription_model_ready ? "yes" : "no"}</p>
              <p>Live AI pilot: {providers?.live_ai_pilot_enabled ? "on" : "off"}</p>
              {providers?.live_block_reason ? <p>Live AI blocked: {providers.live_block_reason}</p> : null}
              <p>Gateway: {gateway ? `${gateway.enabled ? "enabled" : "disabled"} · ${gateway.mode}` : "unavailable"}</p>
              <p>Live CRM writes: {gateway?.live_writes ? "on" : "off"}</p>
              <p>Outbound automation: {gateway?.outbound_automation ? "on" : "off"}</p>
              <p>Pending actions: {(turn?.actions ?? []).filter((action) => action.status === "proposed").length}</p>
              <p>Recorded executions: {(turn?.executions ?? []).length}</p>
              {(turn?.actions ?? []).slice(0, 5).map((action) => (
                <p key={action.id}>
                  {action.title}: {action.status}
                </p>
              ))}
            </div>
          </aside>
        </div>
      ) : null}
    </section>
  );
}
