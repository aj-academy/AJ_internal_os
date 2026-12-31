import { NextResponse } from "next/server";
import { requireActiveAdminApi } from "@/lib/integrations/auth";
import { getGatewayConfig } from "@/lib/integrations/gateway/config";
import { listGatewayLogs } from "@/lib/integrations/gateway/mockStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Active-admin view of gateway flags and in-memory mock execution logs. */
export async function GET() {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;

  const config = getGatewayConfig();
  return NextResponse.json({
    brand: "aj",
    enabled: config.enabled,
    mode: config.mode,
    live_writes: false,
    auth_configured: Boolean(config.hmacKey || config.machineToken),
    runs: listGatewayLogs(),
  });
}
