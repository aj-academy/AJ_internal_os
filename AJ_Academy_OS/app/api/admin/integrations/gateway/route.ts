import { NextResponse } from "next/server";
import { requireActiveAdminApi } from "@/lib/integrations/auth";
import { getGatewayConfig } from "@/lib/integrations/gateway/config";
import { publicCredentialSummaries } from "@/lib/integrations/gateway/credentials";
import { readGatewayLogs } from "@/lib/integrations/gateway/persistRemote";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Active-admin view of gateway flags, credential metadata, and execution logs. Never returns secrets. */
export async function GET() {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;

  try {
    const { hydrateIntegrationRuntimeSecrets, getCachedN8nSigningSecret } = await import(
      "@/lib/integrations/runtimeSecrets"
    );
    const { setN8nCallbackHmacKey } = await import("@/lib/integrations/gateway/config");
    await hydrateIntegrationRuntimeSecrets();
    const n8nSecret = getCachedN8nSigningSecret();
    if (n8nSecret) setN8nCallbackHmacKey(n8nSecret);
  } catch {
    // Keep env-only gateway status if configuration tables are unavailable.
  }
  const config = getGatewayConfig();
  return NextResponse.json({
    brand: "aj",
    enabled: config.enabled,
    mode: config.mode,
    live_writes: config.liveWrites,
    outbound_automation: false,
    auth_configured: Boolean(config.hmacKey || config.machineToken || config.credentialsJson),
    credentials: publicCredentialSummaries(),
    runs: await readGatewayLogs(),
  });
}
