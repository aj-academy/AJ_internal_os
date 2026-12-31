"use client";

import { useRef, useState } from "react";
import { Mic, Square, Volume2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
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
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const browserTextRef = useRef("");
  const audioRef = useRef<HTMLAudioElement | null>(null);

  async function startRecording() {
    if (props.disabled || recording) return;
    setError(null);
    browserTextRef.current = "";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunksRef.current.push(event.data);
      };
      recorder.start();
      mediaRef.current = recorder;
      const recognition = getSpeechRecognition();
      if (recognition) {
        recognition.lang = navigator.language || "en-IN";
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
      setRecording(true);
    } catch {
      setError("Microphone access was blocked. Allow the microphone for this site, then try again.");
    }
  }

  async function stopRecording() {
    if (!recording) return;
    setRecording(false);
    setBusy(true);
    recognitionRef.current?.stop();
    const recorder = mediaRef.current;
    const blob = await new Promise<Blob>((resolve) => {
      if (!recorder) {
        resolve(new Blob());
        return;
      }
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((track) => track.stop());
        resolve(new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" }));
      };
      recorder.stop();
    });
    try {
      const res = await fetch(`${props.apiBase}/voice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audio_base64: blob.size ? await blobToBase64(blob) : "",
          mime_type: blob.type || "audio/webm",
          browser_transcript: browserTextRef.current,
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
    } catch {
      setError("Could not send the recording.");
    }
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
      if (payload.audio_base64) {
        const audio = new Audio(`data:${payload.mime_type || "audio/mpeg"};base64,${payload.audio_base64}`);
        audioRef.current = audio;
        await audio.play();
      } else {
        const utterance = new SpeechSynthesisUtterance(payload.text || props.speakText);
        utterance.lang = navigator.language || "en-IN";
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
            void startRecording();
          }}
          onPointerUp={() => void stopRecording()}
          onPointerLeave={() => {
            if (recording) void stopRecording();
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
