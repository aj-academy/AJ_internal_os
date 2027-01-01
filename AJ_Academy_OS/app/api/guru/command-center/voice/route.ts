import { NextResponse } from "next/server";
import { requireActiveStaffApi } from "@/lib/guru/command-centre/staffAuth";
import { speakVoice, transcribeVoice } from "@/lib/guru/command-centre/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireActiveStaffApi();
  if (session.response || !session.user) return session.response!;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const payload = (body ?? {}) as Record<string, unknown>;
  if (payload.mode === "speak") {
    return NextResponse.json(await speakVoice(typeof payload.text === "string" ? payload.text : "", session.profile?.role));
  }
  return NextResponse.json(
    await transcribeVoice({
      audioBase64: payload.audio_base64,
      mimeType: payload.mime_type,
      browserTranscript: payload.browser_transcript,
      languageHint: payload.language_hint,
      allowBrowserFallback: payload.allow_browser_fallback,
      userId: session.user.id,
      actorRole: session.profile?.role,
    }),
  );
}
