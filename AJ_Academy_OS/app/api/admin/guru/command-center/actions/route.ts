import { NextResponse } from "next/server";
import { requireActiveAdminApi } from "@/lib/guru/auth";
import { hydrateIntegrationRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import { commandCentreBootstrap, decideCommandAction } from "@/lib/guru/command-centre/engine";
import { commandCentreTableMissingMessage } from "@/lib/guru/command-centre/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user || !session.profile) return session.response!;
  await hydrateIntegrationRuntimeSecrets();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const payload = (body ?? {}) as Record<string, unknown>;
  try {
    const result = await decideCommandAction({
      actionId: payload.action_id,
      decision: payload.decision,
      actorId: session.user.id,
      actorRole: session.profile.role || "admin",
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }
    return NextResponse.json({
      ...commandCentreBootstrap(session.profile.role),
      turn: result.turn,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not record the decision.";
    return NextResponse.json(
      { error: commandCentreTableMissingMessage(message) ?? message },
      { status: 400 },
    );
  }
}
