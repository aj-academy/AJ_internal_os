"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDateTimeIST } from "@/lib/datetime";
import { GuruVoiceControls } from "@/components/guru/GuruVoiceControls";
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

function previewText(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function GuruCommandCentreWorkbench({
  apiBase = "/api/admin/guru/command-center",
  showGateway = true,
}: {
  apiBase?: string;
  showGateway?: boolean;
}) {
  const [command, setCommand] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deciding, setDeciding] = useState<"approve" | "reject" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<GuruCommandSession[]>([]);
  const [suggested, setSuggested] = useState<SuggestedCommand[]>([]);
  const [providers, setProviders] = useState<GuruProviderStatus | null>(null);
  const [knowledgeSource, setKnowledgeSource] = useState("aj_guru_knowledge_published");
  const [turn, setTurn] = useState<CommandTurn | null>(null);
  const [gateway, setGateway] = useState<GatewayStatus | null>(null);

  const pendingAction = useMemo(
    () => turn?.actions.find((action) => action.status === "proposed") ?? null,
    [turn],
  );
  const latestAction = pendingAction ?? turn?.actions[0] ?? null;
  const latestExecution = turn?.executions[0] ?? null;

  const applyPayload = useCallback((payload: BootstrapPayload) => {
    if (payload.sessions) setSessions(payload.sessions);
    if (payload.suggested_commands) setSuggested(payload.suggested_commands);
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
        setError(payload.error ?? "Could not load the Command Centre.");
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

  async function submit(nextCommand = command) {
    const text = nextCommand.trim();
    if (!text || submitting) return;
    setSubmitting(true);
    setError(null);
    const res = await fetch(apiBase, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ command: text, session_id: turn?.session.id }),
    });
    const payload = (await res.json()) as BootstrapPayload;
    if (!res.ok) {
      setError(payload.error ?? "Could not process the command.");
      setSubmitting(false);
      return;
    }
    setCommand("");
    applyPayload(payload);
    await load(payload.turn?.session.id);
    if (payload.turn) setTurn(payload.turn);
    setSubmitting(false);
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
    setDeciding(null);
  }

  return (
    <section className="space-y-4">
      <PageHeader
        kicker="GURU AI"
        title="Command Centre"
        description="Speak or type in Tamil, English, Tanglish, or Hindi. GURU asks for missing details, then waits for approval before CRM writes, messages, or n8n workflows."
        actions={
          <div className="flex flex-wrap gap-2">
            <Badge variant={providers?.live_calls_enabled ? "default" : "secondary"}>
              {providers?.live_calls_enabled ? `Live ${providers.active_provider}` : "Mock results"}
            </Badge>
            <Badge variant="outline">BB execution unavailable</Badge>
          </div>
        }
      />

      {error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,16rem)_minmax(0,1fr)_minmax(0,22rem)]">
        <Card className="border-[#e8dcc8] bg-white">
          <CardHeader>
            <CardTitle className="text-base">Conversations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              variant="outline"
              className="w-full"
              onClick={() => {
                setTurn(null);
                setCommand("");
              }}
            >
              New conversation
            </Button>
            {loading ? (
              <p className="flex items-center gap-2 text-sm text-[#6b6256]">
                <Loader2 className="size-4 animate-spin" /> Loading
              </p>
            ) : sessions.length ? (
              <ul className="space-y-2">
                {sessions.map((session) => (
                  <li key={session.id}>
                    <button
                      type="button"
                      className={`w-full rounded-xl border px-3 py-2 text-left text-sm ${
                        turn?.session.id === session.id
                          ? "border-[#c9a227] bg-[#faf3e3]"
                          : "border-[#e8dcc8] bg-white hover:bg-[#faf3e3]"
                      }`}
                      onClick={() => void load(session.id)}
                    >
                      <span className="block font-medium text-[#3d3428]">{session.title}</span>
                      <span className="block text-xs text-[#6b6256]">{formatDateTimeIST(session.updated_at)}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[#6b6256]">No command history yet.</p>
            )}
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#6b6256]">Suggested commands</p>
              {suggested.map((item) => (
                <button
                  key={item.capability}
                  type="button"
                  className="w-full rounded-xl border border-[#e8dcc8] px-3 py-2 text-left text-sm text-[#3d3428] hover:bg-[#faf3e3]"
                  onClick={() => {
                    setCommand(item.command);
                    void submit(item.command);
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="border-[#e8dcc8] bg-white">
          <CardHeader>
            <CardTitle className="text-base">Conversation</CardTitle>
          </CardHeader>
          <CardContent className="flex min-h-[28rem] flex-col gap-4">
            <div className="flex-1 space-y-3 overflow-y-auto rounded-2xl border border-[#e8dcc8] bg-[#fffdf8] p-3">
              {turn?.messages.length ? (
                turn.messages.map((message) => (
                  <div
                    key={message.id}
                    className={`rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${
                      message.role === "user"
                        ? "ml-8 bg-[#c9a227]/15 text-[#3d3428]"
                        : "mr-8 border border-[#e8dcc8] bg-white text-[#3d3428]"
                    }`}
                  >
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold uppercase tracking-wide text-[#6b6256]">
                        {message.role}
                      </span>
                      {message.mocked ? <Badge variant="secondary">Mock result</Badge> : null}
                      {message.capability ? <Badge variant="outline">{message.capability.replaceAll("_", " ")}</Badge> : null}
                    </div>
                    {message.content}
                  </div>
                ))
              ) : (
                <p className="text-sm text-[#6b6256]">
                  Type a command or choose a suggestion. GURU reads published AJ knowledge only.
                </p>
              )}
            </div>
            <GuruVoiceControls
              apiBase={apiBase}
              disabled={submitting}
              speakText={turn?.messages.filter((message) => message.role === "assistant").at(-1)?.content}
              onTranscript={(text) => setCommand(text)}
            />
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <Input
                value={command}
                onChange={(event) => setCommand(event.target.value)}
                placeholder="Edit the transcription or type a command"
                maxLength={2000}
                aria-label="Command input"
              />
              <Button type="submit" disabled={submitting || !command.trim()}>
                {submitting ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                Send
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card className="border-[#e8dcc8] bg-white">
            <CardHeader>
              <CardTitle className="text-base">Proposed action</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {latestAction ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Badge>{latestAction.title}</Badge>
                    <Badge variant="outline">{latestAction.status}</Badge>
                    <Badge variant="secondary">{latestAction.risk.replaceAll("_", " ")}</Badge>
                  </div>
                  <pre className="max-h-56 overflow-auto rounded-xl bg-[#faf3e3] p-3 text-xs text-[#3d3428]">
                    {previewText(latestAction.preview)}
                  </pre>
                  {pendingAction ? (
                    <div className="flex flex-wrap gap-2">
                      <Button onClick={() => void decide("approve")} disabled={Boolean(deciding)}>
                        {deciding === "approve" ? <Loader2 className="size-4 animate-spin" /> : null}
                        Approve
                      </Button>
                      <Button variant="destructive" onClick={() => void decide("reject")} disabled={Boolean(deciding)}>
                        Reject
                      </Button>
                      <Button variant="outline" onClick={() => void decide("cancel")} disabled={Boolean(deciding)}>
                        Cancel
                      </Button>
                    </div>
                  ) : (
                    <p className="text-sm text-[#6b6256]">No action is waiting for approval.</p>
                  )}
                </>
              ) : (
                <p className="text-sm text-[#6b6256]">Proposed actions appear here after a command.</p>
              )}
            </CardContent>
          </Card>

          <Card className="border-[#e8dcc8] bg-white">
            <CardHeader>
              <CardTitle className="text-base">Execution status</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm text-[#3d3428]">
              {latestExecution ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Badge variant="outline">{latestExecution.status}</Badge>
                    {latestExecution.mocked ? <Badge variant="secondary">Mock result</Badge> : null}
                  </div>
                  <p>Live CRM writes: {latestExecution.live_writes ? "on" : "off"}</p>
                  <p>Outbound communication: {latestExecution.outbound_communication ? "on" : "off"}</p>
                  <p>n8n workflow triggered: {latestExecution.workflow_triggered ? "yes" : "no"}</p>
                  <pre className="max-h-40 overflow-auto rounded-xl bg-[#faf3e3] p-3 text-xs">
                    {previewText(latestExecution.result)}
                  </pre>
                </>
              ) : (
                <p className="text-[#6b6256]">No execution has been recorded for this conversation.</p>
              )}
            </CardContent>
          </Card>

          <Card className="border-[#e8dcc8] bg-white">
            <CardHeader>
              <CardTitle className="text-base">Safeguards</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm text-[#3d3428]">
              <p>Knowledge source: {knowledgeSource}</p>
              <p>OpenAI configured: {providers?.openai_configured ? "yes" : "no"}</p>
              <p>Grok configured: {providers?.grok_configured ? "yes" : "no"}</p>
              <p>Gemini configured: {providers?.gemini_configured ? "yes" : "no"}</p>
              <p>Configured AI providers: {providers?.configured_providers?.length ? providers.configured_providers.join(", ") : "none"}</p>
              <p>Default provider: {providers?.default_provider ?? "mock"}</p>
              <p>Provider calls: {providers?.live_calls_enabled ? "enabled" : "disabled"}</p>
              <p>Gateway: {gateway ? `${gateway.enabled ? "enabled" : "disabled"} · ${gateway.mode}` : "loading"}</p>
              <p>Gateway live writes: {gateway?.live_writes ? "on" : "off"}</p>
              <p>Gateway outbound automation: {gateway?.outbound_automation ? "on" : "off"}</p>
            </CardContent>
          </Card>
        </div>
      </div>
    </section>
  );
}
