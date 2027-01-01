import { NextResponse } from "next/server";
import { requireActiveStaffApi } from "@/lib/guru/command-centre/staffAuth";
import { hydrateIntegrationRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import {
  commandCentreBootstrap,
  listCommandCentreSessions,
  loadCommandCentreSession,
  submitCommand,
} from "@/lib/guru/command-centre/engine";
import { commandCentreTableMissingMessage } from "@/lib/guru/command-centre/store";
import { isValidUuid } from "@/lib/security/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function jsonError(error: unknown, fallback: string, status = 400) {
  const message = error instanceof Error ? error.message : fallback;
  return NextResponse.json(
    { error: commandCentreTableMissingMessage(message) ?? message ?? fallback },
    { status },
  );
}

export async function GET(request: Request) {
  const session = await requireActiveStaffApi();
  if (session.response || !session.user || !session.profile) return session.response!;
  await hydrateIntegrationRuntimeSecrets();
  const sessionId = new URL(request.url).searchParams.get("session_id");
  if (sessionId && !isValidUuid(sessionId)) {
    return NextResponse.json({ error: "session_id must be a UUID." }, { status: 400 });
  }
  try {
    const actor = { id: session.user.id, role: session.profile.role || "employee" };
    const sessions = await listCommandCentreSessions(actor);
    const turn = sessionId ? await loadCommandCentreSession(sessionId, actor) : null;
    if (sessionId && !turn) return NextResponse.json({ error: "Command session not found." }, { status: 404 });
    return NextResponse.json({ ...commandCentreBootstrap(actor.role), sessions, ...(sessionId ? { turn } : {}) });
  } catch (error) {
    return jsonError(error, "Could not load GURU.");
  }
}

export async function POST(request: Request) {
  const session = await requireActiveStaffApi();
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
    const result = await submitCommand({
      command: payload.command,
      sessionId: payload.session_id,
      brand: payload.brand,
      actorId: session.user.id,
      actorRole: session.profile.role || "employee",
      attachmentSummary: payload.attachment_summary,
    });
    if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
    return NextResponse.json({ ...commandCentreBootstrap(session.profile.role || "employee"), turn: result.turn });
  } catch (error) {
    return jsonError(error, "Could not process the command.");
  }
}
