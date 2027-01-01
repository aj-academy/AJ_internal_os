"use client";

import { useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  asString,
  displayStatusLabel,
  draftHasValues,
  selectClass,
  type ProviderConfig,
} from "@/components/integrations/integrationUi";
import { N8N_WORKFLOW_KEYS } from "@/lib/integrations/configCatalog";
import type { IntegrationProvider, IntegrationRecord } from "@/types/integrations";

function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1 text-xs text-[#6b5d4d]">
      <span>{label}</span>
      {children}
    </label>
  );
}

function PlannedNote({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl border border-dashed border-[#e8dcc8] bg-[#fffdf8] px-3 py-2 text-xs text-[#8a7a65]">
      {children}
    </p>
  );
}

export function ProviderConfigForm({
  provider,
  record,
  config,
  canConfigure,
  onReload,
  onMessage,
  onDirtyChange,
}: {
  provider: Exclude<IntegrationProvider, "ai">;
  record?: IntegrationRecord;
  config?: ProviderConfig;
  canConfigure: boolean;
  onReload: () => Promise<void>;
  onMessage: (kind: "error" | "success", text: string) => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const value = (field: string, fallback = "") => drafts[field] ?? fallback;
  const setValue = (field: string, next: string) => {
    setDrafts((prev) => {
      const updated = { ...prev, [field]: next };
      onDirtyChange(draftHasValues(updated));
      return updated;
    });
  };

  const savedWorkflows = useMemo(() => {
    const workflows = config?.public_config.workflows;
    return Array.isArray(workflows) ? workflows : [];
  }, [config]);

  const savedWorkflowField = (key: string, field: "name" | "webhook_url") => {
    const match = savedWorkflows.find(
      (item) => item && typeof item === "object" && (item as { key?: unknown }).key === key,
    ) as Record<string, unknown> | undefined;
    return asString(match?.[field]);
  };

  const secretField = (field: string, label: string) => {
    const mask = config?.masks[field];
    return (
      <Field label={label}>
        <Input
          type="password"
          autoComplete="new-password"
          placeholder={mask ? `Saved ${mask}` : `Enter ${label.toLowerCase()}`}
          value={value(field)}
          onChange={(event) => setValue(field, event.target.value)}
          disabled={!canConfigure}
        />
      </Field>
    );
  };

  const resetDrafts = () => {
    setDrafts({});
    onDirtyChange(false);
  };

  const saveConfig = async () => {
    setBusy("save");
    const publicDraft = Object.fromEntries(
      Object.entries(config?.public_config ?? {}).filter(([, item]) => typeof item === "string"),
    );
    const body: Record<string, unknown> = { config_key: provider, ...publicDraft, ...drafts };
    if (provider === "n8n") {
      body.workflows = N8N_WORKFLOW_KEYS.map((key) => ({
        key,
        name: value(`${key}_name`, savedWorkflowField(key, "name") || key),
        webhook_url: value(`${key}_webhook`, savedWorkflowField(key, "webhook_url")),
      }));
      body.base_url = value("base_url", asString(config?.public_config.base_url));
    }
    const res = await fetch("/api/admin/integrations/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await res.json()) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      onMessage("error", payload.error ?? "Could not save configuration.");
      return;
    }
    onMessage("success", "Configuration saved. Stored secrets are masked and are not returned to the browser.");
    resetDrafts();
    await onReload();
  };

  const testConfig = async () => {
    setBusy("test");
    const res = await fetch("/api/admin/integrations/config/test", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ config_key: provider }),
    });
    const payload = (await res.json()) as { ok?: boolean; message?: string; error?: string };
    setBusy(null);
    if (!res.ok || !payload.ok) {
      onMessage("error", payload.message ?? payload.error ?? "Connection test failed.");
      await onReload();
      return;
    }
    onMessage("success", payload.message ?? "Connection succeeded. No live execution was performed.");
    await onReload();
  };

  const disconnectConfig = async () => {
    if (!window.confirm("Disconnect this integration and remove stored secrets?")) return;
    setBusy("disconnect");
    const res = await fetch(`/api/admin/integrations/config?config_key=${encodeURIComponent(provider)}`, {
      method: "DELETE",
    });
    const payload = (await res.json()) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      onMessage("error", payload.error ?? "Could not disconnect.");
      return;
    }
    onMessage("success", "Configuration disconnected. Stored secrets were removed.");
    resetDrafts();
    await onReload();
  };

  const patchEnabled = async (enabled: boolean) => {
    setBusy("enable");
    const res = await fetch("/api/admin/integrations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, enabled, paused: false }),
    });
    const payload = (await res.json()) as { error?: string };
    setBusy(null);
    if (!res.ok) {
      onMessage("error", payload.error ?? "Could not update provider.");
      return;
    }
    await onReload();
  };

  const emailMode = value("mode", asString(config?.public_config.mode) || "resend");
  const status = displayStatusLabel(config?.connection_status);

  return (
    <div className="space-y-4">
      <dl className="grid gap-2 rounded-xl border border-[#e8dcc8] bg-[#fffdf8] px-3 py-3 text-sm text-[#6b5d4d]">
        <div className="flex justify-between gap-2">
          <dt>Connection status</dt>
          <dd className="font-medium text-[#3d3428]">{status}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Availability</dt>
          <dd className="font-medium text-[#3d3428]">{record?.enabled ? "Enabled" : "Disabled"}</dd>
        </div>
        <div className="flex justify-between gap-2">
          <dt>Test mode</dt>
          <dd className="font-medium text-[#3d3428]">On</dd>
        </div>
      </dl>

      {provider === "n8n" ? (
        <>
          <Field label="Server URL">
            <Input
              value={value("base_url", asString(config?.public_config.base_url))}
              onChange={(event) => setValue("base_url", event.target.value)}
              disabled={!canConfigure}
            />
          </Field>
          {secretField("api_key", "API key")}
          {secretField("signing_secret", "Webhook signing secret")}
          <p className="text-xs text-[#8a7a65]">Inbound callback: /api/v1/integrations/n8n/callback</p>
          <div className="space-y-2">
            <p className="text-xs font-medium text-[#3d3428]">Existing workflow mapping</p>
            {N8N_WORKFLOW_KEYS.map((key) => (
              <div key={key} className="grid gap-2 sm:grid-cols-2">
                <Input
                  placeholder={`${key} name`}
                  value={value(`${key}_name`, savedWorkflowField(key, "name") || key)}
                  onChange={(event) => setValue(`${key}_name`, event.target.value)}
                  disabled={!canConfigure}
                />
                <Input
                  placeholder={`${key} webhook URL`}
                  value={value(`${key}_webhook`, savedWorkflowField(key, "webhook_url"))}
                  onChange={(event) => setValue(`${key}_webhook`, event.target.value)}
                  disabled={!canConfigure}
                />
              </div>
            ))}
          </div>
          <p className="text-xs text-[#8a7a65]">Saving or testing does not rebuild or run hosted n8n workflows.</p>
        </>
      ) : null}

      {provider === "whatsapp" ? (
        <>
          <Field label="Phone number ID">
            <Input
              value={value("phone_number_id", asString(config?.public_config.phone_number_id))}
              onChange={(event) => setValue("phone_number_id", event.target.value)}
              disabled={!canConfigure}
            />
          </Field>
          <Field label="Business account ID">
            <Input
              value={value("business_account_id", asString(config?.public_config.business_account_id))}
              onChange={(event) => setValue("business_account_id", event.target.value)}
              disabled={!canConfigure}
            />
          </Field>
          {secretField("access_token", "Access token")}
          <PlannedNote>WhatsApp webhook verification is not available yet. Connection tests do not send messages.</PlannedNote>
        </>
      ) : null}

      {provider === "email" ? (
        <>
          <Field label="Email provider">
            <select
              className={selectClass}
              value={emailMode}
              onChange={(event) => setValue("mode", event.target.value)}
              disabled={!canConfigure}
            >
              <option value="resend">Resend</option>
              <option value="smtp">SMTP</option>
            </select>
          </Field>
          <Field label="Sender email">
            <Input
              value={value("from_address", asString(config?.public_config.from_address))}
              onChange={(event) => setValue("from_address", event.target.value)}
              disabled={!canConfigure}
            />
          </Field>
          {emailMode === "resend" ? secretField("api_key", "API key") : null}
          {emailMode === "smtp" ? (
            <>
              <Field label="SMTP user">
                <Input
                  value={value("smtp_user", asString(config?.public_config.smtp_user))}
                  onChange={(event) => setValue("smtp_user", event.target.value)}
                  disabled={!canConfigure}
                />
              </Field>
              <Field label="SMTP host">
                <Input
                  value={value("smtp_host", asString(config?.public_config.smtp_host))}
                  onChange={(event) => setValue("smtp_host", event.target.value)}
                  disabled={!canConfigure}
                />
              </Field>
              <Field label="SMTP port">
                <Input
                  value={value("smtp_port", asString(config?.public_config.smtp_port) || "587")}
                  onChange={(event) => setValue("smtp_port", event.target.value)}
                  disabled={!canConfigure}
                />
              </Field>
              {secretField("smtp_password", "SMTP password")}
            </>
          ) : null}
        </>
      ) : null}

      {provider === "meta_lead_ads" ? (
        <>
          <Field label="App ID">
            <Input
              value={value("app_id", asString(config?.public_config.app_id))}
              onChange={(event) => setValue("app_id", event.target.value)}
              disabled={!canConfigure}
            />
          </Field>
          <Field label="Page ID">
            <Input
              value={value("page_id", asString(config?.public_config.page_id))}
              onChange={(event) => setValue("page_id", event.target.value)}
              disabled={!canConfigure}
            />
          </Field>
          {secretField("access_token", "Access token")}
          {secretField("app_secret", "App secret")}
          <PlannedNote>
            Page lists, lead form mapping, and Meta webhook subscription are not available yet. Connection tests do not import
            leads.
          </PlannedNote>
        </>
      ) : null}

      {provider === "website" ? (
        <>
          <Field label="Webhook endpoint">
            <Input value="/api/v1/integrations/leads/intake" readOnly />
          </Field>
          <Field label="Allowed origin">
            <Input
              value={value("allowed_origin", asString(config?.public_config.allowed_origin))}
              onChange={(event) => setValue("allowed_origin", event.target.value)}
              disabled={!canConfigure}
            />
          </Field>
          {secretField("signing_secret", "Signing secret")}
          <PlannedNote>Lead field mapping is not available yet. Connection tests do not create leads.</PlannedNote>
        </>
      ) : null}

      {config?.last_test_error ? (
        <p className="text-xs text-red-700" role="alert">
          {config.last_test_error}
        </p>
      ) : null}

      {canConfigure ? (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void saveConfig()} disabled={busy !== null}>
            Save Configuration
          </Button>
          <Button size="sm" variant="outline" onClick={() => void testConfig()} disabled={busy !== null}>
            Test Connection
          </Button>
          <Button size="sm" variant="outline" onClick={() => void disconnectConfig()} disabled={busy !== null}>
            Disconnect
          </Button>
          {record?.enabled ? (
            <Button size="sm" variant="outline" onClick={() => void patchEnabled(false)} disabled={busy !== null}>
              Disable
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => void patchEnabled(true)} disabled={busy !== null}>
              Enable
            </Button>
          )}
        </div>
      ) : (
        <p className="text-xs text-[#8a7a65]">Credential configuration is limited to Super Admin.</p>
      )}
    </div>
  );
}
