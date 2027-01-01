import type { IntegrationCardId } from "@/components/integrations/integrationUi";
import type { AiProviderId } from "@/lib/integrations/ai/types";

type LogoId = IntegrationCardId | AiProviderId;

const LOGO_STYLES: Record<string, { bg: string; fg: string; mark: string }> = {
  ai: { bg: "#fff7e0", fg: "#8a6d12", mark: "AI" },
  n8n: { bg: "#fff1ea", fg: "#e03c31", mark: "n8n" },
  whatsapp: { bg: "#e8f8ee", fg: "#128C7E", mark: "WA" },
  email: { bg: "#eef4ff", fg: "#3b6cb7", mark: "@" },
  meta_lead_ads: { bg: "#e8f1ff", fg: "#1877F2", mark: "f" },
  website: { bg: "#f4efe4", fg: "#6b5d4d", mark: "Web" },
  linkedin: { bg: "#e8f3fb", fg: "#0A66C2", mark: "in" },
  social_media: { bg: "#f6eef8", fg: "#7c3aed", mark: "Soc" },
  gemini: { bg: "#eef4ff", fg: "#1a73e8", mark: "Ge" },
  openai: { bg: "#f3f4f6", fg: "#111827", mark: "OA" },
  grok: { bg: "#111827", fg: "#ffffff", mark: "xAI" },
  groq: { bg: "#fff4e8", fg: "#f55036", mark: "Gq" },
  anthropic: { bg: "#f6efe6", fg: "#d97706", mark: "Cl" },
  openrouter: { bg: "#eef2ff", fg: "#4f46e5", mark: "OR" },
  deepseek: { bg: "#e8f0ff", fg: "#4d6bfe", mark: "DS" },
  mistral: { bg: "#fff4e5", fg: "#f97316", mark: "Mi" },
  nvidia: { bg: "#eef8e8", fg: "#76b900", mark: "NV" },
  custom: { bg: "#f4efe4", fg: "#8a6d12", mark: "API" },
};

export function IntegrationLogo({ id, size = "md" }: { id: LogoId; size?: "sm" | "md" }) {
  const style = LOGO_STYLES[id] ?? { bg: "#f4efe4", fg: "#6b5d4d", mark: "•" };
  const box = size === "sm" ? "h-8 w-8 text-[10px]" : "h-11 w-11 text-xs";
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center rounded-2xl font-semibold tracking-tight ${box}`}
      style={{ backgroundColor: style.bg, color: style.fg }}
    >
      {style.mark}
    </span>
  );
}
