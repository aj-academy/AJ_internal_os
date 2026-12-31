import { gatewayResponse } from "@/lib/integrations/gateway/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return gatewayResponse(request, { type: "tasks.get", id });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  return gatewayResponse(request, { type: "tasks.patch", id });
}
