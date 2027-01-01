import { trimString } from "@/lib/security/validate";
import { isSafeModelId, isAiProviderId, normalizeModelId } from "@/lib/integrations/ai/catalog";
import { AI_DEFAULT_PROVIDERS, isAiIntegrationConfigKey, N8N_WORKFLOW_KEYS, type IntegrationConfigKey, type N8nWorkflowMapping } from "@/lib/integrations/configCatalog";
import { assertPublicHostname, assertPublicHttpsUrl, parsePublicHostname, parsePublicHttpsUrl } from "@/lib/integrations/ssrf";

export type PublicConfig = Record<string, unknown>;
export type SecretInput = Record<string, string>;

function optionalSecret(value: unknown, max = 400): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseAiModel(value: unknown): { ok: true; model: string } | { ok: false; error: string } {
  const model = normalizeModelId(trimString(value, 160));
  if (!model) return { ok: true, model: "" };
  if (!isSafeModelId(model)) return { ok: false, error: "Model ID contains unsupported characters." };
  return { ok: true, model };
}

function parseAssignment(value: unknown, label: string): { ok: true; assignment: { provider: string; model: string } } | { ok: false; error: string } {
  if (value == null || value === "") return { ok: true, assignment: { provider: "mock", model: "" } };
  if (typeof value !== "object" || Array.isArray(value)) return { ok: false, error: `${label} is invalid.` };
  const row = value as Record<string, unknown>;
  const provider = trimString(row.provider, 40) || "mock";
  if (provider !== "mock" && provider !== "browser" && !isAiProviderId(provider)) {
    return { ok: false, error: `${label} provider is not supported.` };
  }
  const model = parseAiModel(row.model);
  if (!model.ok) return model;
  return { ok: true, assignment: { provider, model: model.model } };
}

