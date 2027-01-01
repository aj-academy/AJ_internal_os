import { listProviderConfigs, readProviderSecrets, saveProviderConfig } from "@/lib/integrations/configStore";
import { parsePublicHttpsUrl } from "@/lib/integrations/ssrf";
import { AI_PROVIDER_DEFINITIONS, isAiProviderId, normalizeModelId } from "./catalog";
import { modelSupportsAudioInput, modelSupportsSpeechOutput } from "./capabilities";
import { readCachedModels, readCostControls, readModelVerifications } from "./config";
import { discoverProviderModels, retrieveProviderModel } from "./discovery";
import { classifyProviderHttpError, readSafeErrorBody } from "./errors";
import { generateAiText, speakAiText, transcribeAiAudio } from "./generate";
import { aiFetch, joinProviderUrl, providerHeaders } from "./http";
import type { AiConnectionStageResult, AiProviderId, DiscoveredModel, ModelVerification } from "./types";

export type AiConnectionTestResult = {
  ok: boolean;
  live_execution: false;
  message: string;
  stages: AiConnectionStageResult[];
  models?: DiscoveredModel[];
};

function stage(name: AiConnectionStageResult["stage"], ok: boolean, message: string, skipped = false): AiConnectionStageResult {
  return { stage: name, ok, skipped, message };
}

function resolveBaseUrl(provider: AiProviderId, publicConfig: Record<string, unknown>): { ok: true; url: string } | { ok: false; error: string } {
  const definition = AI_PROVIDER_DEFINITIONS[provider];
  if (definition.allowCustomBaseUrl) {
    const raw = typeof publicConfig.base_url === "string" ? publicConfig.base_url : "";
    const parsed = parsePublicHttpsUrl(raw, "Custom API base URL");
    if (!parsed.ok) return parsed;
    return { ok: true, url: parsed.url.toString().replace(/\/$/, "") };
  }
  return { ok: true, url: definition.defaultBaseUrl };
}

async function loadAiCredentials(provider: AiProviderId) {
  const configs = await listProviderConfigs();
  const current = configs.find((row) => row.config_key === provider);
  const secrets = await readProviderSecrets(provider);
  const publicConfig = current?.public_config ?? {};
  return { publicConfig, apiKey: secrets.api_key || "", base: resolveBaseUrl(provider, publicConfig) };
}

export async function fetchAndStoreProviderModels(provider: AiProviderId): Promise<AiConnectionTestResult> {
  const loaded = await loadAiCredentials(provider);
  if (!loaded.apiKey) {
    return {
      ok: false,
      live_execution: false,
      message: `Save a ${AI_PROVIDER_DEFINITIONS[provider].label} API key before fetching models.`,
      stages: [stage("api_key_valid", false, "API key is missing.")],
    };
  }
  if (!loaded.base.ok) {
    return { ok: false, live_execution: false, message: loaded.base.error, stages: [] };
  }
  const discovered = await discoverProviderModels({
    provider,
    apiKey: loaded.apiKey,
    baseUrl: loaded.base.url,
    verifications: readModelVerifications(loaded.publicConfig),
  });
  if (!discovered.ok) {
    return {
      ok: false,
      live_execution: false,
      message: discovered.error,
      stages: [
        stage("api_key_valid", discovered.error !== "Invalid API key.", discovered.error === "Invalid API key." ? discovered.error : "API key was accepted or not rejected as invalid."),
        stage("model_list_retrieved", false, discovered.error),
      ],
    };
  }
  await saveProviderConfig({
    configKey: provider,
    publicConfig: {
      models_cache: discovered.models,
      models_fetched_at: new Date().toISOString(),
    },
    secrets: {},
    actorId: null,
  });
  return {
    ok: true,
    live_execution: false,
    message: `Retrieved ${discovered.models.length} models. No text or audio generation was executed.`,
    stages: [
      stage("api_key_valid", true, "API key is valid."),
      stage("model_list_retrieved", true, `Model list retrieved (${discovered.models.length}).`),
    ],
    models: discovered.models,
  };
}

