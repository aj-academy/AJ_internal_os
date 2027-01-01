import type { DiscoveredModel } from "./types";

export type GeminiAudioApi = "generateContent" | "unsupported";

export function geminiModelLikelySupportsAudio(modelId: string): boolean {
  const id = modelId.toLowerCase();
  if (!id || /embed|imagen|veo|tts|aqa|gecko/.test(id)) return false;
  return /flash|pro|audio|live|transcribe|native/.test(id);
}

export function geminiAudioApiForModel(modelId: string): GeminiAudioApi {
  const id = modelId.toLowerCase();
  if (/embed|imagen|veo|tts/.test(id)) return "unsupported";
  return "generateContent";
}

export function pickPreferredGeminiTranscriptionModel(models: DiscoveredModel[], assigned?: string): string {
  if (assigned && geminiModelLikelySupportsAudio(assigned)) return assigned;
  const ranked = models
    .filter((model) => !model.deprecated && geminiModelLikelySupportsAudio(model.id))
    .sort((a, b) => score(b.id) - score(a.id));
  return ranked[0]?.id || assigned || "";
}

function score(modelId: string): number {
  const id = modelId.toLowerCase();
  if (id.includes("transcribe")) return 50;
  if (id.includes("2.5") && id.includes("flash")) return 40;
  if (id.includes("2.0") && id.includes("flash")) return 30;
  if (id.includes("flash")) return 20;
  if (id.includes("pro")) return 10;
  return 1;
}

export function listGeminiAudioCandidates(models: DiscoveredModel[]): DiscoveredModel[] {
  return models.filter((model) => geminiModelLikelySupportsAudio(model.id));
}
