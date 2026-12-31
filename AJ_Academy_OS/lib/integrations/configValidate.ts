import { trimString } from "@/lib/security/validate";
import {
  AI_DEFAULT_PROVIDERS,
  GEMINI_MODELS,
  GROK_MODELS,
  N8N_WORKFLOW_KEYS,
  OPENAI_MODELS,
  type IntegrationConfigKey,
  type N8nWorkflowMapping,
} from "@/lib/integrations/configCatalog";
import { assertPublicHostname, assertPublicHttpsUrl, parsePublicHostname, parsePublicHttpsUrl } from "@/lib/integrations/ssrf";

export type PublicConfig = Record<string, unknown>;
export type SecretInput = Record<string, string>;

function optionalSecret(value: unknown, max = 400): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export function parseConfigWrite(
  configKey: IntegrationConfigKey,
  body: Record<string, unknown>,
): { ok: true; publicConfig: PublicConfig; secrets: SecretInput } | { ok: false; error: string } {
  const secrets: SecretInput = {};
  const publicConfig: PublicConfig = {};

  if (configKey === "openai") {
    const model = trimString(body.model, 80) || "gpt-4o-mini";
    if (!(OPENAI_MODELS as readonly string[]).includes(model)) {
      return { ok: false, error: "Choose a supported OpenAI model." };
    }
    publicConfig.model = model;
    const apiKey = optionalSecret(body.api_key);
    if (apiKey) secrets.api_key = apiKey;
    return { ok: true, publicConfig, secrets };
  }

  if (configKey === "grok") {
    const model = trimString(body.model, 80) || "grok-2-latest";
    if (!(GROK_MODELS as readonly string[]).includes(model)) {
      return { ok: false, error: "Choose a supported Grok model." };
    }
    publicConfig.model = model;
    const apiKey = optionalSecret(body.api_key);
    if (apiKey) secrets.api_key = apiKey;
    return { ok: true, publicConfig, secrets };
  }

  if (configKey === "gemini") {
    const model = trimString(body.model, 80) || "gemini-2.0-flash";
    if (!(GEMINI_MODELS as readonly string[]).includes(model)) {
      return { ok: false, error: "Choose a supported Gemini model." };
    }
    publicConfig.model = model;
    const apiKey = optionalSecret(body.api_key);
    if (apiKey) secrets.api_key = apiKey;
    return { ok: true, publicConfig, secrets };
  }

  if (configKey === "ai") {
    const selected = trimString(body.default_provider, 20) || "mock";
    if (!(AI_DEFAULT_PROVIDERS as readonly string[]).includes(selected)) {
      return { ok: false, error: "Default AI provider must be mock, openai, grok, or gemini." };
    }
    publicConfig.default_provider = selected;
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
  if (configKey === "openai" || configKey === "grok" || configKey === "gemini") return hasSecrets;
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
