"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AI_PROVIDER_DROPDOWN_ORDER,
  asString,
  displayStatusLabel,
  selectClass,
  type GatewayStatus,
  type ProviderConfig,
} from "@/components/integrations/integrationUi";
import { AI_PROVIDER_LABELS } from "@/lib/integrations/ai/catalog";
import type { AiProviderId } from "@/lib/integrations/ai/types";
import { INTEGRATION_PROVIDERS, INTEGRATION_PROVIDER_LABELS, type IntegrationRecord } from "@/types/integrations";

function assignmentValue(publicConfig: Record<string, unknown>, field: string, fallbackProvider: string) {
  const raw = publicConfig[field];
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const row = raw as { provider?: unknown; model?: unknown };
    return {
      provider: asString(row.provider) || fallbackProvider,
      model: asString(row.model),
    };
  }
  return { provider: fallbackProvider, model: "" };
}

function Section({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details className="rounded-2xl border border-[#e8dcc8] bg-white" open={defaultOpen}>
      <summary className="cursor-pointer list-none px-4 py-3 text-sm font-medium text-[#3d3428] marker:content-none [&::-webkit-details-marker]:hidden">
        {title}
      </summary>
      <div className="space-y-3 border-t border-[#e8dcc8] px-4 py-3">{children}</div>
    </details>
  );
}