export async function verifyManualModel(provider: AiProviderId, modelId: string): Promise<AiConnectionTestResult> {
  const loaded = await loadAiCredentials(provider);
  if (!loaded.apiKey) {
    return { ok: false, live_execution: false, message: "Save an API key before verifying a model.", stages: [] };
  }
  if (!loaded.base.ok) return { ok: false, live_execution: false, message: loaded.base.error, stages: [] };
  const id = normalizeModelId(modelId);
  const retrieved = await retrieveProviderModel({
    provider,
    apiKey: loaded.apiKey,
    baseUrl: loaded.base.url,
    modelId: id,
  });
  if (!retrieved.ok) {
    return { ok: false, live_execution: false, message: retrieved.error, stages: [stage("selected_model_accessible", false, retrieved.error)] };
  }
  const cache = readCachedModels(loaded.publicConfig).filter((model) => model.id !== retrieved.model.id);
  const verifications = {
    ...readModelVerifications(loaded.publicConfig),
    [id]: { ...(readModelVerifications(loaded.publicConfig)[id] ?? {}), accessible: true, tested_at: new Date().toISOString() },
  };
  await saveProviderConfig({
    configKey: provider,
    publicConfig: {
      models_cache: [...cache, { ...retrieved.model, tested: true }],
      model_verifications: verifications,
    },
    secrets: {},
    actorId: null,
  });
  return {
    ok: true,
    live_execution: false,
    message: `Model ${id} is accessible. No text or audio generation was executed.`,
    stages: [stage("selected_model_accessible", true, `Model ${id} is accessible.`)],
    models: [...cache, { ...retrieved.model, tested: true }],
  };
}

export async function testAiProviderConnection(provider: AiProviderId): Promise<AiConnectionTestResult> {
  const loaded = await loadAiCredentials(provider);
  if (!loaded.apiKey) {
    return {
      ok: false,
      live_execution: false,
      message: `Save a ${AI_PROVIDER_DEFINITIONS[provider].label} API key before testing.`,
      stages: [stage("api_key_valid", false, "API key is missing.")],
    };
  }
  if (!loaded.base.ok) {
    return { ok: false, live_execution: false, message: loaded.base.error, stages: [] };
  }

  const probe = await aiFetch(joinProviderUrl(loaded.base.url, AI_PROVIDER_DEFINITIONS[provider].modelsPath), {
    headers: providerHeaders(provider, loaded.apiKey),
  });
  if (!probe.ok) {
    const classified = classifyProviderHttpError(probe.status, await readSafeErrorBody(probe));
    return {
      ok: false,
      live_execution: false,
      message: classified.message,
      stages: [stage("api_key_valid", false, classified.message)],
    };
  }

  const fetched = await fetchAndStoreProviderModels(provider);
  const selected = typeof loaded.publicConfig.model === "string" ? normalizeModelId(loaded.publicConfig.model) : "";
  const stages = [
    stage("api_key_valid", true, "API key is valid."),
    stage("model_list_retrieved", fetched.ok, fetched.ok ? fetched.message : fetched.message),
    stage("selected_model_accessible", false, "No model selected yet.", !selected),
    stage("text_generation_verified", false, "Text generation was not requested.", true),
    stage("audio_transcription_verified", false, "Audio transcription was not requested.", true),
    stage("voice_output_verified", false, "Voice output was not requested.", true),
  ];
  if (selected && fetched.models) {
    const match = fetched.models.find((model) => model.id === selected);
    const verification = readModelVerifications(loaded.publicConfig)[selected];
    const accessible = Boolean(match) || verification?.accessible === true;
    stages[2] = stage(
      "selected_model_accessible",
      accessible,
      accessible ? `Selected model ${selected} is accessible.` : `Selected model ${selected} is not listed for this key.`,
    );
  }
  const blocking = stages.filter((item) => !item.skipped && !item.ok);
  return {
    ok: blocking.length === 0,
    live_execution: false,
    message:
      blocking.length === 0
        ? `${AI_PROVIDER_DEFINITIONS[provider].label} connection succeeded. Model list retrieval is not text or audio generation.`
        : blocking[0].message,
    stages,
    models: fetched.models,
  };
}

function silentWav(samples = 1600, sampleRate = 16000): Buffer {
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  return buffer;
}

