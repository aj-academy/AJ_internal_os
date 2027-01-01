import { isAiProviderId } from "@/lib/integrations/ai/catalog";
import { generateAiText } from "@/lib/integrations/ai/generate";
import { assertAiUsageAllowed, estimateCostUsd, recordAiUsage } from "@/lib/integrations/ai/usage";
import type { AiAssignment, AiProviderId } from "@/lib/integrations/ai/types";
import { hydrateIntegrationRuntimeSecrets, getCachedGuruRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import type { GuruProviderStatus } from "@/types/guru-command-centre";
import { GURU_MASTER_INSTRUCTIONS } from "@/lib/guru/command-centre/masterInstructions";
import { isSuperAdminRole } from "@/lib/guru/command-centre/permissions";
import { getAiActivationStatus, liveAiBlockReason, liveProviderCallsAllowed } from "@/lib/integrations/ai/activation";

function assignmentReady(assignment: AiAssignment): boolean {
  if (!isAiProviderId(assignment.provider)) return false;
  const runtime = getCachedGuruRuntimeSecrets();
  const provider = runtime.providers[assignment.provider];
  return Boolean(provider?.ready && (assignment.model || provider.model));
}

export function liveAiPilotAllowed(): boolean {
  const runtime = getCachedGuruRuntimeSecrets();
  return runtime.liveAiPilotEnabled && liveProviderCallsAllowed();
}

export function getGuruProviderStatus(actorRole?: string | null): GuruProviderStatus {
  const runtime = getCachedGuruRuntimeSecrets();
  const conversation = runtime.conversation.provider === "mock" ? runtime.defaultProvider : runtime.conversation.provider;
  const selectedReady = isAiProviderId(conversation) ? assignmentReady({ provider: conversation, model: runtime.conversation.model || runtime.providers[conversation].model }) : false;
  const pilotReady = runtime.aiEnabled && conversation !== "mock" && selectedReady && liveAiPilotAllowed();
  const live_calls_enabled = Boolean(pilotReady && (actorRole == null || isSuperAdminRole(actorRole)));
  return {
    openai_configured: Boolean(runtime.openaiKey),
    grok_configured: Boolean(runtime.grokKey),
    gemini_configured: Boolean(runtime.geminiKey),
    configured_providers: Object.values(runtime.providers)
      .filter((provider) => Boolean(provider.key))
      .map((provider) => provider.id),
    default_provider: runtime.defaultProvider,
    live_calls_enabled,
    live_ai_pilot_enabled: runtime.liveAiPilotEnabled,
    live_writes_enabled: false,
    active_provider: live_calls_enabled && isAiProviderId(conversation) ? conversation : "mock",
    ai_activation: getAiActivationStatus(),
    live_block_reason: live_calls_enabled ? null : liveAiBlockReason(actorRole),
  };
}

type ProviderResult = {
  text: string;
  mocked: boolean;
  provider: AiProviderId | "mock";
};

async function callAssignment(
  assignment: AiAssignment,
  prompt: string,
  json: boolean,
  userId: string,
  options?: { jsonSchema?: Record<string, unknown>; system?: string },
): Promise<ProviderResult> {
  if (!isAiProviderId(assignment.provider)) throw new Error("No live AI provider is assigned.");
  const runtime = getCachedGuruRuntimeSecrets();
  const provider = runtime.providers[assignment.provider];
  const model = assignment.model || provider.model;
  if (!provider.ready || !model) throw new Error("Assigned AI provider is not ready.");
  const usage = await assertAiUsageAllowed(userId, runtime.cost);
  if (!usage.ok) throw new Error(usage.error);
  const generated = await generateAiText({
    provider: assignment.provider,
    apiKey: provider.key,
    baseUrl: provider.baseUrl,
    model,
    prompt,
    json,
    jsonSchema: options?.jsonSchema,
    maxOutputTokens: runtime.cost.max_output_tokens,
    timeoutMs: runtime.cost.request_timeout_ms,
    system: options?.system ?? GURU_MASTER_INSTRUCTIONS,
  });
  await recordAiUsage({
    userId,
    provider: assignment.provider,
    model,
    task: json ? "intent" : "conversation",
    promptTokens: generated.promptTokens,
    completionTokens: generated.completionTokens,
    estimatedCostUsd: estimateCostUsd({
      promptTokens: generated.promptTokens,
      completionTokens: generated.completionTokens,
    }),
  });
  return { text: generated.text, mocked: false, provider: assignment.provider };
}

export async function completeGuruPrompt(
  prompt: string,
  mockText: string,
  json = false,
  userId = "system",
  options?: { jsonSchema?: Record<string, unknown>; system?: string; actorRole?: string | null },
): Promise<ProviderResult> {
  await hydrateIntegrationRuntimeSecrets();
  const runtime = getCachedGuruRuntimeSecrets();
  const status = getGuruProviderStatus(options?.actorRole ?? "");
  if (!status.live_calls_enabled) {
    return { text: mockText, mocked: true, provider: "mock" };
  }
  const primary = json ? runtime.intent : runtime.conversation;
  const assignment =
    primary.provider === "mock"
      ? { provider: runtime.defaultProvider, model: isAiProviderId(runtime.defaultProvider) ? runtime.providers[runtime.defaultProvider].model : "" }
      : primary;
  try {
    return await callAssignment(assignment, prompt, json, userId, options);
  } catch {
    if (runtime.fallback && assignmentReady(runtime.fallback) && runtime.fallback.provider !== assignment.provider) {
      try {
        return await callAssignment(runtime.fallback, prompt, json, userId, options);
      } catch {
        // Keep the original failure path.
      }
    }
    return {
      text: `${mockText}\n\nThe configured AI provider could not complete this request. You can edit the message and try again.`,
      mocked: true,
      provider: "mock",
    };
  }
}
