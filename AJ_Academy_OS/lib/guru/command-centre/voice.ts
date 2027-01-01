import { isAiProviderId } from "@/lib/integrations/ai/catalog";
import { modelSupportsAudioInput, modelSupportsSpeechOutput } from "@/lib/integrations/ai/capabilities";
import { readCachedModels, readModelVerifications } from "@/lib/integrations/ai/config";
import { pickPreferredGeminiTranscriptionModel } from "@/lib/integrations/ai/models";
import { speakAiText, transcribeAiAudio } from "@/lib/integrations/ai/generate";
import { completeGuruPrompt, getGuruProviderStatus } from "@/lib/guru/command-centre/providers";
import { liveAiBlockReason, transcriptionBlockedMessage } from "@/lib/integrations/ai/activation";
import { listProviderConfigs } from "@/lib/integrations/configStore";
import { getCachedGuruRuntimeSecrets, hydrateIntegrationRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import { assertAiUsageAllowed, recordAiUsage } from "@/lib/integrations/ai/usage";

export type VoiceTranscript = {
  text: string;
  mocked: boolean;
  provider: string;
  language_hint: string | null;
  error?: string | null;
  code?: "silent_audio" | "no_speech" | "transcription_failed" | "live_disabled" | "browser_fallback" | "network" | null;
  fallback?: boolean;
  source_label?: string;
};

export type VoiceSpeech = {
  audio_base64: string | null;
  mime_type: string | null;
  mocked: boolean;
  provider: string;
  text: string;
};

const MAX_AUDIO_BYTES = 12_000_000;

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
  return modelSupportsAudioInput(cached, verification, providerId === "gemini" ? `gemini:${model}` : model);
}

async function assignmentSupportsSpeech(providerId: string, model: string): Promise<boolean> {
  if (!isAiProviderId(providerId) || !model) return false;
  const configs = await listProviderConfigs();
  const row = configs.find((item) => item.config_key === providerId);
  const cached = readCachedModels(row?.public_config ?? {}).find((item) => item.id === model);
  const verification = readModelVerifications(row?.public_config ?? {})[model];
  return modelSupportsSpeechOutput(cached, verification);
}

async function resolveTranscriptionAssignment(): Promise<{ provider: string; model: string } | null> {
  const runtime = getCachedGuruRuntimeSecrets();
  const assigned = runtime.transcription;
  if (isAiProviderId(assigned.provider)) {
    const provider = runtime.providers[assigned.provider];
    const model = assigned.model || provider.model;
    if (provider.ready && model) return { provider: assigned.provider, model };
  }
  if (runtime.geminiReady) {
    const configs = await listProviderConfigs();
    const gemini = configs.find((item) => item.config_key === "gemini");
    const cached = readCachedModels(gemini?.public_config ?? {});
    const model = pickPreferredGeminiTranscriptionModel(cached, runtime.providers.gemini.model || runtime.geminiModel);
    if (model) return { provider: "gemini", model };
  }
  return null;
}

function browserFallback(text: string, languageHint: string | null, liveDisabled: boolean): VoiceTranscript {
  return {
    text,
    mocked: true,
    provider: "browser",
    language_hint: languageHint,
    fallback: true,
    source_label: "Browser speech recognition fallback. Device language may be wrong for Tamil or Tanglish.",
    code: liveDisabled ? "live_disabled" : "browser_fallback",
  };
}

export async function transcribeVoice(input: {
  audioBase64: unknown;
  mimeType?: unknown;
  browserTranscript?: unknown;
  languageHint?: unknown;
  allowBrowserFallback?: unknown;
  userId?: string;
  actorRole?: string | null;
}): Promise<VoiceTranscript> {
  await hydrateIntegrationRuntimeSecrets();
  const browserTranscript = typeof input.browserTranscript === "string" ? input.browserTranscript.trim() : "";
  const languageHint = typeof input.languageHint === "string" ? input.languageHint : null;
  const allowBrowserFallback = input.allowBrowserFallback === true || Boolean(browserTranscript);
  const audio = decodeAudioPayload(input.audioBase64);
  const mimeType = typeof input.mimeType === "string" ? input.mimeType : "audio/wav";
  const status = getGuruProviderStatus(input.actorRole ?? "");
  const runtime = getCachedGuruRuntimeSecrets();

  if (status.live_calls_enabled && audio) {
    const assignment = await resolveTranscriptionAssignment();
    if (assignment && isAiProviderId(assignment.provider) && (await assignmentSupportsAudio(assignment.provider, assignment.model))) {
      const provider = runtime.providers[assignment.provider];
      try {
        const usage = await assertAiUsageAllowed(input.userId || "system", runtime.cost);
        if (!usage.ok) throw new Error(usage.error);
        const text = await transcribeAiAudio({
          provider: assignment.provider,
          apiKey: provider.key,
          baseUrl: provider.baseUrl,
          model: assignment.model,
          audio,
          mimeType,
          timeoutMs: Math.max(runtime.cost.request_timeout_ms, 30000),
        });
        await recordAiUsage({
          userId: input.userId || "system",
          provider: assignment.provider,
          model: assignment.model,
          task: "transcription",
        });
        if (!text.trim()) {
          return {
            text: "",
            mocked: false,
            provider: assignment.provider,
            language_hint: languageHint,
            error: "No speech was recognised. You can type or edit the message.",
            code: "no_speech",
            source_label: "AI transcription",
          };
        }
        return {
          text: text.trim(),
          mocked: false,
          provider: assignment.provider,
          language_hint: languageHint,
          source_label: "AI transcription",
        };
      } catch {
        if (allowBrowserFallback && browserTranscript) {
          return browserFallback(browserTranscript, languageHint, false);
        }
        return {
          text: "",
          mocked: true,
          provider: assignment.provider,
          language_hint: languageHint,
          error: "AI transcription failed. You can edit or type the message, or use the labelled browser fallback.",
          code: "transcription_failed",
        };
      }
    }
  }

  if (allowBrowserFallback && browserTranscript) {
    return browserFallback(browserTranscript, languageHint, !status.live_calls_enabled);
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
      error: transcriptionBlockedMessage(input.actorRole),
      code: "live_disabled",
    };
  }
  if (audio) {
    const reason = liveAiBlockReason(input.actorRole);
    return {
      text: "",
      mocked: true,
      provider: "mock",
      language_hint: languageHint,
      error: reason
        ? `${reason} You can type the message, or use the labelled browser fallback.`
        : "Transcription failed. The assigned model is not ready for audio, or the provider did not return text.",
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

export async function speakVoice(text: string, actorRole?: string | null): Promise<VoiceSpeech> {
  await hydrateIntegrationRuntimeSecrets();
  const status = getGuruProviderStatus(actorRole ?? "");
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

  await completeGuruPrompt("noop", "noop", false, "system", { actorRole });
  return { audio_base64: null, mime_type: null, mocked: true, provider: "browser", text: clean };
}
