import { AI_PROVIDER_IDS, type AiProviderDefinition, type AiProviderId, type ModelCapabilities } from "./types";

export const AI_PROVIDER_DEFINITIONS: Record<AiProviderId, AiProviderDefinition> = {
  openai: {
    id: "openai",
    label: "OpenAI",
    family: "openai",
    auth: "bearer",
    defaultBaseUrl: "https://api.openai.com/v1",
    modelsPath: "/models",
    allowCustomBaseUrl: false,
    supportsModelList: true,
    envKeys: ["OPENAI_API_KEY"],
  },
  grok: {
    id: "grok",
    label: "Grok / xAI",
    family: "openai",
    auth: "bearer",
    defaultBaseUrl: "https://api.x.ai/v1",
    modelsPath: "/models",
    allowCustomBaseUrl: false,
    supportsModelList: true,
    envKeys: ["GROK_API_KEY", "XAI_API_KEY"],
  },
  gemini: {
    id: "gemini",
    label: "Google Gemini",
    family: "gemini",
    auth: "gemini",
    defaultBaseUrl: "https://generativelanguage.googleapis.com/v1beta",
    modelsPath: "/models",
    allowCustomBaseUrl: false,
    supportsModelList: true,
    envKeys: ["GEMINI_API_KEY", "GOOGLE_API_KEY"],
  },
  groq: {
    id: "groq",
    label: "Groq",
    family: "openai",
    auth: "bearer",
    defaultBaseUrl: "https://api.groq.com/openai/v1",
    modelsPath: "/models",
    allowCustomBaseUrl: false,
    supportsModelList: true,
    envKeys: ["GROQ_API_KEY"],
  },
  openrouter: {
    id: "openrouter",
    label: "OpenRouter",
    family: "openai",
    auth: "bearer",
    defaultBaseUrl: "https://openrouter.ai/api/v1",
    modelsPath: "/models",
    allowCustomBaseUrl: false,
    supportsModelList: true,
    envKeys: ["OPENROUTER_API_KEY"],
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic / Claude",
    family: "anthropic",
    auth: "anthropic",
    defaultBaseUrl: "https://api.anthropic.com/v1",
    modelsPath: "/models",
    allowCustomBaseUrl: false,
    supportsModelList: true,
    envKeys: ["ANTHROPIC_API_KEY"],
  },
  deepseek: {
    id: "deepseek",
    label: "DeepSeek",
    family: "openai",
    auth: "bearer",
    defaultBaseUrl: "https://api.deepseek.com",
    modelsPath: "/models",
    allowCustomBaseUrl: false,
    supportsModelList: true,
    envKeys: ["DEEPSEEK_API_KEY"],
  },
  mistral: {
    id: "mistral",
    label: "Mistral AI",
    family: "openai",
    auth: "bearer",
    defaultBaseUrl: "https://api.mistral.ai/v1",
    modelsPath: "/models",
    allowCustomBaseUrl: false,
    supportsModelList: true,
    envKeys: ["MISTRAL_API_KEY"],
  },
  nvidia: {
    id: "nvidia",
    label: "NVIDIA NIM",
    family: "openai",
    auth: "bearer",
    defaultBaseUrl: "https://integrate.api.nvidia.com/v1",
    modelsPath: "/models",
    allowCustomBaseUrl: false,
    supportsModelList: true,
    envKeys: ["NVIDIA_API_KEY", "NIM_API_KEY"],
  },
  custom: {
    id: "custom",
    label: "Custom OpenAI-compatible API",
    family: "openai",
    auth: "bearer",
    defaultBaseUrl: "",
    modelsPath: "/models",
    allowCustomBaseUrl: true,
    supportsModelList: true,
    envKeys: ["CUSTOM_AI_API_KEY"],
  },
};

export const AI_PROVIDER_LABELS: Record<AiProviderId, string> = Object.fromEntries(
  AI_PROVIDER_IDS.map((id) => [id, AI_PROVIDER_DEFINITIONS[id].label]),
) as Record<AiProviderId, string>;

export const DEFAULT_AI_COST_CONTROLS = {
  max_output_tokens: 800,
  request_timeout_ms: 20000,
  per_user_rate_limit: 20,
  daily_usage_limit: 200,
  monthly_usage_limit: 2000,
} as const;

export function isAiProviderId(value: unknown): value is AiProviderId {
  return typeof value === "string" && (AI_PROVIDER_IDS as readonly string[]).includes(value);
}

export function unverifiedCapabilities(): ModelCapabilities {
  return {
    text_generation: "unverified",
    multilingual_conversation: "unverified",
    audio_input: "unverified",
    speech_to_text: "unverified",
    text_to_speech: "unverified",
    image_document_understanding: "unverified",
    structured_json: "unverified",
    tool_calling: "unverified",
    context_window: null,
  };
}

export function normalizeModelId(value: string): string {
  return value.trim().replace(/^models\//, "");
}

export function isSafeModelId(value: string): boolean {
  return /^[A-Za-z0-9._:\/-]{1,160}$/.test(value);
}
