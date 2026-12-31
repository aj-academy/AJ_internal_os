import { listProviderConfigs, readProviderSecrets } from "@/lib/integrations/configStore";
import type { N8nWorkflowMapping } from "@/lib/integrations/configCatalog";

export type GuruRuntimeSecrets = {
  openaiKey: string;
  grokKey: string;
  openaiModel: string;
  grokModel: string;
  defaultProvider: "openai" | "grok" | "mock";
};

export type N8nRuntimeConfig = {
  baseUrl: string;
  callbackPath: string;
  workflows: N8nWorkflowMapping[];
};

let guruCache: GuruRuntimeSecrets | null = null;
let n8nSigningSecret = "";
let n8nRuntime: N8nRuntimeConfig = {
  baseUrl: "",
  callbackPath: "/api/v1/integrations/n8n/callback",
  workflows: [],
};

function readEnv(name: string): string {
  return (process.env[name] || "").trim();
}

export async function hydrateIntegrationRuntimeSecrets(): Promise<void> {
  try {
    const configs = await listProviderConfigs();
    const openai = configs.find((row) => row.config_key === "openai");
    const grok = configs.find((row) => row.config_key === "grok");
    const ai = configs.find((row) => row.config_key === "ai");
    const openaiSecrets = await readProviderSecrets("openai");
    const grokSecrets = await readProviderSecrets("grok");
    const n8n = configs.find((row) => row.config_key === "n8n");
    const n8nSecrets = await readProviderSecrets("n8n");
    const selected = typeof ai?.public_config.default_provider === "string" ? ai.public_config.default_provider : "mock";
    const workflows = Array.isArray(n8n?.public_config.workflows)
      ? (n8n.public_config.workflows as N8nWorkflowMapping[])
      : [];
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
    };
    guruCache = {
      openaiKey: openaiSecrets.api_key || readEnv("OPENAI_API_KEY"),
      grokKey: grokSecrets.api_key || readEnv("GROK_API_KEY") || readEnv("XAI_API_KEY"),
      openaiModel:
        (typeof openai?.public_config.model === "string" && openai.public_config.model) ||
        readEnv("OPENAI_MODEL") ||
        "gpt-4o-mini",
      grokModel:
        (typeof grok?.public_config.model === "string" && grok.public_config.model) ||
        readEnv("GROK_MODEL") ||
        "grok-2-latest",
      defaultProvider: selected === "openai" || selected === "grok" ? selected : "mock",
    };
    n8nSigningSecret = n8nSecrets.signing_secret || "";
  } catch {
    guruCache = {
      openaiKey: readEnv("OPENAI_API_KEY"),
      grokKey: readEnv("GROK_API_KEY") || readEnv("XAI_API_KEY"),
      openaiModel: readEnv("OPENAI_MODEL") || "gpt-4o-mini",
      grokModel: readEnv("GROK_MODEL") || "grok-2-latest",
      defaultProvider: "mock",
    };
    n8nSigningSecret = "";
    n8nRuntime = {
      baseUrl: "",
      callbackPath: "/api/v1/integrations/n8n/callback",
      workflows: [],
    };
  }
}

export function getCachedGuruRuntimeSecrets(): GuruRuntimeSecrets {
  return (
    guruCache ?? {
      openaiKey: readEnv("OPENAI_API_KEY"),
      grokKey: readEnv("GROK_API_KEY") || readEnv("XAI_API_KEY"),
      openaiModel: readEnv("OPENAI_MODEL") || "gpt-4o-mini",
      grokModel: readEnv("GROK_MODEL") || "grok-2-latest",
      defaultProvider: "mock",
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
  };
}
