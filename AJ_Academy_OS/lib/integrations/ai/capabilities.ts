import { unverifiedCapabilities } from "./catalog";
import type { DiscoveredModel, ModelCapabilities, ModelVerification } from "./types";

function flagFromBoolean(value: boolean | undefined): ModelCapabilities[keyof Omit<ModelCapabilities, "context_window">] {
  if (value === true) return "supported";
  if (value === false) return "unsupported";
  return "unverified";
}

function includesAny(values: unknown, needles: string[]): boolean | undefined {
  if (!Array.isArray(values)) return undefined;
  const haystack = values.filter((item): item is string => typeof item === "string").map((item) => item.toLowerCase());
  if (!haystack.length) return undefined;
  return needles.some((needle) => haystack.includes(needle));
}

export function capabilitiesFromProviderMetadata(raw: Record<string, unknown>): ModelCapabilities {
  const capabilities = unverifiedCapabilities();
  const methods = raw.supportedGenerationMethods ?? raw.supported_generation_methods;
  const architecture = raw.architecture && typeof raw.architecture === "object" ? (raw.architecture as Record<string, unknown>) : {};
  const inputModalities = architecture.input_modalities ?? raw.input_modalities;
  const outputModalities = architecture.output_modalities ?? raw.output_modalities;
  const supportedParameters = raw.supported_parameters ?? raw.supportedParameters;

  const text = includesAny(methods, ["generatecontent", "generate_content"]) ?? includesAny(outputModalities, ["text"]);
  if (text !== undefined) capabilities.text_generation = flagFromBoolean(text);
  if (includesAny(inputModalities, ["text"]) === true) capabilities.multilingual_conversation = "unverified";

  const audioIn = includesAny(inputModalities, ["audio"]);
  if (audioIn !== undefined) {
    capabilities.audio_input = flagFromBoolean(audioIn);
    capabilities.speech_to_text = flagFromBoolean(audioIn);
  }
  const audioOut = includesAny(outputModalities, ["audio"]);
  if (audioOut !== undefined) capabilities.text_to_speech = flagFromBoolean(audioOut);

  const vision = includesAny(inputModalities, ["image", "file", "document"]);
  if (vision !== undefined) capabilities.image_document_understanding = flagFromBoolean(vision);

  const json = includesAny(supportedParameters, ["response_format", "json_object", "structured_outputs"]);
  if (json !== undefined) capabilities.structured_json = flagFromBoolean(json);
  const tools = includesAny(supportedParameters, ["tools", "tool_choice", "functions"]);
  if (tools !== undefined) capabilities.tool_calling = flagFromBoolean(tools);

  const context =
    typeof raw.inputTokenLimit === "number"
      ? raw.inputTokenLimit
      : typeof raw.context_length === "number"
        ? raw.context_length
        : typeof raw.context_window === "number"
          ? raw.context_window
          : null;
  capabilities.context_window = context && context > 0 ? context : null;

  if (capabilities.text_generation === "unverified" && includesAny(methods, ["generatecontent", "generate_content"]) === true) {
    capabilities.text_generation = "supported";
  }
  return capabilities;
}

export function isDeprecatedModel(raw: Record<string, unknown>, name: string): boolean {
  if (raw.deprecated === true) return true;
  if (typeof raw.expiration_date === "string" && raw.expiration_date) {
    const expires = Date.parse(raw.expiration_date);
    if (Number.isFinite(expires) && expires < Date.now()) return true;
  }
  return /deprecated/i.test(name);
}

export function applyVerification(model: DiscoveredModel, verification: ModelVerification | undefined): DiscoveredModel {
  if (!verification) return model;
  const capabilities = { ...model.capabilities };
  if (verification.text_generation === true) capabilities.text_generation = "supported";
  if (verification.audio_transcription === true) {
    capabilities.audio_input = "supported";
    capabilities.speech_to_text = "supported";
  }
  if (verification.voice_output === true) capabilities.text_to_speech = "supported";
  return {
    ...model,
    tested: Boolean(verification.accessible || verification.text_generation || verification.audio_transcription || verification.voice_output),
    capabilities,
  };
}

export function modelSupportsAudioInput(
  model: DiscoveredModel | undefined,
  verification: ModelVerification | undefined,
  modelId?: string,
): boolean {
  if (verification?.audio_transcription === true) return true;
  if (verification?.audio_transcription === false) return false;
  if (model?.capabilities.audio_input === "supported" || model?.capabilities.speech_to_text === "supported") return true;
  const id = (modelId || model?.id || "").toLowerCase();
  return /gemini/.test(id) ? /flash|pro|audio|live|transcribe|native/.test(id) && !/embed|imagen|tts/.test(id) : false;
}

export function modelSupportsSpeechOutput(model: DiscoveredModel | undefined, verification: ModelVerification | undefined): boolean {
  if (verification?.voice_output === true) return true;
  return model?.capabilities.text_to_speech === "supported";
}
