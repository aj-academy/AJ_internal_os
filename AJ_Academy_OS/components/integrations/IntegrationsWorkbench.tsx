"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ActivityHistoryPanel } from "@/components/integrations/ActivityHistoryPanel";
import { AdvancedSettingsPanel } from "@/components/integrations/AdvancedSettingsPanel";
import { AiProvidersPanel } from "@/components/integrations/AiProvidersPanel";
import { IntegrationCard } from "@/components/integrations/IntegrationCard";
import { IntegrationDrawer } from "@/components/integrations/IntegrationDrawer";
import { ProviderConfigForm } from "@/components/integrations/ProviderConfigForm";
import {
  INTEGRATION_CARD_DEFINITIONS,
  INTEGRATION_CATEGORY_FILTERS,
  INTEGRATION_STATUS_FILTERS,
  cardIsConnected,
  isImplementedProvider,
  providerHasSecrets,
  type GatewayStatus,
  type IntegrationCardId,
  type IntegrationCategory,
  type IntegrationStatusFilter,
  type ProviderConfig,
} from "@/components/integrations/integrationUi";
import type { IntegrationProvider, IntegrationRecord, IntegrationRunRecord } from "@/types/integrations";

type WorkbenchTab = "integrations" | "advanced" | "history";

const TABS: Array<{ id: WorkbenchTab; label: string }> = [
  { id: "integrations", label: "Integrations" },
  { id: "advanced", label: "Advanced Settings" },
  { id: "history", label: "Activity History" },
];

