import { createAdminClient } from "@/lib/supabase/admin";
import {
  decryptSecretPayload,
  encryptSecretPayload,
  integrationSecretsKeyConfigured,
  maskSecret,
  type EncryptedSecretBlob,
} from "@/lib/integrations/crypto";
import {
  INTEGRATION_CONFIG_KEYS,
  type IntegrationConfigKey,
  type IntegrationDisplayStatus,
} from "@/lib/integrations/configCatalog";
import { publicConfigLooksConfigured, type PublicConfig } from "@/lib/integrations/configValidate";

export type StoredProviderConfig = {
  config_key: IntegrationConfigKey;
  public_config: PublicConfig;
  connection_status: Exclude<IntegrationDisplayStatus, "disabled">;
  last_test_at: string | null;
  last_test_status: string | null;
  last_test_error: string | null;
  masks: Record<string, string>;
  has_secrets: boolean;
};

type MemoryRow = StoredProviderConfig & { secrets: Record<string, string> };

const memory = new Map<IntegrationConfigKey, MemoryRow>();
let useMemory = false;
type ConfigAdminClient = {
  from: (table: string) => ReturnType<ReturnType<typeof createAdminClient>["from"]>;
};

let adminClientForTests: ConfigAdminClient | null = null;

export function isIntegrationConfigMemoryEnabled() {
  return useMemory;
}

export function setIntegrationConfigAdminClientForTests(client: ConfigAdminClient | null) {
  adminClientForTests = client;
}

function getConfigAdminClient(): ConfigAdminClient {
  return adminClientForTests ?? createAdminClient();
}

export function setIntegrationConfigMemoryForTests(enabled: boolean) {
  useMemory = enabled;
  memory.clear();
  if (!enabled) return;
  for (const key of INTEGRATION_CONFIG_KEYS) {
    memory.set(key, {
      config_key: key,
      public_config: key === "ai" ? { default_provider: "mock" } : {},
      connection_status: "not_configured",
      last_test_at: null,
      last_test_status: null,
      last_test_error: null,
      masks: {},
      has_secrets: false,
      secrets: {},
    });
  }
}

function asPublicConfig(value: unknown): PublicConfig {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as PublicConfig) : {};
}

function asMasks(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const masks: Record<string, string> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (typeof item === "string") masks[key] = item;
  }
  return masks;
}

function asStatus(value: unknown): StoredProviderConfig["connection_status"] {
  if (value === "configured" || value === "connected" || value === "connection_failed") return value;
  return "not_configured";
}

function withoutSecrets(row: MemoryRow): StoredProviderConfig {
  return {
    config_key: row.config_key,
    public_config: row.public_config,
    connection_status: row.connection_status,
    last_test_at: row.last_test_at,
    last_test_status: row.last_test_status,
    last_test_error: row.last_test_error,
    masks: row.masks,
    has_secrets: row.has_secrets,
  };
}

function isDuplicateKeyError(message: string): boolean {
  return /duplicate key|unique constraint|23505/i.test(message);
}

function isMissingConfigurationTableError(message: string): boolean {
  if (!message || isDuplicateKeyError(message)) return false;
  const missingTable =
    /could not find the table|schema cache|does not exist|undefined table|42P01/i.test(message);
  return missingTable && /aj_integration_provider_/i.test(message);
}

export function configurationTableMissingMessage(errorMessage: string | undefined): string | null {
  const message = errorMessage ?? "";
  if (isMissingConfigurationTableError(message)) {
    return "Integration configuration tables are missing. Run AJ_Academy_SB/aj_integration_configuration_schema.sql, then reload.";
  }
  return null;
}

