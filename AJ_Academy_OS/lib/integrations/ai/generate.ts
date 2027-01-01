import { classifyProviderHttpError, readSafeErrorBody } from "./errors";
import { aiFetch, joinProviderUrl, providerHeaders } from "./http";
import { AI_PROVIDER_DEFINITIONS } from "./catalog";
import { geminiAudioApiForModel } from "./models";
import type { AiProviderId } from "./types";
import { GURU_MASTER_INSTRUCTIONS, GURU_TRANSCRIPTION_INSTRUCTIONS } from "@/lib/guru/command-centre/masterInstructions";

export type AiGenerateResult = {
  text: string;
  promptTokens: number | null;
  completionTokens: number | null;
};

function tokenCount(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function generateAiText(input: {
  provider: AiProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  prompt: string;
  json?: boolean;
  jsonSchema?: Record<string, unknown>;
  maxOutputTokens: number;
  timeoutMs: number;
  system?: string;
}): Promise<AiGenerateResult> {
  const family = AI_PROVIDER_DEFINITIONS[input.provider].family;
  const system = input.system ?? GURU_MASTER_INSTRUCTIONS;

  if (family === "gemini") {
    const response = await aiFetch(
      joinProviderUrl(input.baseUrl, `/models/${encodeURIComponent(input.model)}:generateContent`),
      {
        method: "POST",
        headers: providerHeaders(input.provider, input.apiKey),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: "user", parts: [{ text: input.prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: input.maxOutputTokens,
            ...(input.json ? { responseMimeType: "application/json" } : {}),
            ...(input.json && input.jsonSchema ? { responseSchema: input.jsonSchema } : {}),
          },
        }),
      },
      input.timeoutMs,
    );
    if (!response.ok) {
      throw new Error(classifyProviderHttpError(response.status, await readSafeErrorBody(response)).message);
    }
    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    };
    const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
    if (!text) throw new Error("Provider returned an empty response.");
    return {
      text,
      promptTokens: tokenCount(payload.usageMetadata?.promptTokenCount),
      completionTokens: tokenCount(payload.usageMetadata?.candidatesTokenCount),
    };
  }

  if (family === "anthropic") {
    const response = await aiFetch(
      joinProviderUrl(input.baseUrl, "/messages"),
      {
        method: "POST",
        headers: providerHeaders(input.provider, input.apiKey),
        body: JSON.stringify({
          model: input.model,
          max_tokens: input.maxOutputTokens,
          temperature: 0.2,
          system,
          messages: [{ role: "user", content: input.prompt }],
        }),
      },
      input.timeoutMs,
    );
    if (!response.ok) {
      throw new Error(classifyProviderHttpError(response.status, await readSafeErrorBody(response)).message);
    }
    const payload = (await response.json()) as {
      content?: Array<{ type?: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = payload.content?.filter((part) => part.type === "text").map((part) => part.text ?? "").join("").trim();
    if (!text) throw new Error("Provider returned an empty response.");
    return {
      text,
      promptTokens: tokenCount(payload.usage?.input_tokens),
      completionTokens: tokenCount(payload.usage?.output_tokens),
    };
  }

  const response = await aiFetch(
    joinProviderUrl(input.baseUrl, "/chat/completions"),
    {
      method: "POST",
      headers: providerHeaders(input.provider, input.apiKey),
      body: JSON.stringify({
        model: input.model,
        temperature: 0.2,
        max_tokens: input.maxOutputTokens,
        ...(input.json
          ? input.jsonSchema
            ? { response_format: { type: "json_schema", json_schema: { name: "guru_intent", schema: input.jsonSchema } } }
            : { response_format: { type: "json_object" } }
          : {}),
        messages: [
          { role: "system", content: system },
          { role: "user", content: input.prompt },
        ],
      }),
    },
    input.timeoutMs,
  );
  if (!response.ok) {
    throw new Error(classifyProviderHttpError(response.status, await readSafeErrorBody(response)).message);
  }
  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
    usage?: { prompt_tokens?: number; completion_tokens?: number };
  };
  const text = payload.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("Provider returned an empty response.");
  return {
    text,
    promptTokens: tokenCount(payload.usage?.prompt_tokens),
    completionTokens: tokenCount(payload.usage?.completion_tokens),
  };
}

