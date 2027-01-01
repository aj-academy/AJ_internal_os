import { createAdminClient } from "@/lib/supabase/admin";
import { AI_PROVIDER_DEFINITIONS, isAiProviderId } from "@/lib/integrations/ai/catalog";
import { providerEnabled, readAssignment, readCostControls } from "@/lib/integrations/ai/config";
import type { AiAssignment, AiCostControls, AiProviderId } from "@/lib/integrations/ai/types";
import { AI_PROVIDER_IDS } from "@/lib/integrations/ai/types";
import { isIntegrationConfigMemoryEnabled, listProviderConfigs, readProviderSecrets } from "@/lib/integrations/configStore";
import type { N8nWorkflowMapping } from "@/lib/integrations/configCatalog";

export type AiRuntimeProvider = {
  id: AiProviderId;
  key: string;
  model: string;
  baseUrl: string;
  ready: boolean;
  enabled: boolean;
};

export type GuruRuntimeSecrets = {
  openaiKey: string;
  grokKey: string;
  geminiKey: string;
  openaiModel: string;
  grokModel: string;
  geminiModel: string;
  defaultProvider: AiProviderId | "mock";
  aiEnabled: boolean;
  openaiReady: boolean;
  grokReady: boolean;
  geminiReady: boolean;
  providers: Record<AiProviderId, AiRuntimeProvider>;
  conversation: AiAssignment;
  intent: AiAssignment;
  transcription: AiAssignment;
  speech: AiAssignment;
  fallback: AiAssignment | null;
  cost: AiCostControls;
  liveAiPilotEnabled: boolean;
  vocabularyOverride: unknown;
};

export type N8nRuntimeConfig = {
  baseUrl: string;
  callbackPath: string;
  workflows: N8nWorkflowMapping[];
  allowedActions: string[];
  enabled: boolean;
  ready: boolean;
};

let guruCache: GuruRuntimeSecrets | null = null;
let n8nSigningSecret = "";
let testAiFlags: { enabled: boolean; paused: boolean } | null = null;
let n8nRuntime: N8nRuntimeConfig = {
  baseUrl: "",
  callbackPath: "/api/v1/integrations/n8n/callback",
  workflows: [],
  allowedActions: [],
  enabled: false,
  ready: false,
};

function readEnv(name: string): string {
  return (process.env[name] || "").trim();
}

function envKey(provider: AiProviderId): string {
  for (const name of AI_PROVIDER_DEFINITIONS[provider].envKeys) {
    const value = readEnv(name);
    if (value) return value;
  }
  return "";
}

function providerReady(status: string | undefined, hasSecrets: boolean, enabled: boolean): boolean {
  if (!hasSecrets || !enabled) return false;
  return status !== "connection_failed" && status !== "not_configured";
}

function emptyProviders(): Record<AiProviderId, AiRuntimeProvider> {
  return Object.fromEntries(
    AI_PROVIDER_IDS.map((id) => [
      id,
      {
        id,
        key: envKey(id),
        model: "",
        baseUrl: AI_PROVIDER_DEFINITIONS[id].defaultBaseUrl,
        ready: false,
        enabled: true,
      },
    ]),
  ) as Record<AiProviderId, AiRuntimeProvider>;
}

export function setAiIntegrationFlagsForTests(flags: { enabled: boolean; paused: boolean } | null) {
  testAiFlags = flags;
}

async function readIntegrationFlags(): Promise<Record<string, { enabled: boolean; paused: boolean }>> {
  if (isIntegrationConfigMemoryEnabled()) {
    return {
      ai: testAiFlags ?? { enabled: true, paused: false },
      n8n: { enabled: true, paused: false },
    };
  }
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from("aj_integrations").select("provider,enabled,paused").eq("brand", "aj");
    if (error || !data) return {};
    const flags: Record<string, { enabled: boolean; paused: boolean }> = {};
    for (const row of data) {
      flags[String(row.provider)] = { enabled: Boolean(row.enabled), paused: Boolean(row.paused) };
    }
    return flags;
  } catch {
    return {};
  }
}

function assignmentOrDefault(value: unknown, provider: AiAssignment["provider"], model: string, browser = false): AiAssignment {
  const parsed = readAssignment(value, provider);
  if (parsed.provider === "mock" && !parsed.model && provider !== "mock") {
    return { provider, model };
  }
  if (browser && parsed.provider === "mock" && !parsed.model) return { provider: "browser", model: "" };
  return parsed;
}

