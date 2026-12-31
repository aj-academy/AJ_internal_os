import { hydrateIntegrationRuntimeSecrets, getCachedGuruRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import { PINNED_PROVIDER_HOSTS } from "@/lib/integrations/ssrf";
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
  const gemini = Boolean(runtime.geminiKey);
  const preferred = runtime.defaultProvider;
  const selectedReady =
    preferred === "openai"
      ? runtime.openaiReady
      : preferred === "grok"
        ? runtime.grokReady
        : preferred === "gemini"
          ? runtime.geminiReady
          : false;
  const live_calls_enabled =
    runtime.aiEnabled && preferred !== "mock" && selectedReady && liveProviderCallsAllowed();
  const active =
    live_calls_enabled && preferred === "openai"
      ? "openai"
      : live_calls_enabled && preferred === "grok"
        ? "grok"
        : live_calls_enabled && preferred === "gemini"
          ? "gemini"
          : "mock";
  return {
    openai_configured: openai,
    grok_configured: grok,
    gemini_configured: gemini,
    default_provider: preferred,
    live_calls_enabled,
    active_provider: active,
  };
}

type ProviderResult = {
  text: string;
  mocked: boolean;
  provider: "openai" | "grok" | "gemini" | "mock";
};

async function callOpenAi(prompt: string, json = false): Promise<string> {
  const runtime = getCachedGuruRuntimeSecrets();
  const response = await fetch(`https://${PINNED_PROVIDER_HOSTS.openai}/v1/chat/completions`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${runtime.openaiKey}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: runtime.openaiModel,
      temperature: 0.2,
      ...(json ? { response_format: { type: "json_object" } } : {}),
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
  const response = await fetch(`https://${PINNED_PROVIDER_HOSTS.grok}/v1/chat/completions`, {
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

async function callGemini(prompt: string): Promise<string> {
  const runtime = getCachedGuruRuntimeSecrets();
  const response = await fetch(
    `https://${PINNED_PROVIDER_HOSTS.gemini}/v1beta/models/${encodeURIComponent(runtime.geminiModel)}:generateContent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": runtime.geminiKey,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
      }),
    },
  );
  if (!response.ok) throw new Error("Gemini request failed.");
  const payload = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
  if (!text) throw new Error("Gemini returned an empty response.");
  return text;
}

export async function completeGuruPrompt(prompt: string, mockText: string, json = false): Promise<ProviderResult> {
  await hydrateIntegrationRuntimeSecrets();
  const status = getGuruProviderStatus();
  if (!status.live_calls_enabled) {
    return { text: mockText, mocked: true, provider: "mock" };
  }
  try {
    if (status.active_provider === "openai") {
      return { text: await callOpenAi(prompt, json), mocked: false, provider: "openai" };
    }
    if (status.active_provider === "gemini") {
      return { text: await callGemini(prompt), mocked: false, provider: "gemini" };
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
