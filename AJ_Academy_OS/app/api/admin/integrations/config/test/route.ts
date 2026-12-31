import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeAuditLog } from "@/lib/hr/auditLog";
import { requireActiveSuperAdminApi } from "@/lib/integrations/auth";
import { isIntegrationConfigKey, parentProviderForConfig } from "@/lib/integrations/configCatalog";
import { testProviderConnection } from "@/lib/integrations/connectionTest";
import { configurationTableMissingMessage, recordProviderTest } from "@/lib/integrations/configStore";
import { hydrateIntegrationRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import { sanitizeSafeError } from "@/lib/integrations/records";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireActiveSuperAdminApi();
  if (session.response || !session.user) return session.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const configKey = (body as { config_key?: unknown } | null)?.config_key;
  if (!isIntegrationConfigKey(configKey)) {
    return NextResponse.json({ error: "Unknown configuration key." }, { status: 400 });
  }

  try {
    await hydrateIntegrationRuntimeSecrets();
    const result = await testProviderConnection(configKey);
    const safeError = result.ok ? null : sanitizeSafeError(result.message);
    await recordProviderTest({ configKey, ok: result.ok, error: safeError });
    await hydrateIntegrationRuntimeSecrets();
    const admin = createAdminClient();
    await admin
      .from("aj_integrations")
      .update({
        connection_status: result.ok ? "connected" : "connection_failed",
        last_health_check_at: new Date().toISOString(),
        last_health_status: result.ok ? "success" : "failed",
        updated_by: session.user.id,
      })
      .eq("provider", parentProviderForConfig(configKey))
      .eq("brand", "aj");
    await admin.from("aj_integration_runs").insert({
      brand: "aj",
      provider: parentProviderForConfig(configKey),
      direction: "admin",
      event_name: "connection_test",
      status: result.ok ? "processed" : "failed",
      safe_error: safeError,
      request_meta: { config_key: configKey, live_execution: false },
      processed_at: new Date().toISOString(),
    });
    await writeAuditLog(admin, {
      actorId: session.user.id,
      action: "integration_connection_test",
      module: "integrations",
      targetTable: "aj_integration_provider_configs",
      targetId: configKey,
      newData: { config_key: configKey, ok: result.ok, live_execution: false },
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Connection test failed.";
    return NextResponse.json(
      { error: configurationTableMissingMessage(message) ?? sanitizeSafeError(message) ?? "Connection test failed." },
      { status: 400 },
    );
  }
}