export function parseConfigWrite(
  configKey: IntegrationConfigKey,
  body: Record<string, unknown>,
): { ok: true; publicConfig: PublicConfig; secrets: SecretInput } | { ok: false; error: string } {
  const secrets: SecretInput = {};
  const publicConfig: PublicConfig = {};

  if (isAiIntegrationConfigKey(configKey)) {
    const model = parseAiModel(body.model);
    if (!model.ok) return model;
    if (model.model) publicConfig.model = model.model;
    if (body.enabled !== undefined) publicConfig.enabled = body.enabled !== false && body.enabled !== "false";
    if (configKey === "custom") {
      const baseUrl = trimString(body.base_url, 300);
      if (baseUrl) {
        const parsed = parsePublicHttpsUrl(baseUrl, "Custom API base URL");
        if (!parsed.ok) return parsed;
        publicConfig.base_url = parsed.url.toString().replace(/\/$/, "");
      }
    }
    const apiKey = optionalSecret(body.api_key);
    if (apiKey) secrets.api_key = apiKey;
    return { ok: true, publicConfig, secrets };
  }

  if (configKey === "ai") {
    const selected = trimString(body.default_provider, 40) || "mock";
    if (!(AI_DEFAULT_PROVIDERS as readonly string[]).includes(selected)) {
      return { ok: false, error: "Default AI provider is not supported." };
    }
    publicConfig.default_provider = selected;
    for (const [field, label] of [
      ["conversation", "Conversation model"],
      ["intent", "Intent model"],
      ["transcription", "Voice transcription model"],
      ["speech", "Voice response model"],
      ["fallback", "Fallback model"],
    ] as const) {
      if (body[field] !== undefined) {
        const parsed = parseAssignment(body[field], label);
        if (!parsed.ok) return parsed;
        publicConfig[field] = parsed.assignment;
      }
    }
    for (const field of [
      "max_output_tokens",
      "request_timeout_ms",
      "per_user_rate_limit",
      "daily_usage_limit",
      "monthly_usage_limit",
    ] as const) {
      if (body[field] !== undefined && body[field] !== "") {
        const value = Number(body[field]);
        if (!Number.isFinite(value)) return { ok: false, error: `${field} must be a number.` };
        publicConfig[field] = value;
      }
    }
    if (body.live_ai_pilot_enabled !== undefined) {
      publicConfig.live_ai_pilot_enabled = body.live_ai_pilot_enabled === true || body.live_ai_pilot_enabled === "true";
    }
    if (typeof body.guru_vocabulary === "string" && body.guru_vocabulary.trim()) {
      try {
        const parsed = JSON.parse(body.guru_vocabulary) as unknown;
        if (!Array.isArray(parsed)) return { ok: false, error: "GURU vocabulary must be a JSON array." };
        publicConfig.guru_vocabulary = parsed;
      } catch {
        return { ok: false, error: "GURU vocabulary must be valid JSON." };
      }
    }
    return { ok: true, publicConfig, secrets };
  }

  if (configKey === "n8n") {
    const baseUrl = trimString(body.base_url, 300);
    if (baseUrl) {
      const parsed = parsePublicHttpsUrl(baseUrl, "n8n base URL");
      if (!parsed.ok) return parsed;
      publicConfig.base_url = parsed.url.toString().replace(/\/$/, "");
    }
    publicConfig.callback_path = "/api/v1/integrations/n8n/callback";
    const workflows: N8nWorkflowMapping[] = [];
    const rawWorkflows = Array.isArray(body.workflows) ? body.workflows : [];
    for (const key of N8N_WORKFLOW_KEYS) {
      const match = rawWorkflows.find(
        (item) => item && typeof item === "object" && (item as { key?: unknown }).key === key,
      ) as Record<string, unknown> | undefined;
      const name = trimString(match?.name, 120) || key;
      const webhook = trimString(match?.webhook_url, 400);
      if (webhook) {
        const parsed = parsePublicHttpsUrl(webhook, `${key} webhook URL`);
        if (!parsed.ok) return parsed;
        workflows.push({ key, name, webhook_url: parsed.url.toString() });
      } else {
        workflows.push({ key, name, webhook_url: "" });
      }
    }
    publicConfig.workflows = workflows;
    publicConfig.allowed_actions = [...N8N_WORKFLOW_KEYS];
    const apiKey = optionalSecret(body.api_key);
    const signingSecret = optionalSecret(body.signing_secret);
    if (apiKey) secrets.api_key = apiKey;
    if (signingSecret) secrets.signing_secret = signingSecret;
    return { ok: true, publicConfig, secrets };
  }

  if (configKey === "whatsapp") {
    publicConfig.phone_number_id = trimString(body.phone_number_id, 80);
    publicConfig.business_account_id = trimString(body.business_account_id, 80);
    const accessToken = optionalSecret(body.access_token);
    if (accessToken) secrets.access_token = accessToken;
    return { ok: true, publicConfig, secrets };
  }

  if (configKey === "email") {
    const mode = trimString(body.mode, 20) || "resend";
    if (!["resend", "smtp"].includes(mode)) return { ok: false, error: "Email mode must be resend or smtp." };
    publicConfig.mode = mode;
    publicConfig.from_address = trimString(body.from_address, 200);
    publicConfig.smtp_user = trimString(body.smtp_user, 200);
    const smtpHost = trimString(body.smtp_host, 200);
    if (smtpHost) {
      const parsedHost = parsePublicHostname(smtpHost, "SMTP host");
      if (!parsedHost.ok) return parsedHost;
      publicConfig.smtp_host = parsedHost.url.hostname;
    } else {
      publicConfig.smtp_host = "";
    }
    const smtpPort = trimString(body.smtp_port, 8) || "587";
    if (!/^\d{2,5}$/.test(smtpPort)) return { ok: false, error: "SMTP port must be a number." };
    publicConfig.smtp_port = smtpPort;
    const apiKey = optionalSecret(body.api_key);
    const smtpPassword = optionalSecret(body.smtp_password);
    if (apiKey) secrets.api_key = apiKey;
    if (smtpPassword) secrets.smtp_password = smtpPassword;
    return { ok: true, publicConfig, secrets };
  }

  if (configKey === "meta_lead_ads") {
    publicConfig.app_id = trimString(body.app_id, 80);
    publicConfig.page_id = trimString(body.page_id, 80);
    const accessToken = optionalSecret(body.access_token);
    const appSecret = optionalSecret(body.app_secret);
    if (accessToken) secrets.access_token = accessToken;
    if (appSecret) secrets.app_secret = appSecret;
    return { ok: true, publicConfig, secrets };
  }

  publicConfig.inbound_path = "/api/v1/integrations/leads/intake";
  const allowedOrigin = trimString(body.allowed_origin, 200);
  if (allowedOrigin) {
    const parsedOrigin = parsePublicHttpsUrl(allowedOrigin, "Allowed origin");
    if (!parsedOrigin.ok) return parsedOrigin;
    publicConfig.allowed_origin = parsedOrigin.url.origin;
  } else {
    publicConfig.allowed_origin = "";
  }
  const signingSecret = optionalSecret(body.signing_secret);
  if (signingSecret) secrets.signing_secret = signingSecret;
  return { ok: true, publicConfig, secrets };
}

