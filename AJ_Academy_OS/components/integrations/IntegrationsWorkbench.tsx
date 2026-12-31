"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTimeIST } from "@/lib/datetime";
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

function statusLabel(row: IntegrationRecord): string {
  if (!row.enabled) return "Disabled";
  if (row.paused) return "Paused";
  return "Enabled · test mode";
}

export function IntegrationsWorkbench() {
  const [integrations, setIntegrations] = useState<IntegrationRecord[]>([]);
  const [runs, setRuns] = useState<IntegrationRunRecord[]>([]);
  const [gateway, setGateway] = useState<GatewayStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [runsLoading, setRunsLoading] = useState(true);
  const [gatewayLoading, setGatewayLoading] = useState(true);
  const [savingProvider, setSavingProvider] = useState<IntegrationProvider | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [runFilter, setRunFilter] = useState<"all" | IntegrationProvider>("all");

  const loadIntegrations = useCallback(async () => {
    setLoading(true);
    const res = await fetch("/api/admin/integrations");
    const payload = (await res.json()) as { integrations?: IntegrationRecord[]; error?: string };
    if (!res.ok) {
      setIntegrations([]);
      setError(payload.error ?? "Could not load integrations.");
      setLoading(false);
      return;
    }
    setIntegrations(payload.integrations ?? []);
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
    const updated = payload.integration;
    setIntegrations((prev) => prev.map((row) => (row.provider === provider ? updated : row)));
    setSuccess(
      `${INTEGRATION_PROVIDER_LABELS[provider]} updated. It remains disconnected until a connection and health check are implemented.`,
    );
    setSavingProvider(null);
    await loadRuns();
  };

  return (
    <section className="space-y-6 rounded-[24px] border border-[#e8dcc8] bg-white p-4 shadow-[0_20px_40px_rgba(30,64,175,0.08)] sm:p-6 lg:p-8">
      <PageHeader
        kicker="GURU AI"
        title="Integrations"
        description="Admin controls for future AJ OS provider connections. Every provider starts disabled and in test mode. Nothing on this page sends messages, creates provider objects, or stores API keys."
      />

      <p className="rounded-xl border border-[#e8dcc8] bg-[#fffdf8] px-3 py-2 text-sm text-[#6b5d4d]">
        Providers are not connected until an actual connection and health check are implemented. Enabling a
        provider only records the admin flag. Test mode stays on.
      </p>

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
                  <dt>Outbound automation</dt>
                  <dd className="font-medium text-[#3d3428]">Off</dd>
                </div>
              </dl>
              <p className="text-xs text-[#8a7a65]">
                Gateway access stays disabled until the server flag is turned on. Secrets are never shown here.
              </p>
              {gateway.runs.length === 0 ? (
                <p className="text-sm text-[#6b5d4d]">No gateway execution logs yet.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="bg-[#fffdf8] text-[#6b5d4d]">
                      <tr>
                        {["Time", "Action", "Status", "Details"].map((heading) => (
                          <th key={heading} className="px-3 py-2 font-medium">
                            {heading}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#efe6d6] text-[#3d3428]">
                      {gateway.runs.slice(0, 20).map((run) => (
                        <tr key={run.id}>
                          <td className="px-3 py-2 whitespace-nowrap">{formatDateTimeIST(run.created_at)}</td>
                          <td className="px-3 py-2">{run.action}</td>
                          <td className="px-3 py-2 capitalize">{run.status}</td>
                          <td className="px-3 py-2 text-[#6b5d4d]">{run.safe_error ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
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
      ) : integrations.length === 0 ? (
        <p className="py-8 text-center text-sm text-[#6b5d4d]">
          No integration providers found. Run the test-environment migration, then reload.
        </p>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {integrations.map((row) => {
            const busy = savingProvider === row.provider;
            return (
              <Card key={row.provider} className="rounded-2xl border-[#e8dcc8] py-0 shadow-sm">
                <CardHeader className="border-b border-[#e8dcc8] pb-3 pt-4">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base text-[#3d3428]">{row.display_name}</CardTitle>
                    <Badge variant={row.enabled && !row.paused ? "default" : "secondary"}>{statusLabel(row)}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 p-4">
                  <p className="text-sm text-[#6b5d4d]">{INTEGRATION_PROVIDER_DESCRIPTIONS[row.provider]}</p>
                  <dl className="grid gap-1 text-xs text-[#6b5d4d]">
                    <div className="flex justify-between gap-2">
                      <dt>Connection</dt>
                      <dd className="text-right font-medium text-[#3d3428]">Not connected</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Test mode</dt>
                      <dd className="font-medium text-[#3d3428]">On</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt>Health check</dt>
                      <dd className="font-medium text-[#3d3428]">Not implemented</dd>
                    </div>
                  </dl>
                  <p className="text-xs text-[#8a7a65]">{row.connection_label}</p>
                  <div className="flex flex-wrap gap-2">
                    {row.enabled ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-lg border-[#e8dcc8]"
                        disabled={busy}
                        onClick={() => void patchProvider(row.provider, { enabled: false })}
                      >
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        Disable
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        className="rounded-lg bg-[#c9a227] text-white hover:bg-[#b8921f]"
                        disabled={busy}
                        onClick={() => void patchProvider(row.provider, { enabled: true, paused: false })}
                      >
                        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                        Enable
                      </Button>
                    )}
                    {row.enabled ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-lg border-[#e8dcc8]"
                        disabled={busy}
                        onClick={() => void patchProvider(row.provider, { paused: !row.paused })}
                      >
                        {row.paused ? "Resume" : "Pause"}
                      </Button>
                    ) : null}
                  </div>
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
            <p className="px-4 py-8 text-center text-sm text-[#6b5d4d]">
              No integration runs yet. Provider traffic is not connected. Admin enable/pause actions will appear
              here.
            </p>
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