export async function listProviderConfigs(): Promise<StoredProviderConfig[]> {
  if (useMemory) {
    return INTEGRATION_CONFIG_KEYS.map((key) => {
      const row = memory.get(key)!;
      return withoutSecrets(row);
    });
  }
  const admin = getConfigAdminClient();
  const { data: configs, error } = await admin
    .from("aj_integration_provider_configs")
    .select("config_key,public_config,connection_status,last_test_at,last_test_status,last_test_error")
    .eq("brand", "aj");
  if (error) throw new Error(error.message);
  const { data: secrets, error: secretError } = await admin
    .from("aj_integration_provider_secrets")
    .select("config_key,masks")
    .eq("brand", "aj");
  if (secretError) throw new Error(secretError.message);
  const maskMap = new Map((secrets ?? []).map((row) => [String(row.config_key), asMasks(row.masks)]));
  const listed = (configs ?? [])
    .filter((row) => (INTEGRATION_CONFIG_KEYS as readonly string[]).includes(String(row.config_key)))
    .map((row) => {
      const key = row.config_key as IntegrationConfigKey;
      const masks = maskMap.get(key) ?? {};
      return {
        config_key: key,
        public_config: asPublicConfig(row.public_config),
        connection_status: asStatus(row.connection_status),
        last_test_at: typeof row.last_test_at === "string" ? row.last_test_at : null,
        last_test_status: typeof row.last_test_status === "string" ? row.last_test_status : null,
        last_test_error: typeof row.last_test_error === "string" ? row.last_test_error : null,
        masks,
        has_secrets: Object.keys(masks).length > 0,
      };
    });
  const present = new Set(listed.map((row) => row.config_key));
  for (const key of INTEGRATION_CONFIG_KEYS) {
    if (present.has(key)) continue;
    listed.push({
      config_key: key,
      public_config: key === "ai" ? { default_provider: "mock" } : {},
      connection_status: "not_configured",
      last_test_at: null,
      last_test_status: null,
      last_test_error: null,
      masks: {},
      has_secrets: false,
    });
  }
  return listed;
}

export async function readProviderSecrets(configKey: IntegrationConfigKey): Promise<Record<string, string>> {
  if (useMemory) return { ...(memory.get(configKey)?.secrets ?? {}) };
  if (!integrationSecretsKeyConfigured()) return {};
  const admin = getConfigAdminClient();
  const { data, error } = await admin
    .from("aj_integration_provider_secrets")
    .select("ciphertext,iv,auth_tag")
    .eq("config_key", configKey)
    .eq("brand", "aj")
    .maybeSingle();
  if (error || !data) return {};
  try {
    return decryptSecretPayload(data as EncryptedSecretBlob);
  } catch {
    return {};
  }
}

export async function saveProviderConfig(input: {
  configKey: IntegrationConfigKey;
  publicConfig: PublicConfig;
  secrets: Record<string, string>;
  actorId: string | null;
}): Promise<StoredProviderConfig> {
  const existingPublic =
    (await listProviderConfigs()).find((row) => row.config_key === input.configKey)?.public_config ?? {};
  const publicConfig = { ...existingPublic, ...input.publicConfig };
  const existingSecrets = await readProviderSecrets(input.configKey);
  const mergedSecrets = { ...existingSecrets, ...input.secrets };
  const hasSecrets = Object.keys(mergedSecrets).length > 0;
  const masks: Record<string, string> = {};
  for (const [name, value] of Object.entries(mergedSecrets)) {
    const masked = maskSecret(value);
    if (masked) masks[name] = masked;
  }
  const configured = publicConfigLooksConfigured(input.configKey, publicConfig, hasSecrets);
  const status: StoredProviderConfig["connection_status"] = configured ? "configured" : "not_configured";

  if (useMemory) {
    const row: MemoryRow = {
      config_key: input.configKey,
      public_config: publicConfig,
      connection_status: status,
      last_test_at: null,
      last_test_status: null,
      last_test_error: null,
      masks,
      has_secrets: hasSecrets,
      secrets: mergedSecrets,
    };
    memory.set(input.configKey, row);
    return withoutSecrets(row);
  }

  if (hasSecrets && !integrationSecretsKeyConfigured()) {
    throw new Error("AJ_INTEGRATION_SECRETS_KEY is missing or invalid. Store a 32-byte key outside the database.");
  }

  const admin = getConfigAdminClient();
  const { error: configError } = await admin.from("aj_integration_provider_configs").upsert(
    {
      brand: "aj",
      config_key: input.configKey,
      public_config: publicConfig,
      connection_status: status,
      last_test_at: null,
      last_test_status: null,
      last_test_error: null,
      updated_by: input.actorId,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "config_key" },
  );
  if (configError) throw new Error(configError.message);

  if (hasSecrets) {
    const blob = encryptSecretPayload(mergedSecrets);
    const { error: secretError } = await admin.from("aj_integration_provider_secrets").upsert(
      {
        brand: "aj",
        config_key: input.configKey,
        ciphertext: blob.ciphertext,
        iv: blob.iv,
        auth_tag: blob.auth_tag,
        masks,
        updated_by: input.actorId,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "config_key" },
    );
    if (secretError) throw new Error(secretError.message);
  }

  const rows = await listProviderConfigs();
  const saved = rows.find((row) => row.config_key === input.configKey);
  if (!saved) throw new Error("Saved configuration could not be read back.");
  return saved;
}