export async function validateSavedPublicConfig(
  configKey: IntegrationConfigKey,
  publicConfig: PublicConfig,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (configKey === "custom") {
    const baseUrl = typeof publicConfig.base_url === "string" ? publicConfig.base_url : "";
    if (baseUrl) {
      const parsed = await assertPublicHttpsUrl(baseUrl, "Custom API base URL");
      if (!parsed.ok) return parsed;
    }
  }
  if (configKey === "n8n") {
    const baseUrl = typeof publicConfig.base_url === "string" ? publicConfig.base_url : "";
    if (baseUrl) {
      const parsed = await assertPublicHttpsUrl(baseUrl, "n8n base URL");
      if (!parsed.ok) return parsed;
    }
    const workflows = Array.isArray(publicConfig.workflows) ? publicConfig.workflows : [];
    for (const item of workflows) {
      if (!item || typeof item !== "object") continue;
      const webhook = typeof (item as { webhook_url?: unknown }).webhook_url === "string" ? (item as { webhook_url: string }).webhook_url : "";
      if (!webhook) continue;
      const parsed = await assertPublicHttpsUrl(webhook, "n8n webhook URL");
      if (!parsed.ok) return parsed;
    }
  }
  if (configKey === "email" && typeof publicConfig.smtp_host === "string" && publicConfig.smtp_host) {
    const parsed = await assertPublicHostname(publicConfig.smtp_host, "SMTP host");
    if (!parsed.ok) return parsed;
  }
  if (configKey === "website" && typeof publicConfig.allowed_origin === "string" && publicConfig.allowed_origin) {
    const parsed = await assertPublicHttpsUrl(publicConfig.allowed_origin, "Allowed origin");
    if (!parsed.ok) return parsed;
  }
  return { ok: true };
}

export function publicConfigLooksConfigured(configKey: IntegrationConfigKey, publicConfig: PublicConfig, hasSecrets: boolean): boolean {
  if (configKey === "ai") return true;
  if (isAiIntegrationConfigKey(configKey)) {
    if (configKey === "custom") return Boolean(publicConfig.base_url) && hasSecrets;
    return hasSecrets;
  }
  if (configKey === "n8n") return Boolean(publicConfig.base_url) && hasSecrets;
  if (configKey === "whatsapp") return Boolean(publicConfig.phone_number_id) && hasSecrets;
  if (configKey === "email") {
    return publicConfig.mode === "smtp"
      ? Boolean(publicConfig.smtp_host) && hasSecrets
      : hasSecrets;
  }
  if (configKey === "meta_lead_ads") return Boolean(publicConfig.app_id) && hasSecrets;
  return hasSecrets;
}
