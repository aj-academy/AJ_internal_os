import { gatewayResponse } from "@/lib/integrations/gateway/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return gatewayResponse(request, { type: "n8n.callback" });
}
