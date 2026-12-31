import { completeGuruPrompt, getGuruProviderStatus } from "@/lib/guru/command-centre/providers";
import { getCachedGuruRuntimeSecrets, hydrateIntegrationRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import { PINNED_PROVIDER_HOSTS } from "@/lib/integrations/ssrf";

export type VoiceTranscript = {
  text: string;
  mocked: boolean;
  provider: "openai" | "grok" | "gemini" | "browser" | "mock";
  language_hint: string | null;
};

export type VoiceSpeech = {
  audio_base64: string | null;
  mime_type: string | null;
  mocked: boolean;
  provider: "openai" | "gemini" | "browser" | "mock";
  text: string;
};

const MAX_AUDIO_BYTES = 2_500_000;

export function decodeAudioPayload(audioBase64: unknown): Buffer | null {
  if (typeof audioBase64 !== "string" || !audioBase64.trim()) return null;
  const raw = audioBase64.includes(",") ? audioBase64.slice(audioBase64.indexOf(",") + 1) : audioBase64;
  try {
    const buffer = Buffer.from(raw, "base64");
    if (!buffer.length || buffer.length > MAX_AUDIO_BYTES) return null;
    return buffer;
  } catch {
    return null;
  }
}

async function transcribeGemini(audio: Buffer, mimeType: string): Promise<string> {
  const runtime = getCachedGuruRuntimeSecrets();
  const response = await fetch(
    `https://${PINNED_PROVIDER_HOSTS.gemini}/v1beta/models/${encodeURIComponent(runtime.geminiModel)}:generateContent`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": runtime.geminiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              {
                text: "Transcribe this employee speech. Keep Tamil, English, Tanglish, Hindi, names, dates, amounts, phones, and addresses. Do not translate unless needed for names. Return only the transcript.",
              },
              { inline_data: { mime_type: mimeType || "audio/webm", data: audio.toString("base64") } },
            ],
          },
        ],
      }),
    },
  );
  if (!response.ok) throw new Error("Gemini transcription failed.");
  const payload = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
  if (!text) throw new Error("Gemini returned an empty transcript.");
  return text;
}

async function transcribeOpenAi(audio: Buffer, mimeType: string): Promise<string> {
  const runtime = getCachedGuruRuntimeSecrets();
  const form = new FormData();
  form.set("model", "whisper-1");
  form.set("file", new Blob([new Uint8Array(audio)], { type: mimeType || "audio/webm" }), "speech.webm");
  const response = await fetch(`https://${PINNED_PROVIDER_HOSTS.openai}/v1/audio/transcriptions`, {
    method: "POST",
    headers: { authorization: `Bearer ${runtime.openaiKey}` },
    body: form,
  });
  if (!response.ok) throw new Error("OpenAI transcription failed.");
  const payload = (await response.json()) as { text?: string };
  if (!payload.text?.trim()) throw new Error("OpenAI returned an empty transcript.");
  return payload.text.trim();
}

export async function transcribeVoice(input: {
  audioBase64: unknown;
  mimeType?: unknown;
  browserTranscript?: unknown;
}): Promise<VoiceTranscript> {
  await hydrateIntegrationRuntimeSecrets();
  const browserTranscript = typeof input.browserTranscript === "string" ? input.browserTranscript.trim() : "";
  const audio = decodeAudioPayload(input.audioBase64);
  const mimeType = typeof input.mimeType === "string" ? input.mimeType : "audio/webm";
  const status = getGuruProviderStatus();

  if (status.live_calls_enabled && audio) {
    try {
      if (status.active_provider === "gemini") {
        return { text: await transcribeGemini(audio, mimeType), mocked: false, provider: "gemini", language_hint: null };
      }
      if (status.active_provider === "openai") {
        return { text: await transcribeOpenAi(audio, mimeType), mocked: false, provider: "openai", language_hint: null };
      }
    } catch {
      if (browserTranscript) {
        return { text: browserTranscript, mocked: true, provider: "browser", language_hint: null };
      }
      return {
        text: "Mock result: transcription failed. Edit the text and send it as a command.",
        mocked: true,
        provider: "mock",
        language_hint: null,
      };
    }
  }

  if (browserTranscript) {
    return { text: browserTranscript, mocked: true, provider: "browser", language_hint: null };
  }
  return {
    text: "",
    mocked: true,
    provider: "mock",
    language_hint: null,
  };
}

export async function speakVoice(text: string): Promise<VoiceSpeech> {
  await hydrateIntegrationRuntimeSecrets();
  const status = getGuruProviderStatus();
  const clean = text.trim().slice(0, 2000);
  if (!clean) return { audio_base64: null, mime_type: null, mocked: true, provider: "mock", text: "" };

  if (status.live_calls_enabled && status.active_provider === "openai") {
    try {
      const runtime = getCachedGuruRuntimeSecrets();
      const response = await fetch(`https://${PINNED_PROVIDER_HOSTS.openai}/v1/audio/speech`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${runtime.openaiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ model: "gpt-4o-mini-tts", voice: "alloy", input: clean }),
      });
      if (response.ok) {
        const buffer = Buffer.from(await response.arrayBuffer());
        return {
          audio_base64: buffer.toString("base64"),
          mime_type: "audio/mpeg",
          mocked: false,
          provider: "openai",
          text: clean,
        };
      }
    } catch {
      // Fall through to browser speech.
    }
  }

  await completeGuruPrompt("noop", "noop");
  return { audio_base64: null, mime_type: null, mocked: true, provider: "browser", text: clean };
}
