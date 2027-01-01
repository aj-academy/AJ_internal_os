import { isAiProviderId } from "@/lib/integrations/ai/catalog";
import { modelSupportsAudioInput } from "@/lib/integrations/ai/capabilities";
import { readCachedModels, readModelVerifications } from "@/lib/integrations/ai/config";
import { geminiModelLikelySupportsAudio, pickPreferredGeminiTranscriptionModel } from "@/lib/integrations/ai/models";
import { isSuperAdminRole } from "@/lib/guru/command-centre/permissions";
import { getCachedGuruRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";

export type AiActivationStatus = {
  ai_integration_enabled: boolean;
  gemini_connected: boolean;
  conversation_model_ready: boolean;
  transcription_model_ready: boolean;
  live_ai_pilot_approved: boolean;
  live_provider_calls_allowed: boolean;
  default_provider: string;
  conversation_model: string;
  transcription_model: string;
};

function readEnv(name: string): string {
  return (process.env[name] || "").trim();
}

export function liveProviderCallsAllowed(): boolean {
  return readEnv("GURU_LIVE_PROVIDER_CALLS").toLowerCase() === "true";
}

export function getAiActivationStatus(): AiActivationStatus {
  const runtime = getCachedGuruRuntimeSecrets();
  const conversationProvider =
    runtime.conversation.provider === "mock" ? runtime.defaultProvider : runtime.conversation.provider;
  const conversationModel =
    isAiProviderId(conversationProvider)
      ? runtime.conversation.model || runtime.providers[conversationProvider].model
      : "";
  const conversationReady = Boolean(
    isAiProviderId(conversationProvider) &&
      runtime.providers[conversationProvider].ready &&
      conversationModel,
  );
  const transcriptionProvider = isAiProviderId(runtime.transcription.provider)
    ? runtime.transcription.provider
    : runtime.geminiReady
      ? "gemini"
      : conversationProvider;
  const transcriptionModel = isAiProviderId(transcriptionProvider)
    ? runtime.transcription.model ||
      (transcriptionProvider === "gemini"
        ? pickPreferredGeminiTranscriptionModel([], runtime.providers.gemini.model || runtime.geminiModel)
        : runtime.providers[transcriptionProvider].model)
    : "";
  const transcriptionReady = Boolean(
    isAiProviderId(transcriptionProvider) &&
      runtime.providers[transcriptionProvider].ready &&
      transcriptionModel &&
      (transcriptionProvider === "gemini"
        ? geminiModelLikelySupportsAudio(transcriptionModel)
        : true),
  );

  return {
    ai_integration_enabled: runtime.aiEnabled,
    gemini_connected: runtime.geminiReady,
    conversation_model_ready: conversationReady,
    transcription_model_ready: transcriptionReady,
    live_ai_pilot_approved: runtime.liveAiPilotEnabled,
    live_provider_calls_allowed: liveProviderCallsAllowed(),
    default_provider: runtime.defaultProvider,
    conversation_model: conversationModel,
    transcription_model: transcriptionModel,
  };
}

export function liveAiBlockReason(actorRole?: string | null): string | null {
  const status = getAiActivationStatus();
  if (!status.ai_integration_enabled) {
    return "AI Providers are disabled. Super Admin must enable AI Providers in Integrations.";
  }
  if (status.default_provider === "mock") {
    return "No default AI provider is selected. Super Admin must set Gemini as the default provider.";
  }
  if (status.default_provider === "gemini" && !status.gemini_connected) {
    return "Gemini is not connected. Super Admin must save and test the existing Gemini API key.";
  }
  if (!status.conversation_model_ready) {
    return "The conversation model is not ready. Select a model for the default provider and test the connection.";
  }
  if (!status.transcription_model_ready) {
    return "The transcription model is not ready for audio. Verify Gemini audio transcription for the selected Flash model.";
  }
  if (!status.live_ai_pilot_approved) {
    return "The live AI pilot is not approved. Super Admin must enable the live AI pilot in Advanced Settings.";
  }
  if (!status.live_provider_calls_allowed) {
    return "Server flag GURU_LIVE_PROVIDER_CALLS is not enabled.";
  }
  if (actorRole != null && actorRole !== "" && !isSuperAdminRole(actorRole)) {
    return "Live AI conversation and transcription are limited to Super Admin during the pilot.";
  }
  return null;
}

export function transcriptionBlockedMessage(actorRole?: string | null): string {
  const reason = liveAiBlockReason(actorRole) ?? "Live AI transcription is unavailable.";
  return `${reason} You can type the message, or use the labelled browser fallback.`;
}

export async function transcriptionAssignmentReady(
  providerId: string,
  model: string,
  publicConfig: Record<string, unknown>,
): Promise<boolean> {
  if (!isAiProviderId(providerId) || !model) return false;
  const cached = readCachedModels(publicConfig).find((item) => item.id === model);
  const verification = readModelVerifications(publicConfig)[model];
  return modelSupportsAudioInput(cached, verification, providerId === "gemini" ? `gemini:${model}` : model);
}
