import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeAuditLog } from "@/lib/hr/auditLog";
import { requireActiveAdminApi } from "@/lib/integrations/auth";
import { displayStatusForProvider, listProviderConfigs } from "@/lib/integrations/configStore";
import { integrationSecretsKeyConfigured } from "@/lib/integrations/crypto";
import {
  integrationsTableMissingMessage,
  isIntegrationProvider,
  mapIntegration,
} from "@/lib/integrations/records";
import { INTEGRATION_DISPLAY_STATUS_LABELS } from "@/lib/integrations/configCatalog";
import { INTEGRATION_PROVIDERS } from "@/types/integrations";

const SELECT_COLS =
  "id,provider,display_name,enabled,paused,test_mode,connection_status,last_health_check_at,last_health_status,updated_at";

export async function GET() {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("aj_integrations")
    .select(SELECT_COLS)
    .eq("brand", "aj")
    .in("provider", [...INTEGRATION_PROVIDERS])
    .order("display_name", { ascending: true });

  if (error) {
    return NextResponse.json(
      {
        error:
          integrationsTableMissingMessage(error.message) ??
          error.message ??
          "Could not load integrations.",
      },
      { status: 400 },
    );
  }

  const integrations = (data ?? [])
    .map((row) => mapIntegration(row as Record<string, unknown>))
    .filter((row): row is NonNullable<typeof row> => Boolean(row));

  let configs: Awaited<ReturnType<typeof listProviderConfigs>> = [];
  try {
    configs = await listProviderConfigs();
  } catch {
    configs = [];
  }

  return NextResponse.json({
    integrations: integrations.map((row) => {
      const display_status = displayStatusForProvider({
        enabled: row.enabled,
        configs,
        provider: row.provider,
      });
      return {
        ...row,
        display_status,
        connected: display_status === "connected",
        connection_label: INTEGRATION_DISPLAY_STATUS_LABELS[display_status],
      };
    }),
    configs,
    can_configure_credentials: (session.profile.role || "").trim().toLowerCase() === "super_admin",
    encryption_configured: integrationSecretsKeyConfigured(),
  });
}

export async function PATCH(request: Request) {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const record = (body ?? {}) as Record<string, unknown>;
  if (!isIntegrationProvider(record.provider)) {
    return NextResponse.json({ error: "Unknown provider." }, { status: 400 });
  }
  if (record.provider === "ai" && (session.profile.role || "").trim().toLowerCase() !== "super_admin") {
    return NextResponse.json({ error: "Super Admin access is required to enable or disable AI providers." }, { status: 403 });
  }

  const hasEnabled = typeof record.enabled === "boolean";
  const hasPaused = typeof record.paused === "boolean";
  if (!hasEnabled && !hasPaused) {
    return NextResponse.json({ error: "Send enabled and/or paused as booleans." }, { status: 400 });
  }

  if ("secret" in record || "api_key" in record || "token" in record || "config" in record) {
    return NextResponse.json(
      { error: "Provider secrets cannot be saved from this screen." },
      { status: 400 },
    );
  }

  const admin = createAdminClient();
  const { data: current, error: currentError } = await admin
    .from("aj_integrations")
    .select(SELECT_COLS)
    .eq("brand", "aj")
    .eq("provider", record.provider)
    .maybeSingle();

  if (currentError) {
    return NextResponse.json(
      {
        error:
          integrationsTableMissingMessage(currentError.message) ??
          currentError.message ??
          "Could not load integration.",
      },
      { status: 400 },
    );
  }
  if (!current) {
    return NextResponse.json({ error: "Integration provider not found." }, { status: 404 });
  }

  const currentMapped = mapIntegration(current as Record<string, unknown>);
  if (!currentMapped) {
    return NextResponse.json({ error: "Integration provider could not be read." }, { status: 500 });
  }

  const nextEnabled = hasEnabled ? Boolean(record.enabled) : currentMapped.enabled;
  let nextPaused = hasPaused ? Boolean(record.paused) : currentMapped.paused;
  if (record.provider === "ai" && nextEnabled) nextPaused = false;
  if (!nextEnabled) nextPaused = false;
  if (nextPaused && !nextEnabled) {
    return NextResponse.json({ error: "Enable the provider before pausing it." }, { status: 400 });
  }

  const { data, error } = await admin
    .from("aj_integrations")
    .update({
      enabled: nextEnabled,
      paused: nextPaused,
      test_mode: true,
      updated_by: session.user.id,
    })
    .eq("brand", "aj")
    .eq("provider", record.provider)
    .select(SELECT_COLS)
    .maybeSingle();

  if (error || !data) {
    return NextResponse.json(
      {
        error:
          integrationsTableMissingMessage(error?.message) ??
          error?.message ??
          "Could not update integration.",
      },
      { status: 400 },
    );
  }

  const mapped = mapIntegration(data as Record<string, unknown>);
  if (!mapped) {
    return NextResponse.json({ error: "Updated integration could not be read back." }, { status: 500 });
  }

  const action = !currentMapped.enabled && mapped.enabled
    ? "integration_enable"
    : currentMapped.enabled && !mapped.enabled
      ? "integration_disable"
      : !currentMapped.paused && mapped.paused
        ? "integration_pause"
        : currentMapped.paused && !mapped.paused
          ? "integration_resume"
          : "integration_update";

  await writeAuditLog(admin, {
    actorId: session.user.id,
    action,
    module: "integrations",
    targetTable: "aj_integrations",
    targetId: mapped.id,
    oldData: {
      provider: currentMapped.provider,
      enabled: currentMapped.enabled,
      paused: currentMapped.paused,
      test_mode: true,
      connection_status: currentMapped.connection_status,
    },
    newData: {
      provider: mapped.provider,
      enabled: mapped.enabled,
      paused: mapped.paused,
      test_mode: true,
      connection_status: mapped.connection_status,
    },
  });

  await admin.from("aj_integration_runs").insert({
    brand: "aj",
    provider: mapped.provider,
    direction: "admin",
    event_name: action,
    correlation_id: mapped.id,
    status: mapped.paused ? "paused" : "processed",
    safe_error: null,
    request_meta: {
      enabled: mapped.enabled,
      paused: mapped.paused,
      test_mode: true,
      connected: false,
    },
    processed_at: new Date().toISOString(),
  });

  return NextResponse.json({ integration: mapped });
}
