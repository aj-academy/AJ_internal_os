import { NextResponse } from "next/server";
import { requireActiveAdminApi } from "@/lib/guru/auth";
import { speakVoice, transcribeVoice } from "@/lib/guru/command-centre/voice";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user || !session.profile) return session.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const payload = (body ?? {}) as Record<string, unknown>;
  if (payload.mode === "speak") {
    const speech = await speakVoice(typeof payload.text === "string" ? payload.text : "", session.profile.role);
    return NextResponse.json(speech);
  }
  const transcript = await transcribeVoice({
    audioBase64: payload.audio_base64,
    mimeType: payload.mime_type,
    browserTranscript: payload.browser_transcript,
    languageHint: payload.language_hint,
    allowBrowserFallback: payload.allow_browser_fallback,
    userId: session.user.id,
    actorRole: session.profile.role,
  });
  return NextResponse.json(transcript);
}
