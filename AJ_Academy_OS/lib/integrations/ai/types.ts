export const AI_PROVIDER_IDS = [
  "openai",
  "grok",
  "gemini",
  "groq",
  "openrouter",
  "anthropic",
  "deepseek",
  "mistral",
  "nvidia",
  "custom",
] as const;

export type AiProviderId = (typeof AI_PROVIDER_IDS)[number];

export type AiAuthStyle = "bearer" | "gemini" | "anthropic";
export type AiApiFamily = "openai" | "gemini" | "anthropic";

export type CapabilityFlag = "supported" | "unsupported" | "unverified";

export type ModelCapabilities = {
  text_generation: CapabilityFlag;
  multilingual_conversation: CapabilityFlag;
  audio_input: CapabilityFlag;
  speech_to_text: CapabilityFlag;
  text_to_speech: CapabilityFlag;
  image_document_understanding: CapabilityFlag;
  structured_json: CapabilityFlag;
  tool_calling: CapabilityFlag;
  context_window: number | null;
};

export type DiscoveredModel = {
  id: string;
  name: string;
  listed: boolean;
  tested: boolean;
  deprecated: boolean;
  capabilities: ModelCapabilities;
};

export type ModelVerification = {
  accessible?: boolean;
  text_generation?: boolean;
  audio_transcription?: boolean;
  voice_output?: boolean;
  tested_at?: string;
};

export type AiAssignment = {
  provider: AiProviderId | "mock" | "browser";
  model: string;
};

export type AiCostControls = {
  max_output_tokens: number;
  request_timeout_ms: number;
  per_user_rate_limit: number;
  daily_usage_limit: number;
  monthly_usage_limit: number;
};

export type AiConnectionStage =
  | "api_key_valid"
  | "model_list_retrieved"
  | "selected_model_accessible"
  | "text_generation_verified"
  | "audio_transcription_verified"
  | "voice_output_verified";

export type AiConnectionStageResult = {
  stage: AiConnectionStage;
  ok: boolean;
  skipped: boolean;
  message: string;
};

export type AiProviderDefinition = {
  id: AiProviderId;
  label: string;
  family: AiApiFamily;
  auth: AiAuthStyle;
  defaultBaseUrl: string;
  modelsPath: string;
  allowCustomBaseUrl: boolean;
  supportsModelList: boolean;
  envKeys: string[];
};
