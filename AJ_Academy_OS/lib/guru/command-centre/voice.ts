import { isAiProviderId } from "@/lib/integrations/ai/catalog";
import { modelSupportsAudioInput, modelSupportsSpeechOutput } from "@/lib/integrations/ai/capabilities";
import { readCachedModels, readModelVerifications } from "@/lib/integrations/ai/config";
import { speakAiText, transcribeAiAudio } from "@/lib/integrations/ai/generate";
import { completeGuruPrompt, getGuruProviderStatus } from "@/lib/guru/command-centre/providers";
import { listProviderConfigs } from "@/lib/integrations/configStore";
import { getCachedGuruRuntimeSecrets, hydrateIntegrationRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";

export type VoiceTranscript = {
  text: string;
  mocked: boolean;
  provider: string;
  language_hint: string | null;
  error?: string | null;
  code?: "silent_audio" | "no_speech" | "transcription_failed" | "live_disabled" | null;
};

export type VoiceSpeech = {
  audio_base64: string | null;
  mime_type: string | null;
  mocked: boolean;
  provider: string;
  text: string;
};

const MAX_AUDIO_BYTES = 2_500_000;

export function decodeAudioPayload(audioBase64: unknown): Buffer | null {
  if (typeof audioBase64 !== "string" || !audioBase64.trim()) return null;
  const raw = audioBase64.includes(",") ? audioBase64.slice(audioBase64.indexOf(",") + 1) : audioBase64;
  try {
    const buffer = Buffer.from(raw, "base64");
    if (!buffer.length || buffer.length > MAX_AUDIO_BYTES) return null;
    return buffer;
  } catch {
    return null;
  }
}

async function assignmentSupportsAudio(providerId: string, model: string): Promise<boolean> {
  if (!isAiProviderId(providerId) || !model) return false;
  const configs = await listProviderConfigs();
  const row = configs.find((item) => item.config_key === providerId);
  const cached = readCachedModels(row?.public_config ?? {}).find((item) => item.id === model);
  const verification = readModelVerifications(row?.public_config ?? {})[model];
  return modelSupportsAudioInput(cached, verification);
}

async function assignmentSupportsSpeech(providerId: string, model: string): Promise<boolean> {
  if (!isAiProviderId(providerId) || !model) return false;
  const configs = await listProviderConfigs();
  const row = configs.find((item) => item.config_key === providerId);
  const cached = readCachedModels(row?.public_config ?? {}).find((item) => item.id === model);
  const verification = readModelVerifications(row?.public_config ?? {})[model];
  return modelSupportsSpeechOutput(cached, verification);
}

export async function transcribeVoice(input: {
  audioBase64: unknown;
  mimeType?: unknown;
  browserTranscript?: unknown;
  languageHint?: unknown;
}): Promise<VoiceTranscript> {
  await hydrateIntegrationRuntimeSecrets();
  const browserTranscript = typeof input.browserTranscript === "string" ? input.browserTranscript.trim() : "";
  const languageHint = typeof input.languageHint === "string" ? input.languageHint : null;
  const audio = decodeAudioPayload(input.audioBase64);
  const mimeType = typeof input.mimeType === "string" ? input.mimeType : "audio/webm";
  const status = getGuruProviderStatus();
  const runtime = getCachedGuruRuntimeSecrets();
  const assignment = runtime.transcription;

  if (status.live_calls_enabled && audio && isAiProviderId(assignment.provider)) {
    const provider = runtime.providers[assignment.provider];
    const model = assignment.model || provider.model;
    if (provider.ready && (await assignmentSupportsAudio(assignment.provider, model))) {
      try {
        const text = await transcribeAiAudio({
          provider: assignment.provider,
          apiKey: provider.key,
          baseUrl: provider.baseUrl,
          model,
          audio,
          mimeType,
          timeoutMs: runtime.cost.request_timeout_ms,
        });
        return { text, mocked: false, provider: assignment.provider, language_hint: languageHint };
      } catch {
        if (browserTranscript) {
          return { text: browserTranscript, mocked: true, provider: "browser", language_hint: languageHint };
        }
        return {
          text: "Mock result: transcription failed. Edit the text and send it as a command.",
          mocked: true,
          provider: "mock",
          language_hint: languageHint,
        };
      }
    }
  }

  if (browserTranscript) {
    return { text: browserTranscript, mocked: true, provider: "browser", language_hint: languageHint };
  }
  if (audio && audio.length < 800) {
    return {
      text: "",
      mocked: true,
      provider: "mock",
      language_hint: languageHint,
      error: "The recording was silent. Speak closer to the microphone, then try again.",
      code: "silent_audio",
    };
  }
  if (audio && !status.live_calls_enabled) {
    return {
      text: "",
      mocked: true,
      provider: "mock",
      language_hint: languageHint,
      error: "Browser speech recognition did not capture text, and live transcription is currently disabled.",
      code: "live_disabled",
    };
  }
  if (audio) {
    return {
      text: "",
      mocked: true,
      provider: "mock",
      language_hint: languageHint,
      error: "Transcription failed. The assigned model is not verified for audio, or the provider did not return text.",
      code: "transcription_failed",
    };
  }
  return {
    text: "",
    mocked: true,
    provider: "mock",
    language_hint: languageHint,
    error: "No speech was recognised. You can type or edit the message.",
    code: "no_speech",
  };
}

export async function speakVoice(text: string): Promise<VoiceSpeech> {
  await hydrateIntegrationRuntimeSecrets();
  const status = getGuruProviderStatus();
  const runtime = getCachedGuruRuntimeSecrets();
  const clean = text.trim().slice(0, 2000);
  if (!clean) return { audio_base64: null, mime_type: null, mocked: true, provider: "mock", text: "" };

  const assignment = runtime.speech;
  if (status.live_calls_enabled && isAiProviderId(assignment.provider)) {
    const provider = runtime.providers[assignment.provider];
    const model = assignment.model || provider.model;
    if (provider.ready && (await assignmentSupportsSpeech(assignment.provider, model))) {
      try {
        const spoken = await speakAiText({
          provider: assignment.provider,
          apiKey: provider.key,
          baseUrl: provider.baseUrl,
          model,
          text: clean,
          timeoutMs: runtime.cost.request_timeout_ms,
        });
        return {
          audio_base64: spoken.audio.toString("base64"),
          mime_type: spoken.mimeType,
          mocked: false,
          provider: assignment.provider,
          text: clean,
        };
      } catch {
        // Fall through to browser speech. Do not switch to another paid provider.
      }
    }
  }

  await completeGuruPrompt("noop", "noop");
  return { audio_base64: null, mime_type: null, mocked: true, provider: "browser", text: clean };
}
