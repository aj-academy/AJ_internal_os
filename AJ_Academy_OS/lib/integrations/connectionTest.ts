import nodemailer from "nodemailer";
import { testAiProviderConnection } from "@/lib/integrations/ai/connection";
import { isAiProviderId } from "@/lib/integrations/ai/catalog";
import { setAiFetchForTests } from "@/lib/integrations/ai/http";
import { listProviderConfigs, readProviderSecrets } from "@/lib/integrations/configStore";
import type { IntegrationConfigKey } from "@/lib/integrations/configCatalog";
import { fetchPublicHttps, parsePublicHttpsUrl, PINNED_PROVIDER_HOSTS } from "@/lib/integrations/ssrf";

export type ConnectionTestResult = {
  ok: boolean;
  live_execution: false;
  message: string;
};

type FetchLike = typeof fetch;

let fetchOverride: FetchLike | null = null;
let smtpVerifyOverride: (() => Promise<void>) | null = null;

export function setConnectionTestFetchForTests(next: FetchLike | null) {
  fetchOverride = next;
  setAiFetchForTests(next);
}

export function setSmtpVerifyForTests(next: (() => Promise<void>) | null) {
  smtpVerifyOverride = next;
}

async function safeFetch(url: string, init: RequestInit): Promise<Response> {
  if (fetchOverride) {
    return fetchOverride(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
  }
  return fetchPublicHttps(url, init, "Connection URL");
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

  if (isAiProviderId(configKey)) {
    const result = await testAiProviderConnection(configKey);
    return { ok: result.ok, live_execution: false, message: result.message };
  }

  if (configKey === "n8n") {
    const baseUrl = typeof publicConfig.base_url === "string" ? publicConfig.base_url : "";
    if (!baseUrl) return fail("Save an n8n base URL before testing.");
    const parsed = parsePublicHttpsUrl(baseUrl, "n8n base URL");
    if (!parsed.ok) return fail(parsed.error);
    const headers: Record<string, string> = {};
    if (secrets.api_key) headers["X-N8N-API-KEY"] = secrets.api_key;
    if (secrets.api_key) {
      const workflowsUrl = new URL("/api/v1/workflows", parsed.url).toString();
      const workflowResponse = await safeFetch(workflowsUrl, { headers });
      if (workflowResponse.ok) {
        return ok("n8n authentication and workflow listing succeeded. No workflow was triggered.");
      }
    }
    const healthUrl = new URL("/healthz", parsed.url).toString();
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
      const host = typeof publicConfig.smtp_host === "string" ? publicConfig.smtp_host : "";
      const port = Number(typeof publicConfig.smtp_port === "string" ? publicConfig.smtp_port : "587");
      const user =
        (typeof publicConfig.smtp_user === "string" && publicConfig.smtp_user) ||
        (typeof publicConfig.from_address === "string" ? publicConfig.from_address : "");
      if (!host || !secrets.smtp_password) return fail("Save SMTP host and password before testing.");
      try {
        if (smtpVerifyOverride) {
          await smtpVerifyOverride();
        } else {
          const transporter = nodemailer.createTransport({
            host,
            port: Number.isFinite(port) ? port : 587,
            secure: port === 465,
            auth: user ? { user, pass: secrets.smtp_password } : undefined,
          });
          await transporter.verify();
        }
      } catch {
        return fail("SMTP authentication failed. No email was sent.");
      }
      return ok("SMTP authentication succeeded. No email was sent.");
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
