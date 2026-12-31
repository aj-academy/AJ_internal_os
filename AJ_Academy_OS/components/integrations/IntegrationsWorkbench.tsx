"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDateTimeIST } from "@/lib/datetime";
import {
  GEMINI_MODELS,
  GROK_MODELS,
  INTEGRATION_DISPLAY_STATUS_LABELS,
  N8N_WORKFLOW_KEYS,
  OPENAI_MODELS,
  type IntegrationConfigKey,
  type IntegrationDisplayStatus,
} from "@/lib/integrations/configCatalog";
import {
  INTEGRATION_PROVIDER_DESCRIPTIONS,
  INTEGRATION_PROVIDER_LABELS,
  INTEGRATION_PROVIDERS,
  type IntegrationProvider,
  type IntegrationRecord,
  type IntegrationRunRecord,
} from "@/types/integrations";

type GatewayStatus = {
  enabled: boolean;
  mode: string;
  live_writes: boolean;
  outbound_automation: boolean;
  auth_configured: boolean;
  runs: Array<{
    id: string;
    correlation_id: string;
    action: string;
    status: string;
    safe_error: string | null;
    created_at: string;
  }>;
};

type ProviderConfig = {
  config_key: IntegrationConfigKey;
  public_config: Record<string, unknown>;
  connection_status: string;
  last_test_at: string | null;
  last_test_status: string | null;
  last_test_error: string | null;
  masks: Record<string, string>;
  has_secrets: boolean;
};

const selectClass =
  "h-10 w-full rounded-xl border border-[#e8dcc8] bg-white px-3 text-sm text-[#3d3428] outline-none focus-visible:border-[#c9a227]";

function statusLabel(row: IntegrationRecord): string {
  if (!row.enabled) return INTEGRATION_DISPLAY_STATUS_LABELS.disabled;
  if (row.paused) return "Paused";
  return INTEGRATION_DISPLAY_STATUS_LABELS[row.display_status] ?? "Not configured";
}

