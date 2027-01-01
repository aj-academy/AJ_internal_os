"use client";

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { IntegrationLogo } from "@/components/integrations/IntegrationLogo";
import {
  AI_PROVIDER_DROPDOWN_ORDER,
  asString,
  displayStatusLabel,
  draftHasValues,
  selectClass,
  type ProviderConfig,
} from "@/components/integrations/integrationUi";
import { AI_PROVIDER_DEFINITIONS, AI_PROVIDER_LABELS, isAiProviderId } from "@/lib/integrations/ai/catalog";
import type { AiProviderId, DiscoveredModel } from "@/lib/integrations/ai/types";
import { geminiModelLikelySupportsAudio } from "@/lib/integrations/ai/models";
import type { IntegrationRecord } from "@/types/integrations";

function asModels(value: unknown): DiscoveredModel[] {
  return Array.isArray(value) ? (value as DiscoveredModel[]) : [];
}

export function AiProvidersPanel(props: {
  configs: ProviderConfig[];
  aiIntegration?: IntegrationRecord;
  canConfigure: boolean;
  onReload: () => Promise<void>;
  onMessage: (kind: "error" | "success", text: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const configMap = useMemo(() => new Map(props.configs.map((row) => [row.config_key, row])), [props.configs]);
  const ai = configMap.get("ai");
  const defaultProvider = asString(ai?.public_config.default_provider);
  const initialProvider: AiProviderId =
    defaultProvider && (AI_PROVIDER_DROPDOWN_ORDER as readonly string[]).includes(defaultProvider)
      ? (defaultProvider as AiProviderId)
      : "gemini";

  const [selected, setSelected] = useState<AiProviderId>(initialProvider);
  const [busy, setBusy] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});
  const [search, setSearch] = useState("");
  const [stages, setStages] = useState<Array<{ stage: string; ok: boolean; skipped: boolean; message: string }>>([]);

  const current = configMap.get(selected);
  const definition = AI_PROVIDER_DEFINITIONS[selected];
  const models = asModels(current?.public_config.models_cache).filter((model) => {
    const query = search.trim().toLowerCase();
    if (!query) return true;
    return model.id.toLowerCase().includes(query) || model.name.toLowerCase().includes(query);
  });
  const selectedModel = drafts[selected]?.model ?? asString(current?.public_config.model);
  const mask = current?.masks.api_key;
  const configuredProviders = AI_PROVIDER_DROPDOWN_ORDER.filter((provider) => configMap.get(provider)?.has_secrets);

  const draftValue = (field: string, fallback = "") => drafts[selected]?.[field] ?? fallback;
  const setDraft = (field: string, value: string) => {
    setDrafts((prev) => {
      const next = { ...prev, [selected]: { ...(prev[selected] ?? {}), [field]: value } };
      props.onDirtyChange(Object.values(next).some((row) => draftHasValues(row)));
      return next;
    });
  };

  const clearDrafts = (key: string) => {
    setDrafts((prev) => {
      const next = { ...prev, [key]: {} };
      props.onDirtyChange(Object.values(next).some((row) => draftHasValues(row)));
      return next;
    });
  };

  const saveProvider = async (extra: Record<string, unknown> = {}) => {
    setBusy("save");
    const body: Record<string, unknown> = {
      config_key: selected,
      model: draftValue("model", asString(current?.public_config.model)),
      enabled: draftValue("enabled", current?.public_config.enabled === false ? "false" : "true"),
      api_key: draftValue("api_key"),
      base_url: draftValue("base_url", asString(current?.public_config.base_url)),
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
    clearDrafts(selected);
    await props.onReload();
    return true;
  };

  const postModels = async (body: Record<string, unknown>) => {
    setBusy(String(body.action ?? "refresh"));
    const res = await fetch("/api/admin/integrations/config/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config_key: selected, ...body }),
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
      props.onMessage("error", payload.message ?? payload.error ?? "Model request failed.");
      await props.onReload();
      return;
    }
    props.onMessage("success", payload.message ?? "Models updated.");
    await props.onReload();
  };

  const testProvider = async () => {
    setBusy("test");
    const res = await fetch("/api/admin/integrations/config/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config_key: selected }),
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

  const disconnectProvider = async () => {
    if (!window.confirm("Disconnect this provider and remove stored secrets?")) return;
    setBusy("disconnect");
    const res = await fetch(`/api/admin/integrations/config?config_key=${encodeURIComponent(selected)}`, { method: "DELETE" });
    const payload = (await res.json()) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      props.onMessage("error", payload.error ?? "Could not disconnect.");
      return;
    }
    props.onMessage("success", "Configuration disconnected. Stored secrets were removed.");
    clearDrafts(selected);
    await props.onReload();
  };

  const setDefaultProvider = async () => {
    setBusy("default");
    const res = await fetch("/api/admin/integrations/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        config_key: "ai",
        default_provider: selected,
        max_output_tokens: String(ai?.public_config.max_output_tokens ?? 800),
        request_timeout_ms: String(ai?.public_config.request_timeout_ms ?? 20000),
        per_user_rate_limit: String(ai?.public_config.per_user_rate_limit ?? 20),
        daily_usage_limit: String(ai?.public_config.daily_usage_limit ?? 200),
        monthly_usage_limit: String(ai?.public_config.monthly_usage_limit ?? 2000),
      }),
    });
    const payload = (await res.json()) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      props.onMessage("error", payload.error ?? "Could not set the default provider.");
      return;
    }
    props.onMessage("success", `${AI_PROVIDER_LABELS[selected]} is now the default provider.`);
    await props.onReload();
  };

  const selectedCached = asModels(current?.public_config.models_cache).find((item) => item.id === selectedModel);
  const gemini = configMap.get("gemini");
  const geminiModel = asString(gemini?.public_config.model);
  const defaultConfig = isAiProviderId(defaultProvider) ? configMap.get(defaultProvider) : undefined;
  const defaultModel = asString(defaultConfig?.public_config.model);
  const conversationReady = Boolean(
    defaultConfig?.has_secrets && defaultModel && defaultConfig.public_config.enabled !== false,
  );
  const transcriptionReady = Boolean(
    gemini?.has_secrets && geminiModel && geminiModelLikelySupportsAudio(geminiModel) && gemini.public_config.enabled !== false,
  );
  const aiEnabled = Boolean(props.aiIntegration?.enabled) && !props.aiIntegration?.paused;
  const geminiConnected =
    gemini?.connection_status === "connected" || gemini?.last_test_status === "success" || Boolean(gemini?.has_secrets && gemini.connection_status !== "connection_failed" && gemini.connection_status !== "not_configured");
  const pilotApproved = ai?.public_config.live_ai_pilot_enabled === true || ai?.public_config.live_ai_pilot_enabled === "true";

  const patchAiEnabled = async (enabled: boolean) => {
    setBusy(enabled ? "enable-ai" : "disable-ai");
    const res = await fetch("/api/admin/integrations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "ai", enabled, paused: false }),
    });
    const payload = (await res.json()) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      props.onMessage("error", payload.error ?? "Could not update AI Providers.");
      return;
    }
    props.onMessage("success", enabled ? "AI Providers are enabled." : "AI Providers are disabled.");
    await props.onReload();
  };

  const verifyGeminiAudio = async () => {
    if (!window.confirm("This Gemini audio transcription test may be billed. Continue?")) return;
    setBusy("audio");
    const res = await fetch("/api/admin/integrations/config/models", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config_key: "gemini", action: "audio_transcription", confirm_billable: true }),
    });
    const payload = (await res.json()) as { ok?: boolean; message?: string; error?: string };
    setBusy(null);
    if (!res.ok || payload.ok === false) {
      props.onMessage("error", payload.message ?? payload.error ?? "Gemini audio transcription test failed.");
      await props.onReload();
      return;
    }
    props.onMessage("success", payload.message ?? "Gemini audio transcription verified.");
    await props.onReload();
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3 rounded-xl border border-[#c9a227] bg-[#fff8e8] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-semibold text-[#3d3428]">AI Providers</p>
            <p className="text-xs text-[#6b5d4d]">
              Enabling this parent integration is required before live GURU conversation and transcription can run.
              Credentials, the selected model, default provider, and pilot settings stay unchanged.
            </p>
          </div>
          {props.canConfigure ? (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void patchAiEnabled(true)} disabled={busy !== null || aiEnabled}>
                Enable AI Providers
              </Button>
              <Button size="sm" variant="outline" onClick={() => void patchAiEnabled(false)} disabled={busy !== null || !props.aiIntegration?.enabled}>
                Disable AI Providers
              </Button>
            </div>
          ) : (
            <p className="text-xs text-[#8a7a65]">Only Super Admin can enable or disable AI Providers.</p>
          )}
        </div>
        <dl className="grid gap-1 text-xs text-[#6b5d4d]">
          <div className="flex justify-between gap-2">
            <dt>AI integration enabled</dt>
            <dd className="font-medium text-[#3d3428]">{aiEnabled ? "Yes" : "No"}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Gemini connected</dt>
            <dd className="font-medium text-[#3d3428]">{geminiConnected ? "Yes" : "No"}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Conversation model ready</dt>
            <dd className="font-medium text-[#3d3428]">{conversationReady ? `Yes · ${defaultModel}` : "No"}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Transcription model ready</dt>
            <dd className="font-medium text-[#3d3428]">{transcriptionReady ? `Yes · ${geminiModel}` : "No"}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Live AI pilot approved</dt>
            <dd className="font-medium text-[#3d3428]">{pilotApproved ? "Yes" : "No"}</dd>
          </div>
        </dl>
        {props.canConfigure ? (
          <Button size="sm" variant="outline" onClick={() => void verifyGeminiAudio()} disabled={busy !== null || !gemini?.has_secrets}>
            Verify Gemini 2.5 Flash audio transcription
          </Button>
        ) : null}
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-[#3d3428]">Configured providers</p>
        {configuredProviders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#e8dcc8] px-3 py-2 text-xs text-[#8a7a65]">
            No AI provider is connected yet. Choose a provider below to add credentials.
          </p>
        ) : (
          <ul className="space-y-2">
            {configuredProviders.map((provider) => {
              const row = configMap.get(provider);
              return (
                <li key={provider}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(provider);
                      setSearch("");
                      setStages([]);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left ${
                      selected === provider ? "border-[#c9a227] bg-[#fff8e8]" : "border-[#e8dcc8] bg-white"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <IntegrationLogo id={provider} size="sm" />
                      <span>
                        <span className="block text-sm font-medium text-[#3d3428]">{AI_PROVIDER_LABELS[provider]}</span>
                        <span className="block text-xs text-[#8a7a65]">
                          {asString(row?.public_config.model) || "No model selected"}
                        </span>
                      </span>
                    </span>
                    <span className="text-xs text-[#6b5d4d]">
                      {defaultProvider === provider ? "Default · " : ""}
                      {displayStatusLabel(row?.connection_status)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <label className="block space-y-1 text-xs text-[#6b5d4d]">
        <span>Provider</span>
        <select
          className={selectClass}
          value={selected}
          onChange={(event) => {
            setSelected(event.target.value as AiProviderId);
            setSearch("");
            setStages([]);
          }}
        >
          {AI_PROVIDER_DROPDOWN_ORDER.map((provider) => (
            <option key={provider} value={provider}>
              {AI_PROVIDER_LABELS[provider]}
            </option>
          ))}
        </select>
      </label>

      <div className="space-y-3 rounded-xl border border-[#e8dcc8] p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-[#3d3428]">{definition.label}</p>
          <label className="flex items-center gap-2 text-xs text-[#6b5d4d]">
            <input
              type="checkbox"
              checked={draftValue("enabled", current?.public_config.enabled === false ? "false" : "true") !== "false"}
              onChange={(event) => setDraft("enabled", event.target.checked ? "true" : "false")}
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
            value={draftValue("api_key")}
            onChange={(event) => setDraft("api_key", event.target.value)}
            disabled={!props.canConfigure}
          />
        </label>

        {definition.allowCustomBaseUrl ? (
          <label className="block space-y-1 text-xs text-[#6b5d4d]">
            <span>Custom API endpoint</span>
            <Input
              value={draftValue("base_url", asString(current?.public_config.base_url))}
              onChange={(event) => setDraft("base_url", event.target.value)}
              disabled={!props.canConfigure}
            />
          </label>
        ) : null}

        <div className="flex flex-wrap gap-2">
          {props.canConfigure ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => void postModels({ action: "refresh" })}
              disabled={busy !== null}
            >
              Fetch / Refresh Models
            </Button>
          ) : null}
        </div>

        <Input
          placeholder="Search discovered models"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label="Search discovered models"
        />
        <label className="block space-y-1 text-xs text-[#6b5d4d]">
          <span>Model</span>
          <select
            className={selectClass}
            value={selectedModel}
            onChange={(event) => setDraft("model", event.target.value)}
            disabled={!props.canConfigure}
          >
            <option value="">Select a discovered or verified model</option>
            {selectedModel && !models.some((model) => model.id === selectedModel) ? (
              <option value={selectedModel}>{selectedModel}</option>
            ) : null}
            {models.map((model) => (
              <option key={model.id} value={model.id} disabled={model.deprecated && !model.tested}>
                {model.name} ({model.id}){model.listed ? " · listed" : " · manual"}
                {model.tested ? " · tested" : ""}
                {model.deprecated ? " · deprecated" : ""}
              </option>
            ))}
          </select>
        </label>
        {selectedModel ? (
          <p className="text-xs text-[#8a7a65]">
            Model verification:{" "}
            {selectedCached
              ? [
                  `text ${selectedCached.capabilities.text_generation}`,
                  `audio ${selectedCached.capabilities.audio_input}`,
                  selectedCached.tested ? "tested" : "not tested",
                ].join(" · ")
              : "unverified until discovery or a successful model test"}
          </p>
        ) : (
          <p className="text-xs text-[#8a7a65]">Cached models appear here after a refresh. Models are not fetched on page load.</p>
        )}

        <dl className="grid gap-1 text-xs text-[#6b5d4d]">
          <div className="flex justify-between gap-2">
            <dt>Connection status</dt>
            <dd className="font-medium text-[#3d3428]">
              {current?.last_test_error ?? displayStatusLabel(current?.connection_status)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Default provider</dt>
            <dd className="font-medium text-[#3d3428]">{defaultProvider === selected ? "Yes" : "No"}</dd>
          </div>
        </dl>

        {stages.map((item) => (
          <p key={item.stage} className="text-xs text-[#8a7a65]">
            {item.stage}: {item.skipped ? "not run" : item.ok ? "passed" : "failed"} — {item.message}
          </p>
        ))}

        {props.canConfigure ? (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void saveProvider()} disabled={busy !== null}>
              Save Configuration
            </Button>
            <Button size="sm" variant="outline" onClick={() => void testProvider()} disabled={busy !== null}>
              Test Connection
            </Button>
            <Button size="sm" variant="outline" onClick={() => void setDefaultProvider()} disabled={busy !== null}>
              Set as Default Provider
            </Button>
            <Button size="sm" variant="outline" onClick={() => void disconnectProvider()} disabled={busy !== null}>
              Disconnect
            </Button>
          </div>
        ) : (
          <p className="text-xs text-[#8a7a65]">Credential configuration is limited to Super Admin.</p>
        )}
      </div>
    </div>
  );
}