export async function transcribeAiAudio(input: {
  provider: AiProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  audio: Buffer;
  mimeType: string;
  timeoutMs: number;
}): Promise<string> {
  const family = AI_PROVIDER_DEFINITIONS[input.provider].family;
  if (family === "gemini") {
    if (geminiAudioApiForModel(input.model) === "unsupported") {
      throw new Error("The selected Gemini model cannot transcribe audio.");
    }
    const mimeType = normalizeAudioMime(input.mimeType);
    const response = await aiFetch(
      joinProviderUrl(input.baseUrl, `/models/${encodeURIComponent(input.model)}:generateContent`),
      {
        method: "POST",
        headers: providerHeaders(input.provider, input.apiKey),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: GURU_TRANSCRIPTION_INSTRUCTIONS }] },
          contents: [
            {
              role: "user",
              parts: [
                { text: "Return only the transcript of this recording." },
                { inline_data: { mime_type: mimeType, data: input.audio.toString("base64") } },
              ],
            },
          ],
          generationConfig: { temperature: 0, maxOutputTokens: 2048 },
        }),
      },
      Math.max(input.timeoutMs, 30000),
    );
    if (!response.ok) {
      throw new Error(classifyProviderHttpError(response.status, await readSafeErrorBody(response)).message);
    }
    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join("").trim();
    if (!text) throw new Error("Provider returned an empty transcript.");
    return text;
  }

  if (family === "anthropic") {
    throw new Error("This provider does not expose a speech-to-text endpoint.");
  }

  const form = new FormData();
  form.set("model", input.model);
  form.set("prompt", "Preserve Tamil, English, Tanglish, Hindi, names, phones, dates, amounts, and college names. Do not translate business details.");
  form.set("file", new Blob([new Uint8Array(input.audio)], { type: input.mimeType || "audio/webm" }), "speech.webm");
  const headers = providerHeaders(input.provider, input.apiKey);
  delete headers["content-type"];
  const response = await aiFetch(
    joinProviderUrl(input.baseUrl, "/audio/transcriptions"),
    { method: "POST", headers, body: form },
    input.timeoutMs,
  );
  if (!response.ok) {
    throw new Error(classifyProviderHttpError(response.status, await readSafeErrorBody(response)).message);
  }
  const payload = (await response.json()) as { text?: string };
  if (!payload.text?.trim()) throw new Error("Provider returned an empty transcript.");
  return payload.text.trim();
}

function normalizeAudioMime(mimeType: string): string {
  const value = (mimeType || "audio/wav").split(";")[0].trim().toLowerCase();
  if (value === "audio/mp3") return "audio/mpeg";
  if (value === "audio/x-wav" || value === "audio/wave") return "audio/wav";
  return value || "audio/wav";
}

export async function speakAiText(input: {
  provider: AiProviderId;
  apiKey: string;
  baseUrl: string;
  model: string;
  text: string;
  timeoutMs: number;
}): Promise<{ audio: Buffer; mimeType: string }> {
  const family = AI_PROVIDER_DEFINITIONS[input.provider].family;
  if (family !== "openai") {
    throw new Error("This provider does not expose a text-to-speech endpoint.");
  }
  const response = await aiFetch(
    joinProviderUrl(input.baseUrl, "/audio/speech"),
    {
      method: "POST",
      headers: providerHeaders(input.provider, input.apiKey),
      body: JSON.stringify({ model: input.model, voice: "alloy", input: input.text }),
    },
    input.timeoutMs,
  );
  if (!response.ok) {
    throw new Error(classifyProviderHttpError(response.status, await readSafeErrorBody(response)).message);
  }
  return { audio: Buffer.from(await response.arrayBuffer()), mimeType: "audio/mpeg" };
}
