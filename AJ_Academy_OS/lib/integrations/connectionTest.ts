import { listProviderConfigs, readProviderSecrets } from "@/lib/integrations/configStore";
import type { IntegrationConfigKey } from "@/lib/integrations/configCatalog";
import { assertPublicHttpsUrl, parsePublicHttpsUrl, PINNED_PROVIDER_HOSTS } from "@/lib/integrations/ssrf";

export type ConnectionTestResult = {
  ok: boolean;
  live_execution: false;
  message: string;
};

type FetchLike = typeof fetch;

let fetchOverride: FetchLike | null = null;

export function setConnectionTestFetchForTests(next: FetchLike | null) {
  fetchOverride = next;
}

async function safeFetch(url: string, init: RequestInit): Promise<Response> {
  const fetcher = fetchOverride ?? fetch;
  return fetcher(url, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(8000),
  });
}

function fail(message: string): ConnectionTestResult {
  return { ok: false, live_execution: false, message };
}

function ok(message: string): ConnectionTestResult {
  return { ok: true, live_execution: false, message };
}

export async function testProviderConnection(configKey: IntegrationConfigKey): Promise<ConnectionTestResult> {
  const configs = await listProviderConfigs();
  const current = configs.find((row) => row.config_key === configKey);
  const secrets = await readProviderSecrets(configKey);
  const publicConfig = current?.public_config ?? {};

  if (configKey === "ai") {
    return ok("Default AI provider setting saved. Live Command Centre calls stay disabled until explicitly enabled.");
  }

  if (configKey === "openai") {
    const apiKey = secrets.api_key;
    if (!apiKey) return fail("Save an OpenAI API key before testing.");
    const response = await safeFetch(`https://${PINNED_PROVIDER_HOSTS.openai}/v1/models`, {
      headers: { authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) return fail(`OpenAI connection failed (${response.status}).`);
    return ok("OpenAI connection succeeded. No completion or CRM write was executed.");
  }

  if (configKey === "grok") {
    const apiKey = secrets.api_key;
    if (!apiKey) return fail("Save a Grok API key before testing.");
    const response = await safeFetch(`https://${PINNED_PROVIDER_HOSTS.grok}/v1/models`, {
      headers: { authorization: `Bearer ${apiKey}` },
    });
    if (!response.ok) return fail(`Grok connection failed (${response.status}).`);
    return ok("Grok connection succeeded. No completion or CRM write was executed.");
  }

  if (configKey === "n8n") {
    const baseUrl = typeof publicConfig.base_url === "string" ? publicConfig.base_url : "";
    if (!baseUrl) return fail("Save an n8n base URL before testing.");
    const parsed = fetchOverride ? parsePublicHttpsUrl(baseUrl, "n8n base URL") : await assertPublicHttpsUrl(baseUrl, "n8n base URL");
    if (!parsed.ok) return fail(parsed.error);
    const healthUrl = new URL("/healthz", parsed.url).toString();
    const headers: Record<string, string> = {};
    if (secrets.api_key) headers["X-N8N-API-KEY"] = secrets.api_key;
    const response = await safeFetch(healthUrl, { headers });
    if (!response.ok) {
      const fallback = await safeFetch(parsed.url.toString(), { headers });
      if (!fallback.ok) return fail(`n8n connection failed (${response.status}).`);
    }
    return ok("n8n connection succeeded. No workflow was triggered.");
  }

  if (configKey === "whatsapp") {
    const phoneId = typeof publicConfig.phone_number_id === "string" ? publicConfig.phone_number_id : "";
    if (!phoneId || !secrets.access_token) return fail("Save WhatsApp phone number ID and access token before testing.");
    const response = await safeFetch(
      `https://${PINNED_PROVIDER_HOSTS.meta}/v19.0/${encodeURIComponent(phoneId)}`,
      { headers: { authorization: `Bearer ${secrets.access_token}` } },
    );
    if (!response.ok) return fail(`WhatsApp connection failed (${response.status}).`);
    return ok("WhatsApp connection succeeded. No message was sent.");
  }

  if (configKey === "email") {
    if (publicConfig.mode === "smtp") {
      if (!publicConfig.smtp_host || !secrets.smtp_password) return fail("Save SMTP host and password before testing.");
      return ok("SMTP settings are present. No email was sent.");
    }
    if (!secrets.api_key) return fail("Save an email API key before testing.");
    const response = await safeFetch(`https://${PINNED_PROVIDER_HOSTS.resend}/domains`, {
      headers: { authorization: `Bearer ${secrets.api_key}` },
    });
    if (!response.ok) return fail(`Email connection failed (${response.status}).`);
    return ok("Email connection succeeded. No email was sent.");
  }

  if (configKey === "meta_lead_ads") {
    if (!secrets.access_token) return fail("Save a Meta access token before testing.");
    const response = await safeFetch(`https://${PINNED_PROVIDER_HOSTS.meta}/v19.0/me?fields=id`, {
      headers: { authorization: `Bearer ${secrets.access_token}` },
    });
    if (!response.ok) return fail(`Meta connection failed (${response.status}).`);
    return ok("Meta connection succeeded. No lead was imported.");
  }

  if (!secrets.signing_secret) return fail("Save a website intake signing secret before testing.");
  return ok("Website intake configuration is present. No lead was created.");
}

export function connectionTestSendsNothing(): true {
  return true;
}
