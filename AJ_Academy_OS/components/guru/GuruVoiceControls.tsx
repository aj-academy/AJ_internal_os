"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Mic, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  blobToWav,
  createClickToTalkSession,
  isSilentPcm,
  MAX_RECORDING_SECONDS,
  microphoneErrorMessage,
  playbackLanguage,
  recorderMimeType,
  speechRecognitionLang,
  stopMediaTracks,
  VOICE_ERROR_MESSAGES,
} from "@/lib/guru/command-centre/voiceUi";

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event?: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
};

function getSpeechRecognition(): SpeechRecognitionLike | null {
  const ctor =
    (window as Window & { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike })
      .SpeechRecognition ||
    (window as Window & { webkitSpeechRecognition?: new () => SpeechRecognitionLike }).webkitSpeechRecognition;
  return ctor ? new ctor() : null;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function formatTimer(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export type GuruVoiceComposerParts = {
  recording: boolean;
  busy: boolean;
  micButton: ReactNode;
  recordingPanel: ReactNode;
  status: ReactNode;
};

export function GuruVoiceControls(props: {
  apiBase: string;
  disabled?: boolean;
  onTranscript: (text: string, meta?: { fallback?: boolean; sourceLabel?: string }) => void;
  children: (parts: GuruVoiceComposerParts) => ReactNode;
}) {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [fallbackNote, setFallbackNote] = useState<string | null>(null);
  const [useBrowserFallback, setUseBrowserFallback] = useState(false);
  const [levels, setLevels] = useState<number[]>(Array.from({ length: 16 }, () => 8));
  const mediaRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const browserTextRef = useRef("");
  const sessionRef = useRef(createClickToTalkSession());
  const abortRef = useRef<AbortController | null>(null);
  const tokenRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const peakRef = useRef(0);
  const keepRecognisingRef = useRef(false);

  function stopMeters() {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (timerRef.current != null) window.clearInterval(timerRef.current);
    timerRef.current = null;
    void audioContextRef.current?.close().catch(() => undefined);
    audioContextRef.current = null;
    analyserRef.current = null;
  }

  function releaseMicrophone() {
    keepRecognisingRef.current = false;
    try {
      recognitionRef.current?.abort?.();
      recognitionRef.current?.stop();
    } catch {
      // Recognition may already be stopped.
    }
    recognitionRef.current = null;
    const recorder = mediaRef.current;
    if (recorder && recorder.state !== "inactive") {
      try {
        recorder.stop();
      } catch {
        // Recorder may already be inactive.
      }
    }
    stopMediaTracks(recorder?.stream);
    stopMediaTracks(streamRef.current);
    mediaRef.current = null;
    streamRef.current = null;
    stopMeters();
  }

  function cancelRecording() {
    sessionRef.current.cancel();
    tokenRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    releaseMicrophone();
    setRecording(false);
    setBusy(false);
    setSeconds(0);
  }

  useEffect(() => {
    function onHide() {
      cancelRecording();
      window.speechSynthesis.cancel();
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") onHide();
    }
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      onHide();
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
    };
    // Voice session cleanup must run on unmount and navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startRecognition() {
    const recognition = getSpeechRecognition();
    if (!recognition) return;
    recognition.lang = speechRecognitionLang(navigator.language);
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.onresult = (event) => {
      const text = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (text) browserTextRef.current = text;
    };
    recognition.onerror = () => undefined;
    recognition.onend = () => {
      if (keepRecognisingRef.current) {
        try {
          recognition.start();
        } catch {
          // Browser recognition may refuse an immediate restart.
        }
      }
    };
    try {
      recognition.start();
      recognitionRef.current = recognition;
    } catch {
      recognitionRef.current = null;
    }
  }

  function startMeters(stream: MediaStream) {
    try {
      const context = new AudioContext();
      void context.resume().catch(() => undefined);
      const source = context.createMediaStreamSource(stream);
      const analyser = context.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      audioContextRef.current = context;
      analyserRef.current = analyser;
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteTimeDomainData(data);
        const samples = Array.from(data, (value) => (value - 128) / 128);
        peakRef.current = Math.max(peakRef.current, ...samples.map((value) => Math.abs(value)));
        const next = Array.from({ length: 16 }, (_, index) => {
          const sample = Math.abs(samples[index * 4] ?? 0);
          return Math.max(8, Math.round(sample * 48));
        });
        setLevels(next);
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      peakRef.current = 1;
    }
  }

  async function startRecording() {
    if (props.disabled || busy) return;
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError(VOICE_ERROR_MESSAGES.unsupported_browser);
      return;
    }
    const token = sessionRef.current.begin();
    if (token == null) return;
    tokenRef.current = token;
    setError(null);
    setFallbackNote(null);
    browserTextRef.current = "";
    peakRef.current = 0;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!sessionRef.current.shouldKeep(token)) {
        stopMediaTracks(stream);
        return;
      }
      streamRef.current = stream;
      const mimeType = recorderMimeType(
        typeof MediaRecorder.isTypeSupported === "function" ? (type) => MediaRecorder.isTypeSupported(type) : undefined,
      );
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.start(250);
      mediaRef.current = recorder;
      if (useBrowserFallback) {
        keepRecognisingRef.current = true;
        startRecognition();
      }
      startMeters(stream);
      if (!sessionRef.current.markRecording(token)) {
        releaseMicrophone();
        return;
      }
      setSeconds(0);
      timerRef.current = window.setInterval(() => {
        setSeconds((value) => {
          if (value + 1 >= MAX_RECORDING_SECONDS) {
            void finishRecording();
            return MAX_RECORDING_SECONDS;
          }
          return value + 1;
        });
      }, 1000);
      setRecording(true);
    } catch (error) {
      sessionRef.current.reset();
      tokenRef.current = null;
      releaseMicrophone();
      setRecording(false);
      setError(microphoneErrorMessage(error));
    }
  }

  async function finishRecording() {
    if (!sessionRef.current.finish()) return;
    const token = tokenRef.current;
    setRecording(false);
    setBusy(true);
    keepRecognisingRef.current = false;
    recognitionRef.current?.stop();
    const recorder = mediaRef.current;
    const blob = await new Promise<Blob>((resolve) => {
      if (!recorder) {
        stopMediaTracks(streamRef.current);
        resolve(new Blob());
        return;
      }
      recorder.onstop = () => {
        stopMediaTracks(recorder.stream);
        stopMediaTracks(streamRef.current);
        resolve(new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" }));
      };
      if (recorder.state !== "inactive") recorder.stop();
      else {
        stopMediaTracks(recorder.stream);
        resolve(new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" }));
      }
    });
    mediaRef.current = null;
    streamRef.current = null;
    stopMeters();
    await new Promise((resolve) => window.setTimeout(resolve, 350));
    if (sessionRef.current.cancelled || (token != null && token !== tokenRef.current && sessionRef.current.phase === "idle")) {
      sessionRef.current.reset();
      setBusy(false);
      return;
    }
    if (!blob.size || (peakRef.current > 0 && isSilentPcm([peakRef.current]))) {
      sessionRef.current.reset();
      tokenRef.current = null;
      setBusy(false);
      setSeconds(0);
      setError(VOICE_ERROR_MESSAGES.silent_audio);
      return;
    }
    sessionRef.current.markTranscribing();
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      let upload = blob;
      let mimeType = blob.type || "audio/webm";
      try {
        upload = await blobToWav(blob);
        mimeType = "audio/wav";
      } catch {
        upload = blob;
      }
      const res = await fetch(`${props.apiBase}/voice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          audio_base64: await blobToBase64(upload),
          mime_type: mimeType,
          browser_transcript: useBrowserFallback ? browserTextRef.current : "",
          allow_browser_fallback: useBrowserFallback,
          language_hint: "auto",
        }),
      });
      const payload = (await res.json()) as {
        text?: string;
        error?: string;
        fallback?: boolean;
        source_label?: string;
        provider?: string;
        mocked?: boolean;
      };
      if (!res.ok) {
        setError(payload.error ?? VOICE_ERROR_MESSAGES.transcription_failed);
      } else if (payload.text) {
        if (payload.fallback || payload.provider === "browser") {
          setFallbackNote(payload.source_label ?? "Browser speech recognition fallback. Device language may be wrong for Tamil or Tanglish.");
        } else {
          setFallbackNote(payload.source_label ?? "AI transcription");
        }
        props.onTranscript(payload.text, { fallback: Boolean(payload.fallback), sourceLabel: payload.source_label });
      } else {
        setError(payload.error ?? VOICE_ERROR_MESSAGES.no_speech);
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setError(VOICE_ERROR_MESSAGES.network);
      }
    }
    abortRef.current = null;
    sessionRef.current.reset();
    tokenRef.current = null;
    setBusy(false);
    setSeconds(0);
  }

  const recordingPanel = recording ? (
    <div
      className="w-full min-w-0 rounded-2xl border border-[#e8dcc8] bg-[#fffdf8] px-3 py-2"
      data-guru-recording-panel=""
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-[#6b6256]">
        <span className="font-medium text-[#3d3428]">Recording {formatTimer(seconds)}</span>
        <span>Tamil, English, Tanglish, Hindi</span>
      </div>
      <div className="mt-2 flex h-10 min-w-0 items-end gap-0.5 overflow-hidden sm:gap-1" aria-hidden="true">
        {levels.map((level, index) => (
          <span
            key={index}
            className="min-w-0 flex-1 rounded-full bg-[#c9a227]"
            style={{ height: `${level}px`, maxWidth: "0.375rem" }}
          />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={() => void finishRecording()} disabled={busy}>
          Finish
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={cancelRecording} disabled={busy}>
          Discard
        </Button>
      </div>
    </div>
  ) : null;

  const micButton = recording ? null : (
    <Button
      type="button"
      className="min-h-11 min-w-11 shrink-0 rounded-full"
      variant="outline"
      disabled={props.disabled || busy}
      onClick={() => void startRecording()}
      aria-label="Start recording"
    >
      {busy ? <Square className="size-4" /> : <Mic className="size-4" />}
    </Button>
  );

  const status = (
    <div className="flex min-w-0 flex-col gap-1" data-guru-voice-status="">
      {!recording ? (
        <label className="flex min-w-0 items-start gap-2 text-xs text-[#6b6256]">
          <input
            type="checkbox"
            className="mt-0.5 shrink-0"
            checked={useBrowserFallback}
            onChange={(event) => setUseBrowserFallback(event.target.checked)}
          />
          <span className="min-w-0 break-words">Use labelled browser fallback (device language)</span>
        </label>
      ) : null}
      {busy && !recording ? <p className="text-xs text-[#6b6256]">Transcribing the recording…</p> : null}
      {fallbackNote ? <p className="break-words text-xs text-[#6b6256]">{fallbackNote}</p> : null}
      {error ? <p className="break-words text-xs text-red-700">{error}</p> : null}
    </div>
  );

  return props.children({ recording, busy, micButton, recordingPanel, status });
}

export async function playGuruReply(apiBase: string, text: string): Promise<void> {
  window.speechSynthesis.cancel();
  const res = await fetch(`${apiBase}/voice`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "speak", text }),
  });
  const payload = (await res.json()) as { audio_base64?: string | null; mime_type?: string | null; text?: string };
  const spoken = payload.text || text;
  if (payload.audio_base64) {
    const audio = new Audio(`data:${payload.mime_type || "audio/mpeg"};base64,${payload.audio_base64}`);
    await audio.play();
    return;
  }
  const utterance = new SpeechSynthesisUtterance(spoken);
  utterance.lang = playbackLanguage(spoken);
  window.speechSynthesis.speak(utterance);
}
