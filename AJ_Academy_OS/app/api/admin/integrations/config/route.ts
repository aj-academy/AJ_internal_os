import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeAuditLog } from "@/lib/hr/auditLog";
import { requireActiveAdminApi, requireActiveSuperAdminApi } from "@/lib/integrations/auth";
import { isIntegrationConfigKey, parentProviderForConfig } from "@/lib/integrations/configCatalog";
import {
  configurationTableMissingMessage,
  disconnectProviderConfig,
  listProviderConfigs,
  saveProviderConfig,
} from "@/lib/integrations/configStore";
import { parseConfigWrite, validateSavedPublicConfig } from "@/lib/integrations/configValidate";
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

export async function GET() {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;
  try {
    return NextResponse.json({
      configs: await listProviderConfigs(),
      can_configure_credentials: (session.profile.role || "").trim().toLowerCase() === "super_admin",
    });
  } catch (error) {
    return jsonError(error, "Could not load integration configuration.");
  }
}

export async function PUT(request: Request) {
  const session = await requireActiveSuperAdminApi();
  if (session.response || !session.user) return session.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const payload = (body ?? {}) as Record<string, unknown>;
  if (!isIntegrationConfigKey(payload.config_key)) {
    return NextResponse.json({ error: "Unknown configuration key." }, { status: 400 });
  }
  const parsed = parseConfigWrite(payload.config_key, payload);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    const existingPublic =
      (await listProviderConfigs()).find((row) => row.config_key === payload.config_key)?.public_config ?? {};
    const urlCheck = await validateSavedPublicConfig(payload.config_key, { ...existingPublic, ...parsed.publicConfig });
    if (!urlCheck.ok) return NextResponse.json({ error: urlCheck.error }, { status: 400 });
    const saved = await saveProviderConfig({
      configKey: payload.config_key,
      publicConfig: parsed.publicConfig,
      secrets: parsed.secrets,
      actorId: session.user.id,
    });
    await hydrateIntegrationRuntimeSecrets();
    const admin = createAdminClient();
    const parent = parentProviderForConfig(payload.config_key);
    await admin
      .from("aj_integrations")
      .update({
        connection_status: saved.connection_status,
        last_health_check_at: saved.last_test_at,
        last_health_status: saved.last_test_status,
        updated_by: session.user.id,
      })
      .eq("provider", parent)
      .eq("brand", "aj");

    await writeAuditLog(admin, {
      actorId: session.user.id,
      action: "integration_config_save",
      module: "integrations",
      targetTable: "aj_integration_provider_configs",
      targetId: saved.config_key,
      newData: {
        config_key: saved.config_key,
        connection_status: saved.connection_status,
        public_config: saved.public_config,
        secret_fields: Object.keys(saved.masks),
      },
    });

    return NextResponse.json({ config: saved });
  } catch (error) {
    return jsonError(error, "Could not save configuration.");
  }
}

export async function DELETE(request: Request) {
  const session = await requireActiveSuperAdminApi();
  if (session.response || !session.user) return session.response!;
  const configKey = new URL(request.url).searchParams.get("config_key");
  if (!isIntegrationConfigKey(configKey)) {
    return NextResponse.json({ error: "Unknown configuration key." }, { status: 400 });
  }
  try {
    await disconnectProviderConfig(configKey, session.user.id);
    await hydrateIntegrationRuntimeSecrets();
    const admin = createAdminClient();
    await admin
      .from("aj_integrations")
      .update({
        connection_status: "not_configured",
        last_health_check_at: null,
        last_health_status: null,
        updated_by: session.user.id,
      })
      .eq("provider", parentProviderForConfig(configKey))
      .eq("brand", "aj");
    await writeAuditLog(admin, {
      actorId: session.user.id,
      action: "integration_config_disconnect",
      module: "integrations",
      targetTable: "aj_integration_provider_configs",
      targetId: configKey,
      newData: { config_key: configKey, connection_status: "not_configured" },
    });
    return NextResponse.json({ ok: true, config_key: configKey });
  } catch (error) {
    return jsonError(error, "Could not disconnect configuration.");
  }
}
