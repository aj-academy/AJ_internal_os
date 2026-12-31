import { gatewayResponse } from "@/lib/integrations/gateway/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Alias of POST /api/v1/integrations/leads for the planned intake contract. */
export async function POST(request: Request) {
  return gatewayResponse(request, { type: "leads.create" });
}
