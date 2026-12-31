import { NextResponse } from "next/server";
import { handleGatewayRequest, type GatewayAction } from "./dispatch";

export const gatewayRuntime = "nodejs";
export const gatewayDynamic = "force-dynamic";

export async function gatewayResponse(request: Request, action: GatewayAction) {
  const result = await handleGatewayRequest(request, action);
  return NextResponse.json(result.body, {
    status: result.status,
    headers: result.headers,
  });
}
