"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  createPushToTalkSession,
  playbackLanguage,
  recorderMimeType,
  speechRecognitionLang,
  stopMediaTracks,
} from "@/lib/guru/command-centre/voiceUi";

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
};

function getSpeechRecognition(): SpeechRecognitionLike | null {
  const ctor = (window as Window & { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike })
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

export function GuruVoiceControls(props: {
  apiBase: string;
  disabled?: boolean;
  onTranscript: (text: string) => void;
  speakText?: string;
}) {
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mediaRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const browserTextRef = useRef("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const sessionRef = useRef(createPushToTalkSession());
  const abortRef = useRef<AbortController | null>(null);
  const tokenRef = useRef<number | null>(null);

  function releaseMicrophone() {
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
  }

  function cancelRecording() {
    sessionRef.current.cancel();
    tokenRef.current = null;
    abortRef.current?.abort();
    abortRef.current = null;
    releaseMicrophone();
    setRecording(false);
    setBusy(false);
  }

  useEffect(() => {
    function onHide() {
      cancelRecording();
      window.speechSynthesis.cancel();
      audioRef.current?.pause();
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") onHide();
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") cancelRecording();
    }
    window.addEventListener("pagehide", onHide);
    window.addEventListener("beforeunload", onHide);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("keydown", onKey);
    return () => {
      onHide();
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("beforeunload", onHide);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("keydown", onKey);
    };
    // Voice session cleanup must run on unmount and navigation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startRecording() {
    if (props.disabled || busy) return;
    const token = sessionRef.current.begin();
    if (token == null) return;
    tokenRef.current = token;
    setError(null);
    browserTextRef.current = "";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!sessionRef.current.shouldKeep(token)) {
        stopMediaTracks(stream);
        return;
      }
      streamRef.current = stream;
      const mimeType = recorderMimeType(
        typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function"
          ? (type) => MediaRecorder.isTypeSupported(type)
          : undefined,
      );
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.start();
      mediaRef.current = recorder;
      const recognition = getSpeechRecognition();
      if (recognition) {
        recognition.lang = speechRecognitionLang(navigator.language);
        recognition.interimResults = false;
        recognition.continuous = false;
        recognition.onresult = (event) => {
          const text = Array.from(event.results)
            .map((result) => result[0]?.transcript ?? "")
            .join(" ")
            .trim();
          browserTextRef.current = text;
        };
        recognition.onerror = () => undefined;
        recognition.start();
        recognitionRef.current = recognition;
      }
      if (!sessionRef.current.markRecording(token)) {
        releaseMicrophone();
        return;
      }
      setRecording(true);
    } catch {
      sessionRef.current.finish();
      tokenRef.current = null;
      releaseMicrophone();
      setRecording(false);
      setError("Microphone access was blocked. Allow the microphone for this site, then try again.");
    }
  }

  async function stopRecording() {
    if (!sessionRef.current.release()) return;
    const token = tokenRef.current;
    setRecording(false);
    setBusy(true);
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
    if (sessionRef.current.cancelled || (token != null && !sessionRef.current.shouldKeep(token) && sessionRef.current.phase !== "stopping")) {
      sessionRef.current.finish();
      setBusy(false);
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const res = await fetch(`${props.apiBase}/voice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          audio_base64: blob.size ? await blobToBase64(blob) : "",
          mime_type: blob.type || "audio/webm",
          browser_transcript: browserTextRef.current,
          language_hint: speechRecognitionLang(typeof navigator !== "undefined" ? navigator.language : "ta-IN"),
        }),
      });
      const payload = (await res.json()) as { text?: string; error?: string };
      if (!res.ok) {
        setError(payload.error ?? "Could not transcribe the recording.");
      } else if (payload.text) {
        props.onTranscript(payload.text);
      } else {
        setError("No speech was recognised. You can type or edit the command.");
      }
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        setError("Could not send the recording.");
      }
    }
    abortRef.current = null;
    sessionRef.current.finish();
    tokenRef.current = null;
    setBusy(false);
  }

  async function playReply() {
    if (!props.speakText) return;
    setBusy(true);
    window.speechSynthesis.cancel();
    audioRef.current?.pause();
    try {
      const res = await fetch(`${props.apiBase}/voice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "speak", text: props.speakText }),
      });
      const payload = (await res.json()) as { audio_base64?: string | null; mime_type?: string | null; text?: string };
      const spoken = payload.text || props.speakText;
      if (payload.audio_base64) {
        const audio = new Audio(`data:${payload.mime_type || "audio/mpeg"};base64,${payload.audio_base64}`);
        audioRef.current = audio;
        await audio.play();
      } else {
        const utterance = new SpeechSynthesisUtterance(spoken);
        utterance.lang = playbackLanguage(spoken);
        window.speechSynthesis.speak(utterance);
      }
    } catch {
      setError("Could not play the voice response.");
    }
    setBusy(false);
  }

  function stopSpeaking() {
    window.speechSynthesis.cancel();
    audioRef.current?.pause();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          className="min-h-12 min-w-12 rounded-full"
          variant={recording ? "destructive" : "default"}
          disabled={props.disabled || busy}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            void startRecording();
          }}
          onPointerUp={() => void stopRecording()}
          onPointerCancel={() => cancelRecording()}
          onLostPointerCapture={() => {
            if (sessionRef.current.phase === "recording" || sessionRef.current.phase === "starting") {
              void stopRecording();
            }
          }}
          aria-label={recording ? "Stop recording" : "Start recording"}
        >
          {recording ? <Square className="size-5" /> : <Mic className="size-5" />}
          {recording ? "Recording" : "Hold to talk"}
        </Button>
        <Button type="button" variant="outline" disabled={!props.speakText || busy} onClick={() => void playReply()}>
          <Volume2 className="size-4" />
          Play reply
        </Button>
        <Button type="button" variant="outline" onClick={stopSpeaking}>
          Stop speaking
        </Button>
      </div>
      <p className="text-xs text-[#6b6256]">
        Push to talk only. GURU does not keep the microphone open. Tamil, English, Tanglish, and Hindi can be mixed in one sentence.
      </p>
      {error ? <p className="text-xs text-red-700">{error}</p> : null}
    </div>
  );
}