export async function disconnectProviderConfig(configKey: IntegrationConfigKey, actorId: string | null): Promise<void> {
  if (useMemory) {
    memory.set(configKey, {
      config_key: configKey,
      public_config: configKey === "ai" ? { default_provider: "mock" } : {},
      connection_status: "not_configured",
      last_test_at: null,
      last_test_status: null,
      last_test_error: null,
      masks: {},
      has_secrets: false,
      secrets: {},
    });
    return;
  }
  const admin = getConfigAdminClient();
  await admin.from("aj_integration_provider_secrets").delete().eq("config_key", configKey).eq("brand", "aj");
  const { error } = await admin
    .from("aj_integration_provider_configs")
    .update({
      public_config: configKey === "ai" ? { default_provider: "mock" } : {},
      connection_status: "not_configured",
      last_test_at: null,
      last_test_status: null,
      last_test_error: null,
      updated_by: actorId,
      updated_at: new Date().toISOString(),
    })
    .eq("config_key", configKey)
    .eq("brand", "aj");
  if (error) throw new Error(error.message);
}

export async function recordProviderTest(input: {
  configKey: IntegrationConfigKey;
  ok: boolean;
  error: string | null;
}): Promise<void> {
  const status = input.ok ? "connected" : "connection_failed";
  if (useMemory) {
    const current = memory.get(input.configKey);
    if (!current) return;
    current.connection_status = status;
    current.last_test_at = new Date().toISOString();
    current.last_test_status = input.ok ? "success" : "failed";
    current.last_test_error = input.error;
    return;
  }
  const admin = getConfigAdminClient();
  const { error } = await admin
    .from("aj_integration_provider_configs")
    .update({
      connection_status: status,
      last_test_at: new Date().toISOString(),
      last_test_status: input.ok ? "success" : "failed",
      last_test_error: input.error,
      updated_at: new Date().toISOString(),
    })
    .eq("config_key", input.configKey)
    .eq("brand", "aj");
  if (error) throw new Error(error.message);
}

export function displayStatusForProvider(input: {
  enabled: boolean;
  configs: StoredProviderConfig[];
  provider: string;
}): IntegrationDisplayStatus {
  if (!input.enabled) return "disabled";
  const related =
    input.provider === "ai"
      ? input.configs.filter((row) => row.config_key === "ai" || row.config_key === "openai" || row.config_key === "grok" || row.config_key === "gemini" || row.config_key === "groq" || row.config_key === "openrouter" || row.config_key === "anthropic" || row.config_key === "deepseek" || row.config_key === "mistral" || row.config_key === "nvidia" || row.config_key === "custom")
      : input.configs.filter((row) => row.config_key === input.provider);
  if (related.some((row) => row.connection_status === "connected")) return "connected";
  if (related.some((row) => row.connection_status === "connection_failed")) return "connection_failed";
  if (related.some((row) => row.connection_status === "configured" || row.has_secrets)) return "configured";
  return "not_configured";
}
