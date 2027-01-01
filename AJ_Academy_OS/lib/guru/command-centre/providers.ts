import { isAiProviderId } from "@/lib/integrations/ai/catalog";
import { generateAiText } from "@/lib/integrations/ai/generate";
import { assertAiUsageAllowed, estimateCostUsd, recordAiUsage } from "@/lib/integrations/ai/usage";
import type { AiAssignment, AiProviderId } from "@/lib/integrations/ai/types";
import { hydrateIntegrationRuntimeSecrets, getCachedGuruRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import type { GuruProviderStatus } from "@/types/guru-command-centre";

function readEnv(name: string): string {
  return (process.env[name] || "").trim();
}

function liveProviderCallsAllowed(): boolean {
  return readEnv("GURU_LIVE_PROVIDER_CALLS").toLowerCase() === "true";
}

function assignmentReady(assignment: AiAssignment): boolean {
  if (!isAiProviderId(assignment.provider)) return false;
  const runtime = getCachedGuruRuntimeSecrets();
  const provider = runtime.providers[assignment.provider];
  return Boolean(provider?.ready && (assignment.model || provider.model));
}

export function getGuruProviderStatus(): GuruProviderStatus {
  const runtime = getCachedGuruRuntimeSecrets();
  const conversation = runtime.conversation.provider === "mock" ? runtime.defaultProvider : runtime.conversation.provider;
  const selectedReady = isAiProviderId(conversation) ? assignmentReady({ provider: conversation, model: runtime.conversation.model || runtime.providers[conversation].model }) : false;
  const live_calls_enabled =
    runtime.aiEnabled && conversation !== "mock" && selectedReady && liveProviderCallsAllowed();
  return {
    openai_configured: Boolean(runtime.openaiKey),
    grok_configured: Boolean(runtime.grokKey),
    gemini_configured: Boolean(runtime.geminiKey),
    configured_providers: Object.values(runtime.providers)
      .filter((provider) => Boolean(provider.key))
      .map((provider) => provider.id),
    default_provider: runtime.defaultProvider,
    live_calls_enabled,
    active_provider: live_calls_enabled && isAiProviderId(conversation) ? conversation : "mock",
  };
}

type ProviderResult = {
  text: string;
  mocked: boolean;
  provider: AiProviderId | "mock";
};

async function callAssignment(assignment: AiAssignment, prompt: string, json: boolean, userId: string): Promise<ProviderResult> {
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
    maxOutputTokens: runtime.cost.max_output_tokens,
    timeoutMs: runtime.cost.request_timeout_ms,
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
): Promise<ProviderResult> {
  await hydrateIntegrationRuntimeSecrets();
  const runtime = getCachedGuruRuntimeSecrets();
  const status = getGuruProviderStatus();
  if (!status.live_calls_enabled) {
    return { text: mockText, mocked: true, provider: "mock" };
  }
  const primary = json ? runtime.intent : runtime.conversation;
  const assignment =
    primary.provider === "mock"
      ? { provider: runtime.defaultProvider, model: isAiProviderId(runtime.defaultProvider) ? runtime.providers[runtime.defaultProvider].model : "" }
      : primary;
  try {
    return await callAssignment(assignment, prompt, json, userId);
  } catch {
    if (runtime.fallback && assignmentReady(runtime.fallback) && runtime.fallback.provider !== assignment.provider) {
      try {
        return await callAssignment(runtime.fallback, prompt, json, userId);
      } catch {
        // Keep the original failure path.
      }
    }
    return {
      text: `${mockText}\n\nMock result: the configured provider call failed, so GURU used a simulated response.`,
      mocked: true,
      provider: "mock",
    };
  }
}