export function IntegrationsWorkbench() {
  const [tab, setTab] = useState<WorkbenchTab>("integrations");
  const [integrations, setIntegrations] = useState<IntegrationRecord[]>([]);
  const [configs, setConfigs] = useState<ProviderConfig[]>([]);
  const [canConfigure, setCanConfigure] = useState(false);
  const [encryptionConfigured, setEncryptionConfigured] = useState(false);
  const [runs, setRuns] = useState<IntegrationRunRecord[]>([]);
  const [gateway, setGateway] = useState<GatewayStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [runsLoading, setRunsLoading] = useState(false);
  const [gatewayLoading, setGatewayLoading] = useState(false);
  const [runsLoaded, setRunsLoaded] = useState(false);
  const [gatewayLoaded, setGatewayLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<IntegrationStatusFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | IntegrationCategory>("all");
  const [openCard, setOpenCard] = useState<IntegrationCardId | null>(null);
  const [drawerDirty, setDrawerDirty] = useState(false);
  const [advancedDirty, setAdvancedDirty] = useState(false);
  const [runFilter, setRunFilter] = useState<"all" | IntegrationProvider>("all");

  const configMap = useMemo(() => new Map(configs.map((row) => [row.config_key, row])), [configs]);
  const integrationMap = useMemo(() => new Map(integrations.map((row) => [row.provider, row])), [integrations]);

  const showMessage = (kind: "error" | "success", text: string) => {
    if (kind === "error") {
      setError(text);
      setSuccess(null);
    } else {
      setSuccess(text);
      setError(null);
    }
  };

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
    setGatewayLoaded(true);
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
    setRunsLoaded(true);
  }, [runFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadIntegrations();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadIntegrations]);

  useEffect(() => {
    if (tab !== "history") return;
    const timer = window.setTimeout(() => {
      void loadRuns();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadRuns, tab]);

  useEffect(() => {
    if (tab !== "advanced" || gatewayLoaded) return;
    const timer = window.setTimeout(() => {
      void loadGateway();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [gatewayLoaded, loadGateway, tab]);

  useEffect(() => {
    if (!drawerDirty && !advancedDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [advancedDirty, drawerDirty]);

  const visibleCards = useMemo(() => {
    const query = search.trim().toLowerCase();
    return INTEGRATION_CARD_DEFINITIONS.filter((card) => {
      if (categoryFilter !== "all" && card.category !== categoryFilter) return false;
      const record = isImplementedProvider(card.id) ? integrationMap.get(card.id) : undefined;
      const connected = card.implemented && cardIsConnected(record);
      if (statusFilter === "connected" && !connected) return false;
      if (statusFilter === "not_connected" && connected) return false;
      if (!query) return true;
      return (
        card.name.toLowerCase().includes(query) ||
        card.description.toLowerCase().includes(query) ||
        card.category.replace("_", " ").includes(query)
      );
    });
  }, [categoryFilter, integrationMap, search, statusFilter]);

  const openDefinition = INTEGRATION_CARD_DEFINITIONS.find((card) => card.id === openCard) ?? null;

  const requestTab = (next: WorkbenchTab) => {
    if (next === tab) return;
    if ((drawerDirty || advancedDirty) && !window.confirm("You have unsaved changes. Leave this section?")) return;
    setDrawerDirty(false);
    setAdvancedDirty(false);
    setOpenCard(null);
    setTab(next);
  };

  return (
    <section className="space-y-5 rounded-[24px] border border-[#e8dcc8] bg-white p-4 shadow-[0_20px_40px_rgba(30,64,175,0.08)] sm:p-6">
      <PageHeader
        kicker="GURU AI"
        title="Integrations"
        description="Connect the services GURU uses. Configuration opens only when you choose an integration."
      />

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Integrations sections">
        {TABS.map((item) => (
          <Button
            key={item.id}
            type="button"
            size="sm"
            variant={tab === item.id ? "default" : "outline"}
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => requestTab(item.id)}
          >
            {item.label}
          </Button>
        ))}
      </div>

      {!encryptionConfigured ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          Set AJ_INTEGRATION_SECRETS_KEY on the server before saving credentials.
        </p>
      ) : null}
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

      {tab === "integrations" ? (
        <div className="space-y-4">
          <div className="space-y-3">
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search integrations"
              aria-label="Search integrations"
            />
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by connection status">
              {INTEGRATION_STATUS_FILTERS.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={statusFilter === item.id ? "default" : "outline"}
                  onClick={() => setStatusFilter(item.id)}
                >
                  {item.label}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by category">
              {INTEGRATION_CATEGORY_FILTERS.map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={categoryFilter === item.id ? "default" : "outline"}
                  onClick={() => setCategoryFilter(item.id)}
                >
                  {item.id === "all" ? "All categories" : item.label}
                </Button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, index) => (
                <div key={index} className="h-[220px] animate-pulse rounded-2xl border border-[#e8dcc8] bg-[#f4efe4]" />
              ))}
            </div>
          ) : visibleCards.length === 0 ? (
            <p className="rounded-xl border border-dashed border-[#e8dcc8] px-4 py-10 text-center text-sm text-[#6b5d4d]">
              No integrations match these filters.
            </p>
          ) : (
            <div className="grid grid-cols-1 items-stretch gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {visibleCards.map((card) => {
                const record = isImplementedProvider(card.id) ? integrationMap.get(card.id) : undefined;
                const configured = isImplementedProvider(card.id) ? providerHasSecrets(card.id, configs) : false;
                return (
                  <IntegrationCard
                    key={card.id}
                    definition={card}
                    record={record}
                    configured={configured}
                    onAction={() => {
                      setDrawerDirty(false);
                      setOpenCard(card.id);
                    }}
                  />
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {tab === "advanced" ? (
        <AdvancedSettingsPanel
          configs={configs}
          integrations={integrations}
          gateway={gateway}
          gatewayLoading={gatewayLoading}
          canConfigure={canConfigure}
          onReload={loadIntegrations}
          onMessage={showMessage}
          onDirtyChange={setAdvancedDirty}
        />
      ) : null}

      {tab === "history" ? (
        <ActivityHistoryPanel
          runs={runs}
          loading={runsLoading || !runsLoaded}
          providerFilter={runFilter}
          onProviderFilterChange={setRunFilter}
        />
      ) : null}

      <IntegrationDrawer
        open={Boolean(openCard)}
        dirty={drawerDirty}
        title={openDefinition?.name ?? "Integration"}
        description={openDefinition?.description ?? "Configure this integration."}
        onOpenChange={(next) => {
          if (!next) {
            setOpenCard(null);
            setDrawerDirty(false);
          }
        }}
      >
        {openCard === "ai" ? (
          <AiProvidersPanel
            configs={configs}
            aiIntegration={integrationMap.get("ai")}
            canConfigure={canConfigure}
            onReload={loadIntegrations}
            onMessage={showMessage}
            onDirtyChange={setDrawerDirty}
          />
        ) : null}
        {openCard && isImplementedProvider(openCard) && openCard !== "ai" ? (
          <ProviderConfigForm
            provider={openCard}
            record={integrationMap.get(openCard)}
            config={configMap.get(openCard)}
            canConfigure={canConfigure}
            onReload={loadIntegrations}
            onMessage={showMessage}
            onDirtyChange={setDrawerDirty}
          />
        ) : null}
        {openCard === "linkedin" || openCard === "social_media" ? (
          <p className="text-sm text-[#6b5d4d]">This integration is planned and is not available to connect yet.</p>
        ) : null}
      </IntegrationDrawer>
    </section>
  );
}