export function AdvancedSettingsPanel(props: {
  configs: ProviderConfig[];
  integrations: IntegrationRecord[];
  gateway: GatewayStatus | null;
  gatewayLoading: boolean;
  canConfigure: boolean;
  onReload: () => Promise<void>;
  onMessage: (kind: "error" | "success", text: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const configMap = useMemo(() => new Map(props.configs.map((row) => [row.config_key, row])), [props.configs]);
  const ai = configMap.get("ai");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [verifyProvider, setVerifyProvider] = useState<AiProviderId>("gemini");
  const [manualModel, setManualModel] = useState("");
  const [stages, setStages] = useState<Array<{ stage: string; ok: boolean; skipped: boolean; message: string }>>([]);

  const draftValue = (field: string, fallback = "") => drafts[field] ?? fallback;
  const setDraft = (field: string, value: string) => {
    setDrafts((prev) => {
      const next = { ...prev, [field]: value };
      props.onDirtyChange(Object.values(next).some((item) => item.trim() !== "") || manualModel.trim() !== "");
      return next;
    });
  };

  const saveAi = async (extra: Record<string, unknown> = {}) => {
    setBusy("save");
    const body: Record<string, unknown> = {
      config_key: "ai",
      default_provider: draftValue("default_provider", asString(ai?.public_config.default_provider) || "mock"),
      max_output_tokens: draftValue("max_output_tokens", String(ai?.public_config.max_output_tokens ?? 800)),
      request_timeout_ms: draftValue("request_timeout_ms", String(ai?.public_config.request_timeout_ms ?? 20000)),
      per_user_rate_limit: draftValue("per_user_rate_limit", String(ai?.public_config.per_user_rate_limit ?? 20)),
      daily_usage_limit: draftValue("daily_usage_limit", String(ai?.public_config.daily_usage_limit ?? 200)),
      monthly_usage_limit: draftValue("monthly_usage_limit", String(ai?.public_config.monthly_usage_limit ?? 2000)),
      ...extra,
    };
    const res = await fetch("/api/admin/integrations/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await res.json()) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      props.onMessage("error", payload.error ?? "Could not save advanced settings.");
      return;
    }
    props.onMessage("success", "Advanced settings saved.");
    setDrafts({});
    props.onDirtyChange(false);
    await props.onReload();
  };

  const saveAssignments = async () => {
    const extra: Record<string, unknown> = {};
    for (const field of ["conversation", "intent", "transcription", "speech", "fallback"] as const) {
      extra[field] = {
        provider: draftValue(
          `${field}_provider`,
          assignmentValue(
            ai?.public_config ?? {},
            field,
            field === "speech" ? "browser" : asString(ai?.public_config.default_provider) || "mock",
          ).provider,
        ),
        model: draftValue(`${field}_model`, assignmentValue(ai?.public_config ?? {}, field, "mock").model),
      };
    }
    await saveAi(extra);
  };

  const saveCustomEndpoint = async () => {
    setBusy("custom");
    const current = configMap.get("custom");
    const res = await fetch("/api/admin/integrations/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        config_key: "custom",
        model: asString(current?.public_config.model),
        enabled: current?.public_config.enabled === false ? "false" : "true",
        base_url: draftValue("custom_base_url", asString(current?.public_config.base_url)),
      }),
    });
    const payload = (await res.json()) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      props.onMessage("error", payload.error ?? "Could not save the custom API endpoint.");
      return;
    }
    props.onMessage("success", "Custom API endpoint saved. Stored secrets were left unchanged.");
    setDrafts((prev) => {
      const next = { ...prev };
      delete next.custom_base_url;
      return next;
    });
    await props.onReload();
  };

  const postModels = async (body: Record<string, unknown>) => {
    setBusy(String(body.action ?? "verify"));
    const res = await fetch("/api/admin/integrations/config/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config_key: verifyProvider, ...body }),
    });
    const payload = (await res.json()) as {
      ok?: boolean;
      message?: string;
      error?: string;
      stages?: Array<{ stage: string; ok: boolean; skipped: boolean; message: string }>;
    };
    setBusy(null);
    if (payload.stages) setStages(payload.stages);
    if (!res.ok || payload.ok === false) {
      props.onMessage("error", payload.message ?? payload.error ?? "Verification failed.");
      await props.onReload();
      return;
    }
    props.onMessage("success", payload.message ?? "Verification completed.");
    await props.onReload();
  };

  const custom = configMap.get("custom");
  const verifyConfig = configMap.get(verifyProvider);
  const defaultProvider = asString(ai?.public_config.default_provider) || "mock";

  return (
    <div className="space-y-3">
      <p className="text-sm text-[#6b5d4d]">
        Technical controls stay here so the dashboard remains simple. Connection status, model verification, and live
        execution are shown separately.
      </p>

      <Section title="Connection, verification, and execution" defaultOpen>
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-xl border border-[#e8dcc8] bg-[#fffdf8] p-3">
            <p className="text-xs text-[#8a7a65]">Connection status</p>
            <p className="mt-1 text-sm font-medium text-[#3d3428]">
              {props.integrations.filter((row) => row.display_status === "connected").length} connected
            </p>
          </div>
          <div className="rounded-xl border border-[#e8dcc8] bg-[#fffdf8] p-3">
            <p className="text-xs text-[#8a7a65]">Model verification</p>
            <p className="mt-1 text-sm font-medium text-[#3d3428]">
              {displayStatusLabel(verifyConfig?.connection_status)} · {AI_PROVIDER_LABELS[verifyProvider]}
            </p>
          </div>
          <div className="rounded-xl border border-[#e8dcc8] bg-[#fffdf8] p-3">
            <p className="text-xs text-[#8a7a65]">Live execution</p>
            <p className="mt-1 text-sm font-medium text-[#3d3428]">Off until later approval</p>
          </div>
        </div>
      </Section>

      <Section title="Model assignments" defaultOpen>
        <label className="block space-y-1 text-xs text-[#6b5d4d]">
          <span>Default conversational provider</span>
          <select
            className={selectClass}
            value={draftValue("default_provider", defaultProvider)}
            onChange={(event) => setDraft("default_provider", event.target.value)}
            disabled={!props.canConfigure}
          >
            <option value="mock">Mock</option>
            {AI_PROVIDER_DROPDOWN_ORDER.map((provider) => (
              <option key={provider} value={provider}>
                {AI_PROVIDER_LABELS[provider]}
              </option>
            ))}
          </select>
        </label>
        {(["conversation", "intent", "transcription", "speech", "fallback"] as const).map((field) => {
          const current = assignmentValue(
            ai?.public_config ?? {},
            field,
            field === "speech" ? "browser" : defaultProvider,
          );
          return (
            <div key={field} className="grid gap-2 sm:grid-cols-2">
              <select
                className={selectClass}
                aria-label={`${field} provider`}
                value={draftValue(`${field}_provider`, current.provider)}
                onChange={(event) => setDraft(`${field}_provider`, event.target.value)}
                disabled={!props.canConfigure}
              >
                <option value="mock">Mock</option>
                {field === "transcription" || field === "speech" ? <option value="browser">Browser</option> : null}
                {AI_PROVIDER_DROPDOWN_ORDER.map((provider) => (
                  <option key={provider} value={provider}>
                    {AI_PROVIDER_LABELS[provider]}
                  </option>
                ))}
              </select>
              <Input
                placeholder={`${field} model ID`}
                value={draftValue(`${field}_model`, current.model)}
                onChange={(event) => setDraft(`${field}_model`, event.target.value)}
                disabled={!props.canConfigure}
              />
            </div>
          );
        })}
        {props.canConfigure ? (
          <Button size="sm" onClick={() => void saveAssignments()} disabled={busy !== null}>
            Save assignments
          </Button>
        ) : null}
      </Section>

      <Section title="Model verification">
        <label className="block space-y-1 text-xs text-[#6b5d4d]">
          <span>Provider</span>
          <select
            className={selectClass}
            value={verifyProvider}
            onChange={(event) => setVerifyProvider(event.target.value as AiProviderId)}
          >
            {AI_PROVIDER_DROPDOWN_ORDER.map((provider) => (
              <option key={provider} value={provider}>
                {AI_PROVIDER_LABELS[provider]}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 text-xs text-[#6b5d4d]">
          <span>Manual model ID</span>
          <Input
            value={manualModel}
            onChange={(event) => {
              setManualModel(event.target.value);
              props.onDirtyChange(event.target.value.trim() !== "" || Object.values(drafts).some((item) => item.trim() !== ""));
            }}
            disabled={!props.canConfigure}
          />
        </label>
        {props.canConfigure ? (
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null || !manualModel.trim()}
              onClick={() => void postModels({ action: "verify_model", model: manualModel })}
            >
              Verify model ID
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => {
                if (!window.confirm("This text generation test may be billed by the provider. Continue?")) return;
                void postModels({ action: "text_generation", confirm_billable: true });
              }}
            >
              Verify text generation
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => {
                if (!window.confirm("This audio transcription test may be billed by the provider. Continue?")) return;
                void postModels({ action: "audio_transcription", confirm_billable: true });
              }}
            >
              Verify audio transcription
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy !== null}
              onClick={() => {
                if (!window.confirm("This voice output test may be billed by the provider. Continue?")) return;
                void postModels({ action: "voice_output", confirm_billable: true });
              }}
            >
              Verify voice output
            </Button>
          </div>
        ) : (
          <p className="text-xs text-[#8a7a65]">Verification actions are limited to Super Admin.</p>
        )}
        {stages.map((item) => (
          <p key={item.stage} className="text-xs text-[#8a7a65]">
            {item.stage}: {item.skipped ? "not run" : item.ok ? "passed" : "failed"} — {item.message}
          </p>
        ))}
      </Section>

      <Section title="Custom API endpoints">
        <label className="block space-y-1 text-xs text-[#6b5d4d]">
          <span>Custom OpenAI-compatible base URL</span>
          <Input
            value={draftValue("custom_base_url", asString(custom?.public_config.base_url))}
            onChange={(event) => setDraft("custom_base_url", event.target.value)}
            disabled={!props.canConfigure}
          />
        </label>
        <p className="text-xs text-[#8a7a65]">Pinned provider hosts stay fixed. Only the custom provider accepts a base URL.</p>
        {props.canConfigure ? (
          <Button size="sm" onClick={() => void saveCustomEndpoint()} disabled={busy !== null}>
            Save custom endpoint
          </Button>
        ) : null}
      </Section>

      <Section title="Live AI pilot" defaultOpen>
        <p className="text-xs text-[#6b5d4d]">
          Super Admin can enable live Gemini conversation and transcription after review. During this pilot, only Super
          Admin sessions use live AI. This does not enable CRM writes, WhatsApp sending, email sending, or n8n execution.
          The selected provider is never changed silently.
        </p>
        <label className="flex items-center gap-2 text-sm text-[#3d3428]">
          <input
            type="checkbox"
            checked={draftValue("live_ai_pilot_enabled", ai?.public_config.live_ai_pilot_enabled === true ? "true" : "false") === "true"}
            onChange={(event) => setDraft("live_ai_pilot_enabled", event.target.checked ? "true" : "false")}
            disabled={!props.canConfigure}
          />
          Enable live AI conversation and transcription pilot
        </label>
        <label className="block space-y-1 text-xs text-[#6b5d4d]">
          <span>Editable GURU vocabulary JSON</span>
          <textarea
            className="min-h-28 w-full rounded-xl border border-[#e8dcc8] bg-white px-3 py-2 text-xs text-[#3d3428]"
            value={draftValue(
              "guru_vocabulary",
              Array.isArray(ai?.public_config.guru_vocabulary) ? JSON.stringify(ai?.public_config.guru_vocabulary, null, 2) : "",
            )}
            onChange={(event) => setDraft("guru_vocabulary", event.target.value)}
            disabled={!props.canConfigure}
            placeholder="Leave blank to use the built-in vocabulary library."
          />
        </label>
        {props.canConfigure ? (
          <Button
            size="sm"
            onClick={() =>
              void saveAi({
                live_ai_pilot_enabled: draftValue("live_ai_pilot_enabled", ai?.public_config.live_ai_pilot_enabled === true ? "true" : "false"),
                guru_vocabulary: draftValue("guru_vocabulary"),
              })
            }
            disabled={busy !== null}
          >
            Save pilot settings
          </Button>
        ) : (
          <p className="text-xs text-[#8a7a65]">Pilot settings are limited to Super Admin.</p>
        )}
      </Section>

      <Section title="Limits, usage, and estimated costs">
        <div className="grid gap-2 sm:grid-cols-2">
          {(
            [
              ["max_output_tokens", "Maximum output tokens", "800"],
              ["request_timeout_ms", "Request timeout (ms)", "20000"],
              ["per_user_rate_limit", "Per-user requests per minute", "20"],
              ["daily_usage_limit", "Daily usage limit", "200"],
              ["monthly_usage_limit", "Monthly usage limit", "2000"],
            ] as const
          ).map(([field, label, fallback]) => (
            <label key={field} className="block space-y-1 text-xs text-[#6b5d4d]">
              <span>{label}</span>
              <Input
                value={draftValue(field, String(ai?.public_config[field] ?? fallback))}
                onChange={(event) => setDraft(field, event.target.value)}
                disabled={!props.canConfigure}
              />
            </label>
          ))}
        </div>
        <p className="text-xs text-[#8a7a65]">
          Estimated API cost is shown only when the provider returns token usage and Super Admin has stored verified unit
          prices. Unverified pricing is not invented.
        </p>
        {props.canConfigure ? (
          <Button size="sm" onClick={() => void saveAi()} disabled={busy !== null}>
            Save limits
          </Button>
        ) : null}
      </Section>

      <Section title="CRM integration gateway">
        {props.gatewayLoading ? (
          <p className="text-sm text-[#6b5d4d]">Loading gateway status…</p>
        ) : props.gateway ? (
          <dl className="grid gap-1 text-sm text-[#6b5d4d] sm:grid-cols-2">
            <div className="flex justify-between gap-2">
              <dt>Access</dt>
              <dd className="font-medium text-[#3d3428]">{props.gateway.enabled ? "Enabled" : "Disabled"}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Data mode</dt>
              <dd className="font-medium text-[#3d3428]">{props.gateway.mode}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Live CRM writes</dt>
              <dd className="font-medium text-[#3d3428]">{props.gateway.live_writes ? "On" : "Off"}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Auth configured</dt>
              <dd className="font-medium text-[#3d3428]">{props.gateway.auth_configured ? "Yes" : "No"}</dd>
            </div>
          </dl>
        ) : (
          <p className="text-sm text-[#6b5d4d]">Gateway status is unavailable.</p>
        )}
        <p className="text-xs text-[#8a7a65]">Gateway access and live writes stay disabled unless the server flags are turned on.</p>
      </Section>

      <Section title="Execution permissions and test mode">
        <dl className="grid gap-2 text-sm text-[#6b5d4d]">
          <div className="flex justify-between gap-2">
            <dt>Credential management</dt>
            <dd className="font-medium text-[#3d3428]">{props.canConfigure ? "Super Admin" : "View only"}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Test / live mode</dt>
            <dd className="font-medium text-[#3d3428]">Test mode on</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Outbound automation</dt>
            <dd className="font-medium text-[#3d3428]">{props.gateway?.outbound_automation ? "On" : "Off"}</dd>
          </div>
        </dl>
        <ul className="space-y-1 text-xs text-[#6b5d4d]">
          {INTEGRATION_PROVIDERS.map((provider) => {
            const row = props.integrations.find((item) => item.provider === provider);
            return (
              <li key={provider} className="flex justify-between gap-2">
                <span>{INTEGRATION_PROVIDER_LABELS[provider]}</span>
                <span className="font-medium text-[#3d3428]">{row?.enabled ? "Enabled" : "Disabled"}</span>
              </li>
            );
          })}
        </ul>
        {!props.canConfigure ? <p className="text-xs text-[#8a7a65]">Credential configuration is limited to Super Admin.</p> : null}
      </Section>
    </div>
  );
}
