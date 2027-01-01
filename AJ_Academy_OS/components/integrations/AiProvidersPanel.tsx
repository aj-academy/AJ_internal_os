"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AI_PROVIDER_DEFINITIONS, AI_PROVIDER_LABELS } from "@/lib/integrations/ai/catalog";
import { AI_PROVIDER_IDS, type AiProviderId, type DiscoveredModel } from "@/lib/integrations/ai/types";
import { INTEGRATION_DISPLAY_STATUS_LABELS, type IntegrationConfigKey, type IntegrationDisplayStatus } from "@/lib/integrations/configCatalog";

type ProviderConfig = {
  config_key: IntegrationConfigKey;
  public_config: Record<string, unknown>;
  connection_status: string;
  last_test_error: string | null;
  masks: Record<string, string>;
  has_secrets: boolean;
};

const selectClass =
  "h-10 w-full rounded-xl border border-[#e8dcc8] bg-white px-3 text-sm text-[#3d3428] outline-none focus-visible:border-[#c9a227]";

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asModels(value: unknown): DiscoveredModel[] {
  return Array.isArray(value) ? (value as DiscoveredModel[]) : [];
}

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

export function AiProvidersPanel(props: {
  configs: ProviderConfig[];
  canConfigure: boolean;
  onReload: () => Promise<void>;
  onMessage: (kind: "error" | "success", text: string) => void;
}) {
  const configMap = useMemo(() => new Map(props.configs.map((row) => [row.config_key, row])), [props.configs]);
  const ai = configMap.get("ai");
  const [busy, setBusy] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [search, setSearch] = useState<Record<string, string>>({});
  const [manual, setManual] = useState<Record<string, string>>({});
  const [stages, setStages] = useState<Record<string, Array<{ stage: string; ok: boolean; skipped: boolean; message: string }>>>({});

  const draftValue = (key: string, field: string, fallback = "") => drafts[key]?.[field] ?? fallback;
  const setDraft = (key: string, field: string, value: string) => {
    setDrafts((prev) => ({ ...prev, [key]: { ...(prev[key] ?? {}), [field]: value } }));
  };

  const saveProvider = async (configKey: AiProviderId | "ai", extra: Record<string, unknown> = {}) => {
    setBusy(`save:${configKey}`);
    const current = configMap.get(configKey);
    const body: Record<string, unknown> = {
      config_key: configKey,
      model: draftValue(configKey, "model", asString(current?.public_config.model)),
      enabled: draftValue(configKey, "enabled", current?.public_config.enabled === false ? "false" : "true"),
      api_key: draftValue(configKey, "api_key"),
      base_url: draftValue(configKey, "base_url", asString(current?.public_config.base_url)),
      default_provider: draftValue("ai", "default_provider", asString(ai?.public_config.default_provider) || "mock"),
      max_output_tokens: draftValue("ai", "max_output_tokens", String(ai?.public_config.max_output_tokens ?? 800)),
      request_timeout_ms: draftValue("ai", "request_timeout_ms", String(ai?.public_config.request_timeout_ms ?? 20000)),
      per_user_rate_limit: draftValue("ai", "per_user_rate_limit", String(ai?.public_config.per_user_rate_limit ?? 20)),
      daily_usage_limit: draftValue("ai", "daily_usage_limit", String(ai?.public_config.daily_usage_limit ?? 200)),
      monthly_usage_limit: draftValue("ai", "monthly_usage_limit", String(ai?.public_config.monthly_usage_limit ?? 2000)),
      ...extra,
    };
    if (!body.api_key) delete body.api_key;
    const res = await fetch("/api/admin/integrations/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await res.json()) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      props.onMessage("error", payload.error ?? "Could not save configuration.");
      return false;
    }
    props.onMessage("success", "Configuration saved. Stored secrets are masked and are not returned to the browser.");
    setDrafts((prev) => ({ ...prev, [configKey]: {} }));
    await props.onReload();
    return true;
  };

  const postModels = async (configKey: AiProviderId, body: Record<string, unknown>) => {
    setBusy(`${String(body.action ?? "refresh")}:${configKey}`);
    const res = await fetch("/api/admin/integrations/config/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config_key: configKey, ...body }),
    });
    const payload = (await res.json()) as {
      ok?: boolean;
      message?: string;
      error?: string;
      stages?: Array<{ stage: string; ok: boolean; skipped: boolean; message: string }>;
    };
    setBusy(null);
    if (payload.stages) setStages((prev) => ({ ...prev, [configKey]: payload.stages ?? [] }));
    if (!res.ok || payload.ok === false) {
      props.onMessage("error", payload.message ?? payload.error ?? "Model request failed.");
      await props.onReload();
      return;
    }
    props.onMessage("success", payload.message ?? "Models updated.");
    await props.onReload();
  };

  const testProvider = async (configKey: AiProviderId) => {
    setBusy(`test:${configKey}`);
    const res = await fetch("/api/admin/integrations/config/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config_key: configKey }),
    });
    const payload = (await res.json()) as { ok?: boolean; message?: string; error?: string };
    setBusy(null);
    if (!res.ok || !payload.ok) {
      props.onMessage("error", payload.message ?? payload.error ?? "Connection test failed.");
      await props.onReload();
      return;
    }
    props.onMessage("success", payload.message ?? "Connection succeeded.");
    await props.onReload();
  };

  const disconnectProvider = async (configKey: AiProviderId) => {
    setBusy(`disconnect:${configKey}`);
    const res = await fetch(`/api/admin/integrations/config?config_key=${encodeURIComponent(configKey)}`, { method: "DELETE" });
    const payload = (await res.json()) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      props.onMessage("error", payload.error ?? "Could not disconnect.");
      return;
    }
    props.onMessage("success", "Configuration disconnected. Stored secrets were removed.");
    await props.onReload();
  };

  const saveAssignments = async () => {
    const extra: Record<string, unknown> = {};
    for (const field of ["conversation", "intent", "transcription", "speech", "fallback"] as const) {
      extra[field] = {
        provider: draftValue("ai", `${field}_provider`, assignmentValue(ai?.public_config ?? {}, field, field === "speech" ? "browser" : asString(ai?.public_config.default_provider) || "mock").provider),
        model: draftValue("ai", `${field}_model`, assignmentValue(ai?.public_config ?? {}, field, "mock").model),
      };
    }
    await saveProvider("ai", extra);
  };

  return (
    <div className="space-y-4">
      {AI_PROVIDER_IDS.map((provider) => {
        const current = configMap.get(provider);
        const definition = AI_PROVIDER_DEFINITIONS[provider];
        const models = asModels(current?.public_config.models_cache).filter((model) => {
          const query = (search[provider] ?? "").trim().toLowerCase();
          if (!query) return true;
          return model.id.toLowerCase().includes(query) || model.name.toLowerCase().includes(query);
        });
        const selected = draftValue(provider, "model", asString(current?.public_config.model));
        const mask = current?.masks.api_key;
        return (
          <div key={provider} className="space-y-2 rounded-xl border border-[#e8dcc8] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-medium text-[#3d3428]">{definition.label}</p>
              <label className="flex items-center gap-2 text-xs text-[#6b5d4d]">
                <input
                  type="checkbox"
                  checked={draftValue(provider, "enabled", current?.public_config.enabled === false ? "false" : "true") !== "false"}
                  onChange={(event) => setDraft(provider, "enabled", event.target.checked ? "true" : "false")}
                  disabled={!props.canConfigure}
                />
                Enabled
              </label>
            </div>
            <label className="block space-y-1 text-xs text-[#6b5d4d]">
              <span>API key</span>
              <Input
                type="password"
                autoComplete="new-password"
                placeholder={mask ? `Saved ${mask}` : "Enter API key"}
                value={draftValue(provider, "api_key")}
                onChange={(event) => setDraft(provider, "api_key", event.target.value)}
                disabled={!props.canConfigure}
              />
            </label>
            <label className="block space-y-1 text-xs text-[#6b5d4d]">
              <span>API base URL</span>
              <Input
                value={
                  definition.allowCustomBaseUrl
                    ? draftValue(provider, "base_url", asString(current?.public_config.base_url))
                    : definition.defaultBaseUrl
                }
                onChange={(event) => setDraft(provider, "base_url", event.target.value)}
                disabled={!props.canConfigure || !definition.allowCustomBaseUrl}
              />
            </label>
            <Input
              placeholder="Search discovered models"
              value={search[provider] ?? ""}
              onChange={(event) => setSearch((prev) => ({ ...prev, [provider]: event.target.value }))}
            />
            <label className="block space-y-1 text-xs text-[#6b5d4d]">
              <span>Selected model</span>
              <select
                className={selectClass}
                value={selected}
                onChange={(event) => setDraft(provider, "model", event.target.value)}
                disabled={!props.canConfigure}
              >
                <option value="">Select a discovered or verified model</option>
                {selected && !models.some((model) => model.id === selected) ? <option value={selected}>{selected}</option> : null}
                {models.map((model) => (
                  <option key={model.id} value={model.id} disabled={model.deprecated && !model.tested}>
                    {model.name} ({model.id}){model.listed ? " · listed" : " · manual"}
                    {model.tested ? " · tested" : ""}
                    {model.deprecated ? " · deprecated" : ""}
                  </option>
                ))}
              </select>
            </label>
            {selected ? (
              <p className="text-xs text-[#8a7a65]">
                Capabilities:{" "}
                {(() => {
                  const model = asModels(current?.public_config.models_cache).find((item) => item.id === selected);
                  if (!model) return "unverified until discovery or a successful model test";
                  return [
                    `text ${model.capabilities.text_generation}`,
                    `audio in ${model.capabilities.audio_input}`,
                    `speech ${model.capabilities.text_to_speech}`,
                    `JSON ${model.capabilities.structured_json}`,
                    `tools ${model.capabilities.tool_calling}`,
                    model.capabilities.context_window ? `context ${model.capabilities.context_window}` : "context unverified",
                  ].join(" · ");
                })()}
              </p>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <Input
                placeholder="Enter a model ID manually"
                value={manual[provider] ?? ""}
                onChange={(event) => setManual((prev) => ({ ...prev, [provider]: event.target.value }))}
                disabled={!props.canConfigure}
              />
              {props.canConfigure ? (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null || !(manual[provider] ?? "").trim()}
                  onClick={() => void postModels(provider, { action: "verify_model", model: manual[provider] })}
                >
                  Verify model ID
                </Button>
              ) : null}
            </div>
            {props.canConfigure ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void saveProvider(provider)} disabled={busy !== null}>
                  Save Configuration
                </Button>
                <Button size="sm" variant="outline" onClick={() => void postModels(provider, { action: "refresh" })} disabled={busy !== null}>
                  Fetch / Refresh models
                </Button>
                <Button size="sm" variant="outline" onClick={() => void testProvider(provider)} disabled={busy !== null}>
                  Test Connection
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => {
                    if (!window.confirm("This text generation test may be billed by the provider. Continue?")) return;
                    void postModels(provider, { action: "text_generation", confirm_billable: true });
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
                    void postModels(provider, { action: "audio_transcription", confirm_billable: true });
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
                    void postModels(provider, { action: "voice_output", confirm_billable: true });
                  }}
                >
                  Verify voice output
                </Button>
                <Button size="sm" variant="outline" onClick={() => void disconnectProvider(provider)} disabled={busy !== null}>
                  Disconnect
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => {
                    setDraft("ai", "default_provider", provider);
                    void saveProvider("ai", { default_provider: provider });
                  }}
                >
                  Set as default provider
                </Button>
              </div>
            ) : null}
            {(stages[provider] ?? []).map((item) => (
              <p key={item.stage} className="text-xs text-[#8a7a65]">
                {item.stage}: {item.skipped ? "not run" : item.ok ? "passed" : "failed"} — {item.message}
              </p>
            ))}
            <p className="text-xs text-[#8a7a65]">
              {current?.last_test_error ??
                INTEGRATION_DISPLAY_STATUS_LABELS[(current?.connection_status as IntegrationDisplayStatus) || "not_configured"] ??
                "Not configured"}
            </p>
          </div>
        );
      })}

      <div className="space-y-2 rounded-xl border border-[#e8dcc8] p-3">
        <p className="text-sm font-medium text-[#3d3428]">GURU model assignment</p>
        <label className="block space-y-1 text-xs text-[#6b5d4d]">
          <span>Default conversational provider</span>
          <select
            className={selectClass}
            value={draftValue("ai", "default_provider", asString(ai?.public_config.default_provider) || "mock")}
            onChange={(event) => setDraft("ai", "default_provider", event.target.value)}
            disabled={!props.canConfigure}
          >
            <option value="mock">Mock</option>
            {AI_PROVIDER_IDS.map((provider) => (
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
            field === "speech" ? "browser" : asString(ai?.public_config.default_provider) || "mock",
          );
          return (
            <div key={field} className="grid gap-2 sm:grid-cols-2">
              <select
                className={selectClass}
                value={draftValue("ai", `${field}_provider`, current.provider)}
                onChange={(event) => setDraft("ai", `${field}_provider`, event.target.value)}
                disabled={!props.canConfigure}
              >
                <option value="mock">Mock</option>
                {field === "transcription" || field === "speech" ? <option value="browser">Browser</option> : null}
                {AI_PROVIDER_IDS.map((provider) => (
                  <option key={provider} value={provider}>
                    {AI_PROVIDER_LABELS[provider]}
                  </option>
                ))}
              </select>
              <Input
                placeholder={`${field} model ID`}
                value={draftValue("ai", `${field}_model`, current.model)}
                onChange={(event) => setDraft("ai", `${field}_model`, event.target.value)}
                disabled={!props.canConfigure}
              />
            </div>
          );
        })}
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
                value={draftValue("ai", field, String(ai?.public_config[field] ?? fallback))}
                onChange={(event) => setDraft("ai", field, event.target.value)}
                disabled={!props.canConfigure}
              />
            </label>
          ))}
        </div>
        <p className="text-xs text-[#8a7a65]">
          Estimated API cost is shown only when the provider returns token usage and Super Admin has stored verified unit prices. Unverified pricing is not invented.
        </p>
        {props.canConfigure ? (
          <Button size="sm" onClick={() => void saveAssignments()} disabled={busy !== null}>
            Save assignments and cost controls
          </Button>
        ) : (
          <p className="text-xs text-[#8a7a65]">Credential configuration is limited to Super Admin.</p>
        )}
      </div>
    </div>
  );
}
