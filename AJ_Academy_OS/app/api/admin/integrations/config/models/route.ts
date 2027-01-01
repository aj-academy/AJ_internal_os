import { NextResponse } from "next/server";
import { requireActiveAdminApi, requireActiveSuperAdminApi } from "@/lib/integrations/auth";
import { isAiProviderId } from "@/lib/integrations/ai/catalog";
import { fetchAndStoreProviderModels, runBillableAiTest, verifyManualModel } from "@/lib/integrations/ai/connection";
import { readCachedModels } from "@/lib/integrations/ai/config";
import { configurationTableMissingMessage, listProviderConfigs } from "@/lib/integrations/configStore";
import { hydrateIntegrationRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import { sanitizeSafeError } from "@/lib/integrations/records";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonError(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  return NextResponse.json(
    { error: configurationTableMissingMessage(message) ?? sanitizeSafeError(message) ?? fallback },
    { status: 400 },
  );
}

export async function GET(request: Request) {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;
  const configKey = new URL(request.url).searchParams.get("config_key");
  if (!isAiProviderId(configKey)) {
    return NextResponse.json({ error: "Unknown AI provider." }, { status: 400 });
  }
  try {
    const configs = await listProviderConfigs();
    const current = configs.find((row) => row.config_key === configKey);
    return NextResponse.json({
      config_key: configKey,
      models: readCachedModels(current?.public_config ?? {}),
      fetched_at: typeof current?.public_config.models_fetched_at === "string" ? current.public_config.models_fetched_at : null,
    });
  } catch (error) {
    return jsonError(error, "Could not load discovered models.");
  }
}

export async function POST(request: Request) {
  const session = await requireActiveSuperAdminApi();
  if (session.response || !session.user) return session.response!;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const payload = (body ?? {}) as Record<string, unknown>;
  if (!isAiProviderId(payload.config_key)) {
    return NextResponse.json({ error: "Unknown AI provider." }, { status: 400 });
  }
  try {
    await hydrateIntegrationRuntimeSecrets();
    const action = typeof payload.action === "string" ? payload.action : "refresh";
    if (action === "verify_model") {
      const modelId = typeof payload.model === "string" ? payload.model : "";
      const result = await verifyManualModel(payload.config_key, modelId);
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    if (action === "text_generation" || action === "audio_transcription" || action === "voice_output") {
      const audioBase64 = typeof payload.audio_base64 === "string" ? payload.audio_base64 : "";
      const audio = audioBase64 ? Buffer.from(audioBase64.includes(",") ? audioBase64.slice(audioBase64.indexOf(",") + 1) : audioBase64, "base64") : undefined;
      const result = await runBillableAiTest({
        provider: payload.config_key,
        kind: action,
        confirmBillable: payload.confirm_billable === true,
        audio: audio && audio.length > 44 ? audio : undefined,
        mimeType: typeof payload.mime_type === "string" ? payload.mime_type : undefined,
      });
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }
    const result = await fetchAndStoreProviderModels(payload.config_key);
    await hydrateIntegrationRuntimeSecrets();
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (error) {
    return jsonError(error, "Could not refresh models.");
  }
}
