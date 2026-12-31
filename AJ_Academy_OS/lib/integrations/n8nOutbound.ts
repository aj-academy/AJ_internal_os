import { createHmac, randomUUID } from "node:crypto";
import { getCachedN8nRuntimeConfig, getCachedN8nSigningSecret, hydrateIntegrationRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import { fetchPublicHttps } from "@/lib/integrations/ssrf";
import {
  claimWorkflowIdempotency,
  completeWorkflowIdempotency,
  resetN8nIdempotencyForTests,
} from "@/lib/integrations/n8nIdempotency";

export type N8nOutboundResult = {
  workflow_triggered: boolean;
  mocked: boolean;
  idempotency_key: string;
  status: "blocked" | "completed" | "failed";
  note: string;
};

function outboundAllowed(): boolean {
  return (process.env.AJ_INTEGRATION_OUTBOUND_AUTOMATION || "").trim().toLowerCase() === "true";
}

function duplicateResult(key: string, prior: N8nOutboundResult | null): N8nOutboundResult {
  return {
    workflow_triggered: false,
    mocked: true,
    idempotency_key: key,
    status: prior?.status ?? "completed",
    note: "Duplicate workflow execution was ignored.",
  };
}

export async function executeRegisteredN8nWorkflow(input: {
  workflowKey: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
  actionId?: string | null;
}): Promise<N8nOutboundResult> {
  await hydrateIntegrationRuntimeSecrets();
  const runtime = getCachedN8nRuntimeConfig();
  const idempotency_key = input.idempotencyKey || randomUUID();
  const claim = await claimWorkflowIdempotency({
    key: idempotency_key,
    workflowKey: input.workflowKey,
    actionId: input.actionId ?? (typeof input.payload.action_id === "string" ? input.payload.action_id : null),
  });
  if (claim.duplicate) return duplicateResult(idempotency_key, claim.result);
  if (!claim.claimed) {
    return {
      workflow_triggered: false,
      mocked: true,
      idempotency_key,
      status: "blocked",
      note: "Workflow idempotency could not be claimed, so the workflow was not called.",
    };
  }

  const finish = async (result: N8nOutboundResult) => {
    await completeWorkflowIdempotency(idempotency_key, result);
    return result;
  };

  if (!runtime.allowedActions.includes(input.workflowKey)) {
    return finish({
      workflow_triggered: false,
      mocked: true,
      idempotency_key,
      status: "blocked",
      note: "That n8n workflow is not in the registered action scopes.",
    });
  }
  const mapping = runtime.workflows.find((item) => item.key === input.workflowKey);
  if (!runtime.enabled || !runtime.ready || !mapping?.webhook_url) {
    return finish({
      workflow_triggered: false,
      mocked: true,
      idempotency_key,
      status: "blocked",
      note: "n8n is disabled, disconnected, or missing a registered webhook mapping.",
    });
  }
  if (!outboundAllowed()) {
    return finish({
      workflow_triggered: false,
      mocked: true,
      idempotency_key,
      status: "blocked",
      note: "Approved. Outbound n8n execution stays disabled until AJ_INTEGRATION_OUTBOUND_AUTOMATION=true.",
    });
  }
  const secret = getCachedN8nSigningSecret();
  if (!secret) {
    return finish({
      workflow_triggered: false,
      mocked: true,
      idempotency_key,
      status: "blocked",
      note: "n8n signing secret is missing, so the workflow was not called.",
    });
  }
  const body = JSON.stringify({
    workflow: input.workflowKey,
    idempotency_key,
    payload: input.payload,
  });
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  try {
    const response = await fetchPublicHttps(
      mapping.webhook_url,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-aj-signature": `sha256=${signature}`,
          "x-aj-idempotency-key": idempotency_key,
        },
        body,
      },
      "n8n webhook URL",
    );
    if (!response.ok) {
      return finish({
        workflow_triggered: false,
        mocked: false,
        idempotency_key,
        status: "failed",
        note: `n8n workflow failed (${response.status}).`,
      });
    }
    return finish({
      workflow_triggered: true,
      mocked: false,
      idempotency_key,
      status: "completed",
      note: "Registered n8n workflow accepted the signed request.",
    });
  } catch (error) {
    return finish({
      workflow_triggered: false,
      mocked: false,
      idempotency_key,
      status: "failed",
      note: error instanceof Error ? error.message : "n8n workflow failed.",
    });
  }
}

export function resetN8nOutboundForTests() {
  resetN8nIdempotencyForTests();
}
