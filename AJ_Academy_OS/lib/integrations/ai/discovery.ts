import { applyVerification, capabilitiesFromProviderMetadata, isDeprecatedModel } from "./capabilities";
import { AI_PROVIDER_DEFINITIONS, normalizeModelId, unverifiedCapabilities } from "./catalog";
import { classifyProviderHttpError, readSafeErrorBody } from "./errors";
import { aiFetch, joinProviderUrl, providerHeaders } from "./http";
import type { AiProviderId, DiscoveredModel, ModelVerification } from "./types";

const MAX_PAGES = 12;

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}

function readName(raw: Record<string, unknown>, fallback: string): string {
  if (typeof raw.displayName === "string" && raw.displayName.trim()) return raw.displayName.trim();
  if (typeof raw.display_name === "string" && raw.display_name.trim()) return raw.display_name.trim();
  if (typeof raw.name === "string" && raw.name.trim() && !raw.name.startsWith("models/")) return raw.name.trim();
  return fallback;
}

function modelFromRaw(raw: Record<string, unknown>, verification?: ModelVerification): DiscoveredModel | null {
  const rawId =
    (typeof raw.id === "string" && raw.id) ||
    (typeof raw.name === "string" && raw.name) ||
    "";
  const id = normalizeModelId(rawId);
  if (!id) return null;
  const name = readName(raw, id);
  return applyVerification(
    {
      id,
      name,
      listed: true,
      tested: false,
      deprecated: isDeprecatedModel(raw, name),
      capabilities: capabilitiesFromProviderMetadata(raw),
    },
    verification,
  );
}

function extractPage(provider: AiProviderId, payload: unknown): { models: Record<string, unknown>[]; next: string | null } {
  const body = asRecord(payload);
  if (!body) return { models: [], next: null };
  if (provider === "gemini") {
    const models = Array.isArray(body.models) ? body.models.map(asRecord).filter((item): item is Record<string, unknown> => Boolean(item)) : [];
    const next = typeof body.nextPageToken === "string" && body.nextPageToken ? body.nextPageToken : null;
    return { models, next };
  }
  const data = Array.isArray(body.data) ? body.data.map(asRecord).filter((item): item is Record<string, unknown> => Boolean(item)) : [];
  if (provider === "anthropic") {
    const next = body.has_more === true && typeof body.last_id === "string" ? body.last_id : null;
    return { models: data, next };
  }
  return { models: data, next: null };
}

export async function discoverProviderModels(input: {
  provider: AiProviderId;
  apiKey: string;
  baseUrl: string;
  verifications?: Record<string, ModelVerification>;
}): Promise<{ ok: true; models: DiscoveredModel[] } | { ok: false; error: string }> {
  const definition = AI_PROVIDER_DEFINITIONS[input.provider];
  if (!input.apiKey) return { ok: false, error: "Save an API key before fetching models." };
  if (!input.baseUrl) return { ok: false, error: "Save an API base URL before fetching models." };

  const models: DiscoveredModel[] = [];
  let pageToken: string | null = null;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const url = new URL(joinProviderUrl(input.baseUrl, definition.modelsPath));
    if (input.provider === "gemini") {
      url.searchParams.set("pageSize", "100");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
    }
    if (input.provider === "anthropic") {
      url.searchParams.set("limit", "100");
      if (pageToken) url.searchParams.set("after_id", pageToken);
    }
    const response = await aiFetch(url.toString(), { headers: providerHeaders(input.provider, input.apiKey) });
    if (!response.ok) {
      const classified = classifyProviderHttpError(response.status, await readSafeErrorBody(response));
      return { ok: false, error: classified.message };
    }
    const payload = await response.json().catch(() => null);
    const extracted = extractPage(input.provider, payload);
    for (const raw of extracted.models) {
      const model = modelFromRaw(raw, input.verifications?.[normalizeModelId(String(raw.id ?? raw.name ?? ""))]);
      if (model) models.push(model);
    }
    if (!extracted.next) break;
    pageToken = extracted.next;
  }

  const unique = new Map<string, DiscoveredModel>();
  for (const model of models) unique.set(model.id, model);
  return { ok: true, models: [...unique.values()].sort((a, b) => a.name.localeCompare(b.name)) };
}

export async function retrieveProviderModel(input: {
  provider: AiProviderId;
  apiKey: string;
  baseUrl: string;
  modelId: string;
}): Promise<{ ok: true; model: DiscoveredModel } | { ok: false; error: string }> {
  const id = normalizeModelId(input.modelId);
  const listed = await discoverProviderModels(input);
  if (listed.ok) {
    const match = listed.models.find((model) => model.id === id);
    if (match) return { ok: true, model: match };
  }
  const retrieveUrl =
    input.provider === "gemini"
      ? joinProviderUrl(input.baseUrl, `/models/${encodeURIComponent(id)}`)
      : joinProviderUrl(input.baseUrl, `/models/${encodeURIComponent(id)}`);
  const response = await aiFetch(retrieveUrl, { headers: providerHeaders(input.provider, input.apiKey) });
  if (!response.ok) {
    const classified = classifyProviderHttpError(response.status, await readSafeErrorBody(response));
    return { ok: false, error: listed.ok ? classified.message : listed.error };
  }
  const payload = asRecord(await response.json().catch(() => null));
  if (!payload) return { ok: false, error: "Provider returned an unreadable model record." };
  const model = modelFromRaw(payload);
  if (!model) {
    return {
      ok: true,
      model: {
        id,
        name: id,
        listed: false,
        tested: true,
        deprecated: false,
        capabilities: unverifiedCapabilities(),
      },
    };
  }
  return { ok: true, model: { ...model, listed: false, tested: true } };
}