export async function hydrateIntegrationRuntimeSecrets(): Promise<void> {
  try {
    const configs = await listProviderConfigs();
    const flags = await readIntegrationFlags();
    const ai = configs.find((row) => row.config_key === "ai");
    const n8n = configs.find((row) => row.config_key === "n8n");
    const n8nSecrets = await readProviderSecrets("n8n");
    const providers = emptyProviders();
    for (const id of AI_PROVIDER_IDS) {
      const row = configs.find((item) => item.config_key === id);
      const secrets = await readProviderSecrets(id);
      const definition = AI_PROVIDER_DEFINITIONS[id];
      const baseUrl =
        id === "custom" && typeof row?.public_config.base_url === "string" && row.public_config.base_url
          ? row.public_config.base_url
          : definition.defaultBaseUrl;
      const key = secrets.api_key || envKey(id);
      const enabled = providerEnabled(row?.public_config ?? {});
      providers[id] = {
        id,
        key,
        model: typeof row?.public_config.model === "string" ? row.public_config.model : "",
        baseUrl,
        ready: providerReady(row?.connection_status, Boolean(key), enabled),
        enabled,
      };
    }
    const selectedRaw = typeof ai?.public_config.default_provider === "string" ? ai.public_config.default_provider : "mock";
    const selected = isAiProviderId(selectedRaw) ? selectedRaw : "mock";
    const selectedModel = selected === "mock" ? "" : providers[selected].model;
    const workflows = Array.isArray(n8n?.public_config.workflows)
      ? (n8n.public_config.workflows as N8nWorkflowMapping[])
      : [];
    const allowed = Array.isArray(n8n?.public_config.allowed_actions)
      ? (n8n.public_config.allowed_actions as unknown[]).filter((item): item is string => typeof item === "string")
      : workflows.map((item) => item.key);
    n8nRuntime = {
      baseUrl: typeof n8n?.public_config.base_url === "string" ? n8n.public_config.base_url : "",
      callbackPath:
        typeof n8n?.public_config.callback_path === "string"
          ? n8n.public_config.callback_path
          : "/api/v1/integrations/n8n/callback",
      workflows: workflows
        .filter((item) => item && typeof item.key === "string")
        .map((item) => ({
          key: item.key,
          name: typeof item.name === "string" ? item.name : item.key,
          webhook_url: typeof item.webhook_url === "string" ? item.webhook_url : "",
        })),
      allowedActions: allowed,
      enabled: Boolean(flags.n8n?.enabled) && !flags.n8n?.paused,
      ready: Boolean(n8n?.public_config.base_url) && n8n?.connection_status !== "connection_failed",
    };
    const fallbackParsed = readAssignment(ai?.public_config.fallback, "mock");
    guruCache = {
      openaiKey: providers.openai.key,
      grokKey: providers.grok.key,
      geminiKey: providers.gemini.key,
      openaiModel: providers.openai.model || readEnv("OPENAI_MODEL"),
      grokModel: providers.grok.model || readEnv("GROK_MODEL"),
      geminiModel: providers.gemini.model || readEnv("GEMINI_MODEL"),
      defaultProvider: selected,
      aiEnabled: flags.ai ? flags.ai.enabled && !flags.ai.paused : isIntegrationConfigMemoryEnabled(),
      openaiReady: providers.openai.ready,
      grokReady: providers.grok.ready,
      geminiReady: providers.gemini.ready,
      providers,
      conversation: assignmentOrDefault(ai?.public_config.conversation, selected, selectedModel),
      intent: assignmentOrDefault(ai?.public_config.intent, selected, selectedModel),
      transcription: assignmentOrDefault(ai?.public_config.transcription, selected, selectedModel, true),
      speech: assignmentOrDefault(ai?.public_config.speech, selected === "openai" ? "openai" : "browser", "", true),
      fallback: fallbackParsed.provider === "mock" && !fallbackParsed.model ? null : fallbackParsed,
      cost: readCostControls(ai?.public_config ?? {}),
      liveAiPilotEnabled: ai?.public_config.live_ai_pilot_enabled === true || ai?.public_config.live_ai_pilot_enabled === "true",
      vocabularyOverride: ai?.public_config.guru_vocabulary ?? null,
    };
    n8nSigningSecret = n8nSecrets.signing_secret || "";
  } catch {
    const providers = emptyProviders();
    guruCache = {
      openaiKey: providers.openai.key,
      grokKey: providers.grok.key,
      geminiKey: providers.gemini.key,
      openaiModel: readEnv("OPENAI_MODEL"),
      grokModel: readEnv("GROK_MODEL"),
      geminiModel: readEnv("GEMINI_MODEL"),
      defaultProvider: "mock",
      aiEnabled: false,
      openaiReady: false,
      grokReady: false,
      geminiReady: false,
      providers,
      conversation: { provider: "mock", model: "" },
      intent: { provider: "mock", model: "" },
      transcription: { provider: "browser", model: "" },
      speech: { provider: "browser", model: "" },
      fallback: null,
      cost: readCostControls({}),
      liveAiPilotEnabled: false,
      vocabularyOverride: null,
    };
    n8nSigningSecret = "";
    n8nRuntime = {
      baseUrl: "",
      callbackPath: "/api/v1/integrations/n8n/callback",
      workflows: [],
      allowedActions: [],
      enabled: false,
      ready: false,
    };
  }
}

export function getCachedGuruRuntimeSecrets(): GuruRuntimeSecrets {
  if (guruCache) return guruCache;
  const providers = emptyProviders();
  return {
    openaiKey: providers.openai.key,
    grokKey: providers.grok.key,
    geminiKey: providers.gemini.key,
    openaiModel: readEnv("OPENAI_MODEL"),
    grokModel: readEnv("GROK_MODEL"),
    geminiModel: readEnv("GEMINI_MODEL"),
    defaultProvider: "mock",
    aiEnabled: false,
    openaiReady: Boolean(providers.openai.key),
    grokReady: Boolean(providers.grok.key),
    geminiReady: Boolean(providers.gemini.key),
    providers,
    conversation: { provider: "mock", model: "" },
    intent: { provider: "mock", model: "" },
    transcription: { provider: "browser", model: "" },
    speech: { provider: "browser", model: "" },
    fallback: null,
    cost: readCostControls({}),
    liveAiPilotEnabled: false,
    vocabularyOverride: null,
  };
}

export function getCachedN8nSigningSecret(): string {
  return n8nSigningSecret || readEnv("AJ_INTEGRATION_HMAC_SECRET");
}

export function getCachedN8nRuntimeConfig(): N8nRuntimeConfig {
  return n8nRuntime;
}

export function resetIntegrationRuntimeSecretsForTests() {
  guruCache = null;
  n8nSigningSecret = "";
  testAiFlags = null;
  n8nRuntime = {
    baseUrl: "",
    callbackPath: "/api/v1/integrations/n8n/callback",
    workflows: [],
    allowedActions: [],
    enabled: false,
    ready: false,
  };
}
