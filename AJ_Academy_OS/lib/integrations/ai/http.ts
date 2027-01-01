import { fetchPublicHttps } from "@/lib/integrations/ssrf";
import { AI_PROVIDER_DEFINITIONS } from "./catalog";
import type { AiProviderId } from "./types";

type FetchLike = typeof fetch;

let fetchOverride: FetchLike | null = null;

export function setAiFetchForTests(next: FetchLike | null) {
  fetchOverride = next;
}

export function providerHeaders(provider: AiProviderId, apiKey: string): Record<string, string> {
  const definition = AI_PROVIDER_DEFINITIONS[provider];
  if (definition.auth === "gemini") {
    return { "x-goog-api-key": apiKey, "content-type": "application/json" };
  }
  if (definition.auth === "anthropic") {
    return {
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    };
  }
  const headers: Record<string, string> = {
    authorization: `Bearer ${apiKey}`,
    "content-type": "application/json",
  };
  if (provider === "openrouter") {
    headers["HTTP-Referer"] = "https://aj-internal-os.vercel.app";
    headers["X-Title"] = "AJ Academy GURU";
  }
  return headers;
}

export async function aiFetch(url: string, init: RequestInit, timeoutMs = 8000): Promise<Response> {
  if (fetchOverride) {
    return fetchOverride(url, {
      ...init,
      redirect: "error",
      signal: init.signal ?? AbortSignal.timeout(timeoutMs),
    });
  }
  return fetchPublicHttps(url, { ...init, signal: init.signal ?? AbortSignal.timeout(timeoutMs) }, "AI provider URL");
}

export function joinProviderUrl(baseUrl: string, path: string): string {
  const base = baseUrl.replace(/\/$/, "");
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}
