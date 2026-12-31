import { gatewayResponse } from "@/lib/integrations/gateway/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Dry-run outbound event. Does not call an external n8n host. */
export async function POST(request: Request) {
  return gatewayResponse(request, { type: "n8n.events" });
}
