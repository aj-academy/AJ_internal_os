import { createAdminClient } from "@/lib/supabase/admin";
import { isIntegrationConfigMemoryEnabled, listProviderConfigs, readProviderSecrets } from "@/lib/integrations/configStore";
import type { N8nWorkflowMapping } from "@/lib/integrations/configCatalog";

export type GuruRuntimeSecrets = {
  openaiKey: string;
  grokKey: string;
  geminiKey: string;
  openaiModel: string;
  grokModel: string;
  geminiModel: string;
  defaultProvider: "openai" | "grok" | "gemini" | "mock";
  aiEnabled: boolean;
  openaiReady: boolean;
  grokReady: boolean;
  geminiReady: boolean;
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

function providerReady(status: string | undefined, hasSecrets: boolean): boolean {
  if (!hasSecrets) return false;
  return status !== "connection_failed" && status !== "not_configured";
}

async function readIntegrationFlags(): Promise<Record<string, { enabled: boolean; paused: boolean }>> {
  if (isIntegrationConfigMemoryEnabled()) {
    return {
      ai: { enabled: true, paused: false },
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

export async function hydrateIntegrationRuntimeSecrets(): Promise<void> {
  try {
    const configs = await listProviderConfigs();
    const flags = await readIntegrationFlags();
    const openai = configs.find((row) => row.config_key === "openai");
    const grok = configs.find((row) => row.config_key === "grok");
    const gemini = configs.find((row) => row.config_key === "gemini");
    const ai = configs.find((row) => row.config_key === "ai");
    const openaiSecrets = await readProviderSecrets("openai");
    const grokSecrets = await readProviderSecrets("grok");
    const geminiSecrets = await readProviderSecrets("gemini");
    const n8n = configs.find((row) => row.config_key === "n8n");
    const n8nSecrets = await readProviderSecrets("n8n");
    const selected = typeof ai?.public_config.default_provider === "string" ? ai.public_config.default_provider : "mock";
    const workflows = Array.isArray(n8n?.public_config.workflows)
      ? (n8n.public_config.workflows as N8nWorkflowMapping[])
      : [];
    const allowed = Array.isArray(n8n?.public_config.allowed_actions)
      ? (n8n.public_config.allowed_actions as unknown[]).filter((item): item is string => typeof item === "string")
      : workflows.map((item) => item.key);
    const openaiKey = openaiSecrets.api_key || readEnv("OPENAI_API_KEY");
    const grokKey = grokSecrets.api_key || readEnv("GROK_API_KEY") || readEnv("XAI_API_KEY");
    const geminiKey = geminiSecrets.api_key || readEnv("GEMINI_API_KEY") || readEnv("GOOGLE_API_KEY");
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
    guruCache = {
      openaiKey,
      grokKey,
      geminiKey,
      openaiModel:
        (typeof openai?.public_config.model === "string" && openai.public_config.model) ||
        readEnv("OPENAI_MODEL") ||
        "gpt-4o-mini",
      grokModel:
        (typeof grok?.public_config.model === "string" && grok.public_config.model) ||
        readEnv("GROK_MODEL") ||
        "grok-2-latest",
      geminiModel:
        (typeof gemini?.public_config.model === "string" && gemini.public_config.model) ||
        readEnv("GEMINI_MODEL") ||
        "gemini-2.0-flash",
      defaultProvider: selected === "openai" || selected === "grok" || selected === "gemini" ? selected : "mock",
      aiEnabled: flags.ai ? flags.ai.enabled && !flags.ai.paused : isIntegrationConfigMemoryEnabled(),
      openaiReady: providerReady(openai?.connection_status, Boolean(openaiKey)),
      grokReady: providerReady(grok?.connection_status, Boolean(grokKey)),
      geminiReady: providerReady(gemini?.connection_status, Boolean(geminiKey)),
    };
    n8nSigningSecret = n8nSecrets.signing_secret || "";
  } catch {
    guruCache = {
      openaiKey: readEnv("OPENAI_API_KEY"),
      grokKey: readEnv("GROK_API_KEY") || readEnv("XAI_API_KEY"),
      geminiKey: readEnv("GEMINI_API_KEY") || readEnv("GOOGLE_API_KEY"),
      openaiModel: readEnv("OPENAI_MODEL") || "gpt-4o-mini",
      grokModel: readEnv("GROK_MODEL") || "grok-2-latest",
      geminiModel: readEnv("GEMINI_MODEL") || "gemini-2.0-flash",
      defaultProvider: "mock",
      aiEnabled: false,
      openaiReady: false,
      grokReady: false,
      geminiReady: false,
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
  return (
    guruCache ?? {
      openaiKey: readEnv("OPENAI_API_KEY"),
      grokKey: readEnv("GROK_API_KEY") || readEnv("XAI_API_KEY"),
      geminiKey: readEnv("GEMINI_API_KEY") || readEnv("GOOGLE_API_KEY"),
      openaiModel: readEnv("OPENAI_MODEL") || "gpt-4o-mini",
      grokModel: readEnv("GROK_MODEL") || "grok-2-latest",
      geminiModel: readEnv("GEMINI_MODEL") || "gemini-2.0-flash",
      defaultProvider: "mock",
      aiEnabled: false,
      openaiReady: Boolean(readEnv("OPENAI_API_KEY")),
      grokReady: Boolean(readEnv("GROK_API_KEY") || readEnv("XAI_API_KEY")),
      geminiReady: Boolean(readEnv("GEMINI_API_KEY") || readEnv("GOOGLE_API_KEY")),
    }
  );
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
  n8nRuntime = {
    baseUrl: "",
    callbackPath: "/api/v1/integrations/n8n/callback",
    workflows: [],
    allowedActions: [],
    enabled: false,
    ready: false,
  };
}
