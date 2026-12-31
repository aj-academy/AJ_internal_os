import { createAdminClient } from "@/lib/supabase/admin";
import type { N8nOutboundResult } from "@/lib/integrations/n8nOutbound";

type ClaimRow = {
  claimed: boolean;
  duplicate: boolean;
  status: N8nOutboundResult["status"] | "pending";
  result: N8nOutboundResult | null;
};

const memoryClaims = new Map<string, { status: ClaimRow["status"]; result: N8nOutboundResult | null }>();
let memoryOnly = false;

export function setN8nIdempotencyMemoryForTests(enabled: boolean) {
  memoryOnly = enabled;
}

export function resetN8nIdempotencyForTests() {
  memoryClaims.clear();
  memoryOnly = true;
}

function shouldUseMemoryPersist(): boolean {
  if (memoryOnly) return true;
  if ((process.env.AJ_GURU_WORKFLOW_PERSIST || "").trim().toLowerCase() === "memory") return true;
  return !(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function asResult(value: unknown, key: string): N8nOutboundResult | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const status = row.status === "failed" || row.status === "blocked" || row.status === "completed" ? row.status : "blocked";
  return {
    workflow_triggered: row.workflow_triggered === true,
    mocked: row.mocked !== false,
    idempotency_key: typeof row.idempotency_key === "string" ? row.idempotency_key : key,
    status,
    note: typeof row.note === "string" ? row.note : "Duplicate workflow execution was ignored.",
  };
}

export async function claimWorkflowIdempotency(input: {
  key: string;
  workflowKey: string;
  actionId?: string | null;
}): Promise<ClaimRow> {
  if (shouldUseMemoryPersist()) {
    const existing = memoryClaims.get(input.key);
    if (existing) {
      return { claimed: false, duplicate: true, status: existing.status, result: existing.result };
    }
    memoryClaims.set(input.key, { status: "pending", result: null });
    return { claimed: true, duplicate: false, status: "pending", result: null };
  }

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("aj_guru_claim_workflow_idempotency", {
      p_key: input.key,
      p_workflow_key: input.workflowKey,
      p_action_id: input.actionId || null,
    });
    if (error) {
      return { claimed: false, duplicate: false, status: "blocked", result: null };
    }
    const payload = (data ?? {}) as Record<string, unknown>;
    return {
      claimed: payload.claimed === true,
      duplicate: payload.duplicate === true,
      status: payload.status === "pending" || payload.status === "completed" || payload.status === "failed" || payload.status === "blocked"
        ? payload.status
        : "blocked",
      result: asResult(payload.result, input.key),
    };
  } catch {
    return { claimed: false, duplicate: false, status: "blocked", result: null };
  }
}

export async function completeWorkflowIdempotency(key: string, result: N8nOutboundResult): Promise<void> {
  if (shouldUseMemoryPersist()) {
    memoryClaims.set(key, { status: result.status, result });
    return;
  }
  try {
    const admin = createAdminClient();
    await admin.rpc("aj_guru_complete_workflow_idempotency", {
      p_key: key,
      p_status: result.status,
      p_workflow_triggered: result.workflow_triggered,
      p_result: result,
    });
  } catch {
    // Fail closed: later claims see a pending or missing completion and do not re-fire.
  }
}
