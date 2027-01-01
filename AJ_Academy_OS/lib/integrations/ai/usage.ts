import { createAdminClient } from "@/lib/supabase/admin";
import { isIntegrationConfigMemoryEnabled } from "@/lib/integrations/configStore";
import type { AiCostControls } from "./types";

type UsageEvent = {
  userId: string;
  createdAt: number;
};

const memoryEvents: UsageEvent[] = [];

function startOfUtcDay(now = Date.now()): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function startOfUtcMonth(now = Date.now()): number {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1);
}

export function resetAiUsageForTests() {
  memoryEvents.length = 0;
}

export async function assertAiUsageAllowed(userId: string, controls: AiCostControls): Promise<{ ok: true } | { ok: false; error: string }> {
  const now = Date.now();
  const minuteAgo = now - 60_000;
  let recent = 0;
  let daily = 0;
  let monthly = 0;

  if (isIntegrationConfigMemoryEnabled()) {
    for (const event of memoryEvents) {
      if (event.userId !== userId) continue;
      if (event.createdAt >= minuteAgo) recent += 1;
      if (event.createdAt >= startOfUtcDay(now)) daily += 1;
      if (event.createdAt >= startOfUtcMonth(now)) monthly += 1;
    }
  } else {
    try {
      const admin = createAdminClient();
      const monthStart = new Date(startOfUtcMonth(now)).toISOString();
      const { data, error } = await admin
        .from("aj_ai_usage_events")
        .select("user_id,created_at")
        .eq("brand", "aj")
        .eq("user_id", userId)
        .gte("created_at", monthStart);
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        const created = Date.parse(String(row.created_at));
        if (!Number.isFinite(created)) continue;
        if (created >= minuteAgo) recent += 1;
        if (created >= startOfUtcDay(now)) daily += 1;
        monthly += 1;
      }
    } catch {
      for (const event of memoryEvents) {
        if (event.userId !== userId) continue;
        if (event.createdAt >= minuteAgo) recent += 1;
        if (event.createdAt >= startOfUtcDay(now)) daily += 1;
        if (event.createdAt >= startOfUtcMonth(now)) monthly += 1;
      }
    }
  }

  if (recent >= controls.per_user_rate_limit) return { ok: false, error: "Per-user rate limit reached." };
  if (daily >= controls.daily_usage_limit) return { ok: false, error: "Daily usage limit reached." };
  if (monthly >= controls.monthly_usage_limit) return { ok: false, error: "Monthly usage limit reached." };
  return { ok: true };
}

export async function recordAiUsage(input: {
  userId: string;
  provider: string;
  model: string;
  task: string;
  promptTokens?: number | null;
  completionTokens?: number | null;
  estimatedCostUsd?: number | null;
}): Promise<void> {
  memoryEvents.push({ userId: input.userId, createdAt: Date.now() });
  if (isIntegrationConfigMemoryEnabled()) return;
  try {
    const admin = createAdminClient();
    await admin.from("aj_ai_usage_events").insert({
      brand: "aj",
      user_id: input.userId,
      provider: input.provider,
      model_id: input.model,
      task: input.task,
      prompt_tokens: input.promptTokens ?? null,
      completion_tokens: input.completionTokens ?? null,
      estimated_cost_usd: input.estimatedCostUsd ?? null,
    });
  } catch {
    // Usage persistence is best-effort when the additive table is not yet applied.
  }
}

export function estimateCostUsd(input: {
  promptTokens?: number | null;
  completionTokens?: number | null;
  inputPricePerMillion?: number | null;
  outputPricePerMillion?: number | null;
}): number | null {
  if (!input.inputPricePerMillion && !input.outputPricePerMillion) return null;
  const prompt = ((input.promptTokens ?? 0) / 1_000_000) * (input.inputPricePerMillion ?? 0);
  const completion = ((input.completionTokens ?? 0) / 1_000_000) * (input.outputPricePerMillion ?? 0);
  return Number((prompt + completion).toFixed(6));
}
