export function playbackLanguage(text: string): string {
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta-IN";
  if (/[\u0900-\u097F]/.test(text)) return "hi-IN";
  return "en-IN";
}

export function speechRecognitionLang(navigatorLanguage?: string | null): string {
  const lang = (navigatorLanguage || "").toLowerCase();
  if (lang.startsWith("ta")) return "ta-IN";
  if (lang.startsWith("hi")) return "hi-IN";
  if (lang.startsWith("en-in") || lang === "en") return "en-IN";
  return lang || "ta-IN";
}

export function recorderMimeType(isTypeSupported?: (type: string) => boolean): string {
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  if (!isTypeSupported) return "audio/webm";
  return candidates.find((type) => isTypeSupported(type)) || "";
}

export type PushToTalkPhase = "idle" | "starting" | "recording" | "stopping";
export type ClickToTalkPhase = "idle" | "starting" | "recording" | "stopping" | "transcribing";

export const VOICE_ERROR_MESSAGES = {
  permission_denied: "Microphone access was blocked. Allow the microphone for this site, then try again.",
  microphone_unavailable: "No microphone is available on this device.",
  unsupported_browser: "This browser cannot record audio. Type the message instead.",
  silent_audio: "The recording was silent. Speak closer to the microphone, then try again.",
  no_speech: "No speech was recognised. You can type or edit the message.",
  transcription_failed: "Transcription failed. You can type or edit the message.",
  live_disabled: "Browser speech recognition did not capture text, and live transcription is currently disabled.",
} as const;

export function createPushToTalkSession() {
  let generation = 0;
  let phase: PushToTalkPhase = "idle";
  let cancelled = false;

  return {
    get phase() {
      return phase;
    },
    get cancelled() {
      return cancelled;
    },
    begin() {
      if (phase !== "idle") return null;
      generation += 1;
      cancelled = false;
      phase = "starting";
      return generation;
    },
    markRecording(token: number) {
      if (cancelled || token !== generation) return false;
      phase = "recording";
      return true;
    },
    shouldKeep(token: number) {
      return !cancelled && token === generation && (phase === "starting" || phase === "recording");
    },
    release() {
      if (phase === "idle") return false;
      phase = "stopping";
      return true;
    },
    cancel() {
      cancelled = true;
      generation += 1;
      phase = "idle";
    },
    finish() {
      phase = "idle";
    },
  };
}

export function createClickToTalkSession() {
  let generation = 0;
  let phase: ClickToTalkPhase = "idle";
  let cancelled = false;

  return {
    get phase() {
      return phase;
    },
    get cancelled() {
      return cancelled;
    },
    begin() {
      if (phase !== "idle") return null;
      generation += 1;
      cancelled = false;
      phase = "starting";
      return generation;
    },
    markRecording(token: number) {
      if (cancelled || token !== generation) return false;
      phase = "recording";
      return true;
    },
    shouldKeep(token: number) {
      return !cancelled && token === generation && (phase === "starting" || phase === "recording");
    },
    finish() {
      if (phase !== "recording" && phase !== "starting") return false;
      phase = "stopping";
      return true;
    },
    markTranscribing() {
      phase = "transcribing";
    },
    cancel() {
      cancelled = true;
      generation += 1;
      phase = "idle";
    },
    reset() {
      phase = "idle";
    },
  };
}

export function microphoneErrorMessage(error: unknown): string {
  const name = error && typeof error === "object" && "name" in error ? String((error as { name?: string }).name) : "";
  if (name === "NotAllowedError" || name === "PermissionDeniedError") return VOICE_ERROR_MESSAGES.permission_denied;
  if (name === "NotFoundError" || name === "DevicesNotFoundError") return VOICE_ERROR_MESSAGES.microphone_unavailable;
  if (name === "NotSupportedError") return VOICE_ERROR_MESSAGES.unsupported_browser;
  return VOICE_ERROR_MESSAGES.microphone_unavailable;
}

export function isSilentPcm(samples: ArrayLike<number>, threshold = 0.02): boolean {
  if (!samples.length) return true;
  let peak = 0;
  for (let index = 0; index < samples.length; index += 1) {
    peak = Math.max(peak, Math.abs(samples[index] ?? 0));
  }
  return peak < threshold;
}

export function stopMediaTracks(stream: { getTracks: () => Array<{ stop: () => void }> } | null | undefined) {
  stream?.getTracks().forEach((track) => track.stop());
}
