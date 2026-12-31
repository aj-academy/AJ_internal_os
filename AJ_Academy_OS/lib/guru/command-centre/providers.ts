import { hydrateIntegrationRuntimeSecrets, getCachedGuruRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import type { GuruProviderStatus } from "@/types/guru-command-centre";

function readEnv(name: string): string {
  return (process.env[name] || "").trim();
}

function liveProviderCallsAllowed(): boolean {
  return readEnv("GURU_LIVE_PROVIDER_CALLS").toLowerCase() === "true";
}

export function getGuruProviderStatus(): GuruProviderStatus {
  const runtime = getCachedGuruRuntimeSecrets();
  const openai = Boolean(runtime.openaiKey);
  const grok = Boolean(runtime.grokKey);
  const credentialsReady = openai || grok;
  const live_calls_enabled = credentialsReady && liveProviderCallsAllowed();
  const preferred = runtime.defaultProvider;
  const active =
    live_calls_enabled && preferred === "grok" && grok
      ? "grok"
      : live_calls_enabled && preferred === "openai" && openai
        ? "openai"
        : live_calls_enabled
          ? openai
            ? "openai"
            : "grok"
          : "mock";
  return {
    openai_configured: openai,
    grok_configured: grok,
    live_calls_enabled,
    active_provider: active,
  };
}

type ProviderResult = {
  text: string;
  mocked: boolean;
  provider: "openai" | "grok" | "mock";
};

async function callOpenAi(prompt: string): Promise<string> {
  const runtime = getCachedGuruRuntimeSecrets();
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${runtime.openaiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: runtime.openaiModel,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "You are GURU for AJ Academy. Use only the supplied published knowledge and CRM summary. Never claim a message was sent or a CRM record was changed.",
        },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!response.ok) throw new Error("OpenAI request failed.");
  const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = payload.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("OpenAI returned an empty response.");
  return text;
}

async function callGrok(prompt: string): Promise<string> {
  const runtime = getCachedGuruRuntimeSecrets();
  const response = await fetch("https://api.x.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${runtime.grokKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: runtime.grokModel,
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content:
            "You are GURU for AJ Academy. Use only the supplied published knowledge and CRM summary. Never claim a message was sent or a CRM record was changed.",
        },
        { role: "user", content: prompt },
      ],
    }),
  });
  if (!response.ok) throw new Error("Grok request failed.");
  const payload = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = payload.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Grok returned an empty response.");
  return text;
}

export async function completeGuruPrompt(prompt: string, mockText: string): Promise<ProviderResult> {
  await hydrateIntegrationRuntimeSecrets();
  const status = getGuruProviderStatus();
  if (!status.live_calls_enabled) {
    return { text: mockText, mocked: true, provider: "mock" };
  }
  try {
    if (status.active_provider === "openai") {
      return { text: await callOpenAi(prompt), mocked: false, provider: "openai" };
    }
    return { text: await callGrok(prompt), mocked: false, provider: "grok" };
  } catch {
    return {
      text: `${mockText}\n\nMock result: the configured provider call failed, so GURU used a simulated response.`,
      mocked: true,
      provider: "mock",
    };
  }
}
