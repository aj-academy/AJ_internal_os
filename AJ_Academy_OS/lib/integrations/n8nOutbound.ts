import { createHmac, randomUUID } from "node:crypto";
import { getCachedN8nRuntimeConfig, getCachedN8nSigningSecret, hydrateIntegrationRuntimeSecrets } from "@/lib/integrations/runtimeSecrets";
import { fetchPublicHttps } from "@/lib/integrations/ssrf";

export type N8nOutboundResult = {
  workflow_triggered: boolean;
  mocked: boolean;
  idempotency_key: string;
  status: "blocked" | "completed" | "failed";
  note: string;
};

const seen = new Set<string>();

function outboundAllowed(): boolean {
  return (process.env.AJ_INTEGRATION_OUTBOUND_AUTOMATION || "").trim().toLowerCase() === "true";
}

export async function executeRegisteredN8nWorkflow(input: {
  workflowKey: string;
  payload: Record<string, unknown>;
  idempotencyKey?: string;
}): Promise<N8nOutboundResult> {
  await hydrateIntegrationRuntimeSecrets();
  const runtime = getCachedN8nRuntimeConfig();
  const idempotency_key = input.idempotencyKey || randomUUID();
  if (seen.has(idempotency_key)) {
    return {
      workflow_triggered: false,
      mocked: true,
      idempotency_key,
      status: "completed",
      note: "Duplicate workflow execution was ignored.",
    };
  }
  if (!runtime.allowedActions.includes(input.workflowKey)) {
    return {
      workflow_triggered: false,
      mocked: true,
      idempotency_key,
      status: "blocked",
      note: "That n8n workflow is not in the registered action scopes.",
    };
  }
  const mapping = runtime.workflows.find((item) => item.key === input.workflowKey);
  if (!runtime.enabled || !runtime.ready || !mapping?.webhook_url) {
    return {
      workflow_triggered: false,
      mocked: true,
      idempotency_key,
      status: "blocked",
      note: "n8n is disabled, disconnected, or missing a registered webhook mapping.",
    };
  }
  if (!outboundAllowed()) {
    seen.add(idempotency_key);
    return {
      workflow_triggered: false,
      mocked: true,
      idempotency_key,
      status: "blocked",
      note: "Approved. Outbound n8n execution stays disabled until AJ_INTEGRATION_OUTBOUND_AUTOMATION=true.",
    };
  }
  const secret = getCachedN8nSigningSecret();
  if (!secret) {
    return {
      workflow_triggered: false,
      mocked: true,
      idempotency_key,
      status: "blocked",
      note: "n8n signing secret is missing, so the workflow was not called.",
    };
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
    seen.add(idempotency_key);
    if (!response.ok) {
      return {
        workflow_triggered: false,
        mocked: false,
        idempotency_key,
        status: "failed",
        note: `n8n workflow failed (${response.status}).`,
      };
    }
    return {
      workflow_triggered: true,
      mocked: false,
      idempotency_key,
      status: "completed",
      note: "Registered n8n workflow accepted the signed request.",
    };
  } catch (error) {
    return {
      workflow_triggered: false,
      mocked: false,
      idempotency_key,
      status: "failed",
      note: error instanceof Error ? error.message : "n8n workflow failed.",
    };
  }
}

export function resetN8nOutboundForTests() {
  seen.clear();
}