function configKeysForProvider(provider: IntegrationProvider): IntegrationConfigKey[] {
  if (provider === "ai") return ["openai", "grok", "gemini", "ai"];
  return [provider];
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

export function IntegrationsWorkbench() {
  const [integrations, setIntegrations] = useState<IntegrationRecord[]>([]);
  const [configs, setConfigs] = useState<ProviderConfig[]>([]);
  const [canConfigure, setCanConfigure] = useState(false);
  const [encryptionConfigured, setEncryptionConfigured] = useState(false);
  const [runs, setRuns] = useState<IntegrationRunRecord[]>([]);
  const [gateway, setGateway] = useState<GatewayStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [runsLoading, setRunsLoading] = useState(true);
  const [gatewayLoading, setGatewayLoading] = useState(true);
  const [savingProvider, setSavingProvider] = useState<IntegrationProvider | null>(null);
  const [openProvider, setOpenProvider] = useState<IntegrationProvider | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [runFilter, setRunFilter] = useState<"all" | IntegrationProvider>("all");
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>({});

  const configMap = useMemo(() => new Map(configs.map((row) => [row.config_key, row])), [configs]);

  const loadIntegrations = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/admin/integrations");
    const payload = (await res.json()) as {
      integrations?: IntegrationRecord[];
      configs?: ProviderConfig[];
      can_configure_credentials?: boolean;
      encryption_configured?: boolean;
      error?: string;
    };
    if (!res.ok) {
      setIntegrations([]);
      setError(payload.error ?? "Could not load integrations.");
      setLoading(false);
      return;
    }
    setIntegrations(payload.integrations ?? []);
    setConfigs(payload.configs ?? []);
    setCanConfigure(Boolean(payload.can_configure_credentials));
    setEncryptionConfigured(Boolean(payload.encryption_configured));
    setLoading(false);
  }, []);

  const loadGateway = useCallback(async () => {
    setGatewayLoading(true);
    const res = await fetch("/api/admin/integrations/gateway");
    const payload = (await res.json()) as GatewayStatus & { error?: string };
    if (!res.ok) {
      setGateway(null);
      setError(payload.error ?? "Could not load gateway status.");
      setGatewayLoading(false);
      return;
    }
    setGateway(payload);
    setGatewayLoading(false);
  }, []);

  const loadRuns = useCallback(async () => {
    setRunsLoading(true);
    const qs = runFilter === "all" ? "" : `?provider=${runFilter}`;
    const res = await fetch(`/api/admin/integrations/runs${qs}`);
    const payload = (await res.json()) as { runs?: IntegrationRunRecord[]; error?: string };
    if (!res.ok) {
      setRuns([]);
      setError(payload.error ?? "Could not load integration runs.");
      setRunsLoading(false);
      return;
    }
    setRuns(payload.runs ?? []);
    setRunsLoading(false);
  }, [runFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadIntegrations();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadIntegrations]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadRuns();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadRuns]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadGateway();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadGateway]);

  const draftValue = (key: string, field: string, fallback = "") => drafts[key]?.[field] ?? fallback;

  const setDraft = (key: string, field: string, value: string) => {
    setDrafts((prev) => ({ ...prev, [key]: { ...(prev[key] ?? {}), [field]: value } }));
  };

  const patchProvider = async (provider: IntegrationProvider, body: { enabled?: boolean; paused?: boolean }) => {
    setSavingProvider(provider);
    setError(null);
    setSuccess(null);
    const res = await fetch("/api/admin/integrations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, ...body }),
    });
    const payload = (await res.json()) as { integration?: IntegrationRecord; error?: string };
    if (!res.ok || !payload.integration) {
      setError(payload.error ?? "Could not update provider.");
      setSavingProvider(null);
      return;
    }
    setSavingProvider(null);
    await loadIntegrations();
    await loadRuns();
  };

  const savedWorkflows = (configKey: IntegrationConfigKey) => {
    const workflows = configMap.get(configKey)?.public_config.workflows;
    return Array.isArray(workflows) ? workflows : [];
  };

  const savedWorkflowField = (key: string, field: "name" | "webhook_url") => {
    const match = savedWorkflows("n8n").find(
      (item) => item && typeof item === "object" && (item as { key?: unknown }).key === key,
    ) as Record<string, unknown> | undefined;
    return asString(match?.[field]);
  };

  const saveConfig = async (configKey: IntegrationConfigKey) => {
    setBusyKey(`save:${configKey}`);
    setError(null);
    setSuccess(null);
    const current = configMap.get(configKey);
    const publicDraft = Object.fromEntries(
      Object.entries(current?.public_config ?? {}).filter(([, value]) => typeof value === "string"),
    );
    const body: Record<string, unknown> = { config_key: configKey, ...publicDraft, ...(drafts[configKey] ?? {}) };
    if (configKey === "n8n") {
      body.workflows = N8N_WORKFLOW_KEYS.map((key) => ({
        key,
        name: draftValue("n8n", `${key}_name`, savedWorkflowField(key, "name") || key),
        webhook_url: draftValue("n8n", `${key}_webhook`, savedWorkflowField(key, "webhook_url")),
      }));
      body.base_url = draftValue("n8n", "base_url", asString(current?.public_config.base_url));
    }
    const res = await fetch("/api/admin/integrations/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(payload.error ?? "Could not save configuration.");
      setBusyKey(null);
      return;
    }
    setSuccess("Configuration saved. Stored secrets are masked and are not returned to the browser.");
    setBusyKey(null);
    setDrafts((prev) => ({ ...prev, [configKey]: {} }));
    await loadIntegrations();
  };

  const testConfig = async (configKey: IntegrationConfigKey) => {
    setBusyKey(`test:${configKey}`);
    setError(null);
    setSuccess(null);
    const res = await fetch("/api/admin/integrations/config/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config_key: configKey }),
    });
    const payload = (await res.json()) as { ok?: boolean; message?: string; error?: string };
    if (!res.ok || !payload.ok) {
      setError(payload.message ?? payload.error ?? "Connection test failed.");
      setBusyKey(null);
      await loadIntegrations();
      return;
    }
    setSuccess(payload.message ?? "Connection succeeded. No live execution was performed.");
    setBusyKey(null);
    await loadIntegrations();
    await loadRuns();
  };

  const disconnectConfig = async (configKey: IntegrationConfigKey) => {
    setBusyKey(`disconnect:${configKey}`);
    setError(null);
    setSuccess(null);
    const res = await fetch(`/api/admin/integrations/config?config_key=${encodeURIComponent(configKey)}`, {
      method: "DELETE",
    });
    const payload = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(payload.error ?? "Could not disconnect.");
      setBusyKey(null);
      return;
    }
    setSuccess("Configuration disconnected. Stored secrets were removed.");
    setBusyKey(null);
    await loadIntegrations();
  };

  const renderSecretField = (configKey: string, field: string, label: string) => {
    const mask = configMap.get(configKey as IntegrationConfigKey)?.masks[field];
    return (
      <label className="block space-y-1 text-xs text-[#6b5d4d]">
        <span>{label}</span>
        <Input
          type="password"
          autoComplete="new-password"
          placeholder={mask ? `Saved ${mask}` : `Enter ${label.toLowerCase()}`}
          value={draftValue(configKey, field)}
          onChange={(event) => setDraft(configKey, field, event.target.value)}
          disabled={!canConfigure}
        />
      </label>
    );
  };

  const renderForm = (provider: IntegrationProvider) => {
    if (provider === "ai") {
      const openai = configMap.get("openai");
      const grok = configMap.get("grok");
      const ai = configMap.get("ai");
      return (
        <div className="space-y-4">
          <div className="space-y-2 rounded-xl border border-[#e8dcc8] p-3">
            <p className="text-sm font-medium text-[#3d3428]">OpenAI</p>
            {renderSecretField("openai", "api_key", "API key")}
            <label className="block space-y-1 text-xs text-[#6b5d4d]">
              <span>Model</span>
              <select
                className={selectClass}
                value={draftValue("openai", "model", asString(openai?.public_config.model) || "gpt-4o-mini")}
                onChange={(event) => setDraft("openai", "model", event.target.value)}
                disabled={!canConfigure}
              >
                {OPENAI_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </label>
            {canConfigure ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void saveConfig("openai")} disabled={busyKey !== null}>
                  Save Configuration
                </Button>
                <Button size="sm" variant="outline" onClick={() => void testConfig("openai")} disabled={busyKey !== null}>
                  Test Connection
                </Button>
                <Button size="sm" variant="outline" onClick={() => void disconnectConfig("openai")} disabled={busyKey !== null}>
                  Disconnect
                </Button>
              </div>
            ) : null}
            <p className="text-xs text-[#8a7a65]">
              {openai?.last_test_error ??
                INTEGRATION_DISPLAY_STATUS_LABELS[(openai?.connection_status as IntegrationDisplayStatus) || "not_configured"] ??
                "Not configured"}
            </p>
          </div>
          <div className="space-y-2 rounded-xl border border-[#e8dcc8] p-3">
            <p className="text-sm font-medium text-[#3d3428]">Grok (xAI)</p>
            {renderSecretField("grok", "api_key", "API key")}
            <label className="block space-y-1 text-xs text-[#6b5d4d]">
              <span>Model</span>
              <select
                className={selectClass}
                value={draftValue("grok", "model", asString(grok?.public_config.model) || "grok-2-latest")}
                onChange={(event) => setDraft("grok", "model", event.target.value)}
                disabled={!canConfigure}
              >
                {GROK_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </label>
            {canConfigure ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void saveConfig("grok")} disabled={busyKey !== null}>
                  Save Configuration
                </Button>
                <Button size="sm" variant="outline" onClick={() => void testConfig("grok")} disabled={busyKey !== null}>
                  Test Connection
                </Button>
                <Button size="sm" variant="outline" onClick={() => void disconnectConfig("grok")} disabled={busyKey !== null}>
                  Disconnect
                </Button>
              </div>
            ) : null}
            <p className="text-xs text-[#8a7a65]">
              {grok?.last_test_error ??
                INTEGRATION_DISPLAY_STATUS_LABELS[(grok?.connection_status as IntegrationDisplayStatus) || "not_configured"] ??
                "Not configured"}
            </p>
          </div>
          <div className="space-y-2 rounded-xl border border-[#e8dcc8] p-3">
            <p className="text-sm font-medium text-[#3d3428]">Google Gemini</p>
            {renderSecretField("gemini", "api_key", "API key")}
            <label className="block space-y-1 text-xs text-[#6b5d4d]">
              <span>Model</span>
              <select
                className={selectClass}
                value={draftValue("gemini", "model", asString(configMap.get("gemini")?.public_config.model) || "gemini-2.0-flash")}
                onChange={(event) => setDraft("gemini", "model", event.target.value)}
                disabled={!canConfigure}
              >
                {GEMINI_MODELS.map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>
            </label>
            {canConfigure ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void saveConfig("gemini")} disabled={busyKey !== null}>
                  Save Configuration
                </Button>
                <Button size="sm" variant="outline" onClick={() => void testConfig("gemini")} disabled={busyKey !== null}>
                  Test Connection
                </Button>
                <Button size="sm" variant="outline" onClick={() => void disconnectConfig("gemini")} disabled={busyKey !== null}>
                  Disconnect
                </Button>
              </div>
            ) : null}
            <p className="text-xs text-[#8a7a65]">
              {configMap.get("gemini")?.last_test_error ??
                INTEGRATION_DISPLAY_STATUS_LABELS[
                  (configMap.get("gemini")?.connection_status as IntegrationDisplayStatus) || "not_configured"
                ] ??
                "Not configured"}
            </p>
          </div>
          <label className="block space-y-1 text-xs text-[#6b5d4d]">
            <span>Default AI provider</span>
            <select
              className={selectClass}
              value={draftValue("ai", "default_provider", asString(ai?.public_config.default_provider) || "mock")}
              onChange={(event) => setDraft("ai", "default_provider", event.target.value)}
              disabled={!canConfigure}
            >
              <option value="mock">Mock</option>
              <option value="openai">OpenAI</option>
              <option value="grok">Grok</option>
              <option value="gemini">Gemini</option>
            </select>
          </label>
          {canConfigure ? (
            <Button size="sm" onClick={() => void saveConfig("ai")} disabled={busyKey !== null}>
              Save Configuration
            </Button>
          ) : null}
        </div>
      );
    }

    const current = configMap.get(provider);
    return (
      <div className="space-y-2">
        {provider === "n8n" ? (
          <>
            <label className="block space-y-1 text-xs text-[#6b5d4d]">
              <span>Base server URL</span>
              <Input
                value={draftValue("n8n", "base_url", asString(current?.public_config.base_url))}
                onChange={(event) => setDraft("n8n", "base_url", event.target.value)}
                disabled={!canConfigure}
              />
            </label>
            {renderSecretField("n8n", "api_key", "API key")}
            {renderSecretField("n8n", "signing_secret", "Webhook signing secret")}
            <p className="text-xs text-[#8a7a65]">Inbound callback: /api/v1/integrations/n8n/callback</p>
            {N8N_WORKFLOW_KEYS.map((key) => (
              <div key={key} className="grid gap-2 sm:grid-cols-2">
                <Input
                  placeholder={`${key} name`}
                  value={draftValue("n8n", `${key}_name`, savedWorkflowField(key, "name") || key)}
                  onChange={(event) => setDraft("n8n", `${key}_name`, event.target.value)}
                  disabled={!canConfigure}
                />
                <Input
                  placeholder={`${key} webhook URL`}
                  value={draftValue("n8n", `${key}_webhook`, savedWorkflowField(key, "webhook_url"))}
                  onChange={(event) => setDraft("n8n", `${key}_webhook`, event.target.value)}
                  disabled={!canConfigure}
                />
              </div>
            ))}
          </>
        ) : null}
        {provider === "whatsapp" ? (
          <>
            <Input
              placeholder="Phone number ID"
              value={draftValue("whatsapp", "phone_number_id", asString(current?.public_config.phone_number_id))}
              onChange={(event) => setDraft("whatsapp", "phone_number_id", event.target.value)}
              disabled={!canConfigure}
            />
            <Input
              placeholder="Business account ID"
              value={draftValue("whatsapp", "business_account_id", asString(current?.public_config.business_account_id))}
              onChange={(event) => setDraft("whatsapp", "business_account_id", event.target.value)}
              disabled={!canConfigure}
            />
            {renderSecretField("whatsapp", "access_token", "Access token")}
          </>
        ) : null}
        {provider === "email" ? (
          <>
            <select
              className={selectClass}
              value={draftValue("email", "mode", asString(current?.public_config.mode) || "resend")}
              onChange={(event) => setDraft("email", "mode", event.target.value)}
              disabled={!canConfigure}
            >
              <option value="resend">Resend</option>
              <option value="smtp">SMTP</option>
            </select>
            <Input
              placeholder="From address"
              value={draftValue("email", "from_address", asString(current?.public_config.from_address))}
              onChange={(event) => setDraft("email", "from_address", event.target.value)}
              disabled={!canConfigure}
            />
            {renderSecretField("email", "api_key", "API key")}
            <Input
              placeholder="SMTP user"
              value={draftValue("email", "smtp_user", asString(current?.public_config.smtp_user))}
              onChange={(event) => setDraft("email", "smtp_user", event.target.value)}
              disabled={!canConfigure}
            />
            <Input
              placeholder="SMTP host"
              value={draftValue("email", "smtp_host", asString(current?.public_config.smtp_host))}
              onChange={(event) => setDraft("email", "smtp_host", event.target.value)}
              disabled={!canConfigure}
            />
            <Input
              placeholder="SMTP port"
              value={draftValue("email", "smtp_port", asString(current?.public_config.smtp_port) || "587")}
              onChange={(event) => setDraft("email", "smtp_port", event.target.value)}
              disabled={!canConfigure}
            />
            {renderSecretField("email", "smtp_password", "SMTP password")}
          </>
        ) : null}
        {provider === "meta_lead_ads" ? (
          <>
            <Input
              placeholder="App ID"
              value={draftValue("meta_lead_ads", "app_id", asString(current?.public_config.app_id))}
              onChange={(event) => setDraft("meta_lead_ads", "app_id", event.target.value)}
              disabled={!canConfigure}
            />
            <Input
              placeholder="Page ID"
              value={draftValue("meta_lead_ads", "page_id", asString(current?.public_config.page_id))}
              onChange={(event) => setDraft("meta_lead_ads", "page_id", event.target.value)}
              disabled={!canConfigure}
            />
            {renderSecretField("meta_lead_ads", "access_token", "Access token")}
            {renderSecretField("meta_lead_ads", "app_secret", "App secret")}
          </>
        ) : null}
        {provider === "website" ? (
          <>
            <p className="text-xs text-[#8a7a65]">Inbound path: /api/v1/integrations/leads/intake</p>
            <Input
              placeholder="Allowed origin"
              value={draftValue("website", "allowed_origin", asString(current?.public_config.allowed_origin))}
              onChange={(event) => setDraft("website", "allowed_origin", event.target.value)}
              disabled={!canConfigure}
            />
            {renderSecretField("website", "signing_secret", "Signing secret")}
          </>
        ) : null}
        {canConfigure ? (
          <div className="flex flex-wrap gap-2 pt-1">
            <Button size="sm" onClick={() => void saveConfig(provider)} disabled={busyKey !== null}>
              Save Configuration
            </Button>
            <Button size="sm" variant="outline" onClick={() => void testConfig(provider)} disabled={busyKey !== null}>
              Test Connection
            </Button>
            <Button size="sm" variant="outline" onClick={() => void disconnectConfig(provider)} disabled={busyKey !== null}>
              Disconnect
            </Button>
          </div>
        ) : (
          <p className="text-xs text-[#8a7a65]">Credential configuration is limited to Super Admin.</p>
        )}
        <p className="text-xs text-[#8a7a65]">
          {current?.last_test_error ??
            INTEGRATION_DISPLAY_STATUS_LABELS[(current?.connection_status as IntegrationDisplayStatus) || "not_configured"] ??
            "Not configured"}
        </p>
      </div>
    );
  };

  return (
    <section className="space-y-6 rounded-[24px] border border-[#e8dcc8] bg-white p-4 shadow-[0_20px_40px_rgba(30,64,175,0.08)] sm:p-6 lg:p-8">
      <PageHeader
        kicker="GURU AI"
        title="Integrations"
        description="Configure AJ provider connections, store encrypted credentials, and run connection tests. Tests do not send WhatsApp messages, email, CRM writes, or n8n workflows."
      />

      <p className="rounded-xl border border-[#e8dcc8] bg-[#fffdf8] px-3 py-2 text-sm text-[#6b5d4d]">
        Super Admin can save credentials. Secrets are encrypted with a key stored outside the database and are never
        returned to the browser. Live execution still requires later approval. Test mode stays on.
      </p>
      {!encryptionConfigured ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Set AJ_INTEGRATION_SECRETS_KEY on the server before saving credentials.
        </p>
      ) : null}

      <Card className="rounded-2xl border-[#e8dcc8] py-0 shadow-sm">
        <CardHeader className="border-b border-[#e8dcc8] pb-3 pt-4">
          <CardTitle className="text-base text-[#3d3428]">CRM Integration Gateway</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          {gatewayLoading ? (
            <div className="flex items-center gap-2 text-sm text-[#6b5d4d]">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading gateway status…
            </div>
          ) : gateway ? (
            <>
              <dl className="grid gap-1 text-sm text-[#6b5d4d] sm:grid-cols-2">
                <div className="flex justify-between gap-2">
                  <dt>Access</dt>
                  <dd className="font-medium text-[#3d3428]">{gateway.enabled ? "Enabled" : "Disabled"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Data mode</dt>
                  <dd className="font-medium text-[#3d3428]">{gateway.mode}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Live CRM writes</dt>
                  <dd className="font-medium text-[#3d3428]">{gateway.live_writes ? "On" : "Off"}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt>Auth configured</dt>
                  <dd className="font-medium text-[#3d3428]">{gateway.auth_configured ? "Yes" : "No"}</dd>
                </div>
              </dl>
              <p className="text-xs text-[#8a7a65]">
                Gateway access stays disabled until the server flag is turned on. n8n signing secrets saved here can
                authenticate callbacks without duplicating a second settings store. Secrets are never shown.
              </p>
            </>
          ) : (
            <p className="text-sm text-[#6b5d4d]">Gateway status is unavailable.</p>
          )}
        </CardContent>
      </Card>

      {error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : null}
      {success ? (
        <p className="rounded-xl border border-[#c9e8d4] bg-[#f0faf4] px-3 py-2 text-sm text-[#1f6b45]" role="status">
          {success}
        </p>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-[#6b5d4d]">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading integrations…
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {integrations.map((row) => {
            const busy = savingProvider === row.provider;
            const configured = configKeysForProvider(row.provider).some((key) => configMap.get(key)?.has_secrets);
            return (
              <Card key={row.provider} className="rounded-2xl border-[#e8dcc8] py-0 shadow-sm">
                <CardHeader className="border-b border-[#e8dcc8] pb-3 pt-4">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base text-[#3d3428]">{row.display_name}</CardTitle>
                    <Badge variant={row.display_status === "connected" ? "default" : "secondary"}>{statusLabel(row)}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 p-4">
                  <p className="text-sm text-[#6b5d4d]">{INTEGRATION_PROVIDER_DESCRIPTIONS[row.provider]}</p>
                  <dl className="grid gap-1 text-xs text-[#6b5d4d]">
                    <div className="flex justify-between gap-2">
                      <dt>Connection</dt>
                      <dd className="text-right font-medium text-[#3d3428]">
                        {INTEGRATION_DISPLAY_STATUS_LABELS[(row.display_status ?? "not_configured") as IntegrationDisplayStatus]}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Test mode</dt>
                      <dd className="font-medium text-[#3d3428]">On</dd>
                    </div>
                  </dl>
                  <div className="flex flex-wrap gap-2">
                    {row.enabled ? (
                      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void patchProvider(row.provider, { enabled: false })}>
                        Disable
                      </Button>
                    ) : (
                      <Button type="button" size="sm" disabled={busy} onClick={() => void patchProvider(row.provider, { enabled: true, paused: false })}>
                        Enable
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setOpenProvider((current) => (current === row.provider ? null : row.provider))}
                    >
                      {configured ? "Edit Configuration" : "Configure"}
                    </Button>
                  </div>
                  {openProvider === row.provider ? renderForm(row.provider) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Card className="rounded-2xl border-[#e8dcc8] py-0 shadow-sm">
        <CardHeader className="flex flex-col gap-3 border-b border-[#e8dcc8] pb-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base text-[#3d3428]">Integration run history</CardTitle>
          <select
            aria-label="Filter runs by provider"
            className="h-10 rounded-xl border border-[#e8dcc8] bg-white px-3 text-sm text-[#3d3428]"
            value={runFilter}
            onChange={(e) => setRunFilter(e.target.value as "all" | IntegrationProvider)}
          >
            <option value="all">All providers</option>
            {INTEGRATION_PROVIDERS.map((provider) => (
              <option key={provider} value={provider}>
                {INTEGRATION_PROVIDER_LABELS[provider]}
              </option>
            ))}
          </select>
        </CardHeader>
        <CardContent className="p-0">
          {runsLoading ? (
            <div className="flex items-center gap-2 px-4 py-8 text-sm text-[#6b5d4d]">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading run history…
            </div>
          ) : runs.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[#6b5d4d]">No integration runs yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead className="bg-[#fffdf8] text-[#6b5d4d]">
                  <tr>
                    {["Time", "Provider", "Event", "Status", "Details"].map((heading) => (
                      <th key={heading} className="px-4 py-3 font-medium">
                        {heading}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#efe6d6] text-[#3d3428]">
                  {runs.map((run) => (
                    <tr key={run.id}>
                      <td className="px-4 py-3 whitespace-nowrap">{formatDateTimeIST(run.created_at)}</td>
                      <td className="px-4 py-3">{INTEGRATION_PROVIDER_LABELS[run.provider]}</td>
                      <td className="px-4 py-3">{run.event_name}</td>
                      <td className="px-4 py-3 capitalize">{run.status}</td>
                      <td className="px-4 py-3 text-[#6b5d4d]">{run.safe_error ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
