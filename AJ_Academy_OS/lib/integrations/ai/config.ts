import { DEFAULT_AI_COST_CONTROLS, isAiProviderId, isSafeModelId, normalizeModelId } from "./catalog";
import type { AiAssignment, AiCostControls, AiProviderId, DiscoveredModel, ModelVerification } from "./types";

export function readModelVerifications(publicConfig: Record<string, unknown>): Record<string, ModelVerification> {
  const raw = publicConfig.model_verifications;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, ModelVerification> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    result[normalizeModelId(key)] = value as ModelVerification;
  }
  return result;
}

export function readCachedModels(publicConfig: Record<string, unknown>): DiscoveredModel[] {
  const raw = publicConfig.models_cache;
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is DiscoveredModel => Boolean(item && typeof item === "object" && typeof (item as DiscoveredModel).id === "string"));
}

export function readAssignment(value: unknown, fallbackProvider: AiAssignment["provider"] = "mock"): AiAssignment {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { provider: fallbackProvider, model: "" };
  }
  const row = value as Record<string, unknown>;
  const provider = row.provider === "browser" || row.provider === "mock" || isAiProviderId(row.provider) ? row.provider : fallbackProvider;
  const model = typeof row.model === "string" && isSafeModelId(normalizeModelId(row.model)) ? normalizeModelId(row.model) : "";
  return { provider, model };
}

export function readCostControls(publicConfig: Record<string, unknown>): AiCostControls {
  const numberOr = (value: unknown, fallback: number, min: number, max: number) => {
    const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, Math.round(parsed)));
  };
  return {
    max_output_tokens: numberOr(publicConfig.max_output_tokens, DEFAULT_AI_COST_CONTROLS.max_output_tokens, 16, 8192),
    request_timeout_ms: numberOr(publicConfig.request_timeout_ms, DEFAULT_AI_COST_CONTROLS.request_timeout_ms, 3000, 60000),
    per_user_rate_limit: numberOr(publicConfig.per_user_rate_limit, DEFAULT_AI_COST_CONTROLS.per_user_rate_limit, 1, 240),
    daily_usage_limit: numberOr(publicConfig.daily_usage_limit, DEFAULT_AI_COST_CONTROLS.daily_usage_limit, 1, 100000),
    monthly_usage_limit: numberOr(publicConfig.monthly_usage_limit, DEFAULT_AI_COST_CONTROLS.monthly_usage_limit, 1, 1000000),
  };
}

export function providerEnabled(publicConfig: Record<string, unknown>): boolean {
  return publicConfig.enabled !== false && publicConfig.enabled !== "false";
}

export function defaultAssignment(provider: AiProviderId | "mock", model: string): AiAssignment {
  return { provider, model };
}