export async function runBillableAiTest(input: {
  provider: AiProviderId;
  kind: "text_generation" | "audio_transcription" | "voice_output";
  confirmBillable: boolean;
  audio?: Buffer;
  mimeType?: string;
}): Promise<AiConnectionTestResult> {
  if (!input.confirmBillable) {
    return {
      ok: false,
      live_execution: false,
      message: "Confirm the billable generation test before it runs.",
      stages: [stage(input.kind === "text_generation" ? "text_generation_verified" : input.kind === "audio_transcription" ? "audio_transcription_verified" : "voice_output_verified", false, "Confirmation required.")],
    };
  }
  const loaded = await loadAiCredentials(input.provider);
  if (!loaded.apiKey || !loaded.base.ok) {
    return { ok: false, live_execution: false, message: loaded.base.ok ? "Save an API key first." : loaded.base.error, stages: [] };
  }
  const model = typeof loaded.publicConfig.model === "string" ? normalizeModelId(loaded.publicConfig.model) : "";
  if (!model) return { ok: false, live_execution: false, message: "Select a model before running a generation test.", stages: [] };
  const controls = readCostControls((await listProviderConfigs()).find((row) => row.config_key === "ai")?.public_config ?? {});
  const cached = readCachedModels(loaded.publicConfig).find((item) => item.id === model);
  const verification = readModelVerifications(loaded.publicConfig)[model];

  try {
    if (input.kind === "text_generation") {
      const result = await generateAiText({
        provider: input.provider,
        apiKey: loaded.apiKey,
        baseUrl: loaded.base.url,
        model,
        prompt: "Reply with the single word OK.",
        maxOutputTokens: Math.min(controls.max_output_tokens, 16),
        timeoutMs: controls.request_timeout_ms,
      });
      await persistVerification(input.provider, model, { text_generation: true });
      return {
        ok: true,
        live_execution: false,
        message: `Text generation verified for ${model}. Reply length ${result.text.length}.`,
        stages: [stage("text_generation_verified", true, "Text generation verified.")],
      };
    }
    if (input.kind === "audio_transcription") {
      if (!modelSupportsAudioInput(cached, verification, input.provider === "gemini" ? `gemini:${model}` : model) && verification?.accessible !== true) {
        return {
          ok: false,
          live_execution: false,
          message: "Audio capability is unverified. Verify the model before sending audio.",
          stages: [stage("audio_transcription_verified", false, "Audio capability is unverified.")],
        };
      }
      try {
        await transcribeAiAudio({
          provider: input.provider,
          apiKey: loaded.apiKey,
          baseUrl: loaded.base.url,
          model,
          audio: input.audio ?? silentWav(),
          mimeType: input.mimeType || "audio/wav",
          timeoutMs: controls.request_timeout_ms,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/empty transcript/i.test(message)) throw error;
      }
      await persistVerification(input.provider, model, { audio_transcription: true });
      return {
        ok: true,
        live_execution: false,
        message: `Audio transcription verified for ${model}.`,
        stages: [stage("audio_transcription_verified", true, "Audio transcription verified.")],
      };
    }
    if (!modelSupportsSpeechOutput(cached, verification) && verification?.accessible !== true) {
      return {
        ok: false,
        live_execution: false,
        message: "Voice output capability is unverified. Verify the model before requesting speech.",
        stages: [stage("voice_output_verified", false, "Voice output capability is unverified.")],
      };
    }
    await speakAiText({
      provider: input.provider,
      apiKey: loaded.apiKey,
      baseUrl: loaded.base.url,
      model,
      text: "OK",
      timeoutMs: controls.request_timeout_ms,
    });
    await persistVerification(input.provider, model, { voice_output: true });
    return {
      ok: true,
      live_execution: false,
      message: `Voice output verified for ${model}.`,
      stages: [stage("voice_output_verified", true, "Voice output verified.")],
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Generation test failed.";
    const stageName =
      input.kind === "text_generation"
        ? "text_generation_verified"
        : input.kind === "audio_transcription"
          ? "audio_transcription_verified"
          : "voice_output_verified";
    return { ok: false, live_execution: false, message, stages: [stage(stageName, false, message)] };
  }
}

async function persistVerification(provider: AiProviderId, model: string, patch: ModelVerification) {
  const configs = await listProviderConfigs();
  const current = configs.find((row) => row.config_key === provider)?.public_config ?? {};
  const verifications = readModelVerifications(current);
  verifications[model] = { ...(verifications[model] ?? {}), ...patch, tested_at: new Date().toISOString() };
  await saveProviderConfig({
    configKey: provider,
    publicConfig: { model_verifications: verifications },
    secrets: {},
    actorId: null,
  });
}

export function isAiConfigKey(value: string): value is AiProviderId {
  return isAiProviderId(value);
}
