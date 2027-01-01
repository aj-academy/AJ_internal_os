import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const psqlCandidates = [process.env.PSQL_PATH, "C:\\Program Files\\PostgreSQL\\16\\bin\\psql.exe", "psql"].filter(Boolean);
const psql = psqlCandidates.find((candidate) => candidate === "psql" || existsSync(candidate));
if (!psql) {
  console.error("psql was not found. Set PSQL_PATH to run integration configuration save verification.");
  process.exit(1);
}

const env = {
  ...process.env,
  PGPASSWORD: process.env.PGPASSWORD || "guru-verify-local",
  PGCLIENTENCODING: "UTF8",
};
const conn = [
  "-h",
  process.env.PGHOST || "127.0.0.1",
  "-p",
  process.env.PGPORT || "55433",
  "-U",
  process.env.PGUSER || "postgres",
  "-d",
  process.env.PGDATABASE || "aj_guru_verify",
  "-v",
  "ON_ERROR_STOP=1",
];

function sqlLiteral(value) {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object") return `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;
  return `'${String(value).replace(/'/g, "''")}'`;
}

function runSql(sql) {
  const dir = mkdtempSync(join(tmpdir(), "aj-guru-save-"));
  const file = join(dir, "query.sql");
  writeFileSync(file, `${sql}\n`, { encoding: "utf8" });
  const result = spawnSync(psql, [...conn, "-t", "-A", "-f", file], { encoding: "utf8", env });
  if (result.status !== 0) {
    const error = new Error((result.stderr || result.stdout || `psql failed for: ${sql}`).trim());
    error.code = /duplicate key|unique constraint/i.test(error.message) ? "23505" : "SQL_ERROR";
    throw error;
  }
  return (result.stdout || "").trim();
}

function queryJson(sql) {
  const raw = runSql(`select coalesce(json_agg(row_to_json(t)), '[]'::json) from (${sql}) t;`);
  return JSON.parse(raw || "[]");
}

function scalar(sql) {
  return runSql(sql).split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
}

class FilterBuilder {
  constructor(table, action, payload, columns) {
    this.table = table;
    this.action = action;
    this.payload = payload;
    this.columns = columns;
    this.filters = [];
    this.wantSingle = false;
  }

  eq(column, value) {
    this.filters.push(`${column} = ${sqlLiteral(value)}`);
    return this;
  }

  maybeSingle() {
    this.wantSingle = true;
    return this;
  }

  whereSql() {
    return this.filters.length ? ` where ${this.filters.join(" and ")}` : "";
  }

  execute() {
    try {
      if (this.action === "select") {
        const rows = queryJson(`select ${this.columns} from public.${this.table}${this.whereSql()}`);
        return { data: this.wantSingle ? rows[0] ?? null : rows, error: null };
      }
      if (this.action === "update") {
        const assignments = Object.entries(this.payload)
          .map(([key, value]) => `${key} = ${sqlLiteral(value)}`)
          .join(", ");
        runSql(`update public.${this.table} set ${assignments}${this.whereSql()};`);
        return { data: null, error: null };
      }
      if (this.action === "delete") {
        runSql(`delete from public.${this.table}${this.whereSql()};`);
        return { data: null, error: null };
      }
      throw new Error(`Unsupported action ${this.action}`);
    } catch (error) {
      return { data: null, error: { message: error instanceof Error ? error.message : String(error) } };
    }
  }

  then(resolve, reject) {
    return Promise.resolve(this.execute()).then(resolve, reject);
  }
}

function createPsqlAdminClient() {
  return {
    from(table) {
      return {
        select(columns) {
          return new FilterBuilder(table, "select", null, columns);
        },
        update(payload) {
          return new FilterBuilder(table, "update", payload, null);
        },
        delete() {
          return new FilterBuilder(table, "delete", null, null);
        },
        async upsert(payload, options = {}) {
          try {
            const columns = Object.keys(payload);
            const values = columns.map((column) => sqlLiteral(payload[column]));
            if (options.onConflict) {
              const updates = columns
                .filter((column) => column !== options.onConflict)
                .map((column) => `${column} = excluded.${column}`)
                .join(", ");
              runSql(
                `insert into public.${table} (${columns.join(", ")}) values (${values.join(", ")}) on conflict (${options.onConflict}) do update set ${updates};`,
              );
            } else {
              runSql(`insert into public.${table} (${columns.join(", ")}) values (${values.join(", ")});`);
            }
            return { data: null, error: null };
          } catch (error) {
            return { data: null, error: { message: error instanceof Error ? error.message : String(error) } };
          }
        },
      };
    },
  };
}

const root = dirname(fileURLToPath(import.meta.url));
const store = await import(pathToFileURL(join(root, "../lib/integrations/configStore.ts")).href);
const crypto = await import(pathToFileURL(join(root, "../lib/integrations/crypto.ts")).href);
const providers = await import(pathToFileURL(join(root, "../lib/guru/command-centre/providers.ts")).href);
const runtime = await import(pathToFileURL(join(root, "../lib/integrations/runtimeSecrets.ts")).href);

process.env.AJ_INTEGRATION_SECRETS_KEY = process.env.AJ_INTEGRATION_SECRETS_KEY || "11".repeat(32);
delete process.env.GURU_LIVE_PROVIDER_CALLS;
delete process.env.AJ_INTEGRATION_GATEWAY_ENABLED;
delete process.env.AJ_INTEGRATION_LIVE_WRITES;
delete process.env.AJ_INTEGRATION_OUTBOUND_AUTOMATION;

const clientsBefore = scalar("select count(*) from public.clients;");
const additiveSql = decodeURIComponent(
  new URL("../../AJ_Academy_SB/aj_ai_provider_models_schema.sql", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
);
const apply = spawnSync(psql, [...conn, "-f", additiveSql], { encoding: "utf8", env });
if (apply.status !== 0) throw new Error(apply.stderr || apply.stdout || "Could not apply additive AI provider SQL.");

const configCountBefore = scalar("select count(*) from public.aj_integration_provider_configs;");
if (configCountBefore !== "16") {
  throw new Error(`Expected 16 pre-seeded provider configurations, found ${configCountBefore}.`);
}

const originalConfigs = queryJson(
  "select config_key, public_config, connection_status, last_test_at, last_test_status, last_test_error from public.aj_integration_provider_configs order by config_key",
);
const originalSecrets = queryJson("select config_key from public.aj_integration_provider_secrets");

store.setIntegrationConfigMemoryForTests(false);
store.setIntegrationConfigAdminClientForTests(createPsqlAdminClient());

try {
  const listed = await store.listProviderConfigs();
  if (listed.length !== 16) throw new Error("Pre-seeded provider configurations could not be listed.");

  const saved = await store.saveProviderConfig({
    configKey: "openai",
    publicConfig: { model: "gpt-4o-mini" },
    secrets: { api_key: "sk-synthetic-openai-key" },
    actorId: null,
  });
  if (saved.public_config.model !== "gpt-4o-mini") throw new Error("Initial save did not persist the OpenAI model.");
  if (JSON.stringify(saved).includes("sk-synthetic-openai-key")) {
    throw new Error("Saved configuration leaked the synthetic secret.");
  }

  const edited = await store.saveProviderConfig({
    configKey: "openai",
    publicConfig: { model: "gpt-4o" },
    secrets: {},
    actorId: null,
  });
  if (edited.public_config.model !== "gpt-4o") throw new Error("Editing the existing OpenAI row failed.");
  if (edited.masks.api_key !== "••••-key") throw new Error("Editing the model dropped the stored secret mask.");

  const updated = await store.saveProviderConfig({
    configKey: "openai",
    publicConfig: { model: "gpt-4.1-mini" },
    secrets: { api_key: "sk-synthetic-openai-updated" },
    actorId: null,
  });
  if (updated.masks.api_key !== "••••ated") throw new Error("Updating the synthetic secret failed.");

  const secretRow = queryJson(
    "select ciphertext, iv, auth_tag, masks from public.aj_integration_provider_secrets where config_key = 'openai'",
  )[0];
  if (!secretRow) throw new Error("Encrypted secret row was not stored.");
  if (String(secretRow.ciphertext).includes("sk-synthetic-openai-updated")) {
    throw new Error("Secret ciphertext contains the plaintext synthetic key.");
  }
  const decrypted = crypto.decryptSecretPayload({
    ciphertext: secretRow.ciphertext,
    iv: secretRow.iv,
    auth_tag: secretRow.auth_tag,
  });
  if (decrypted.api_key !== "sk-synthetic-openai-updated") {
    throw new Error("Stored secret could not be decrypted back to the synthetic key.");
  }

  const ai = await store.saveProviderConfig({
    configKey: "ai",
    publicConfig: { default_provider: "openai" },
    secrets: {},
    actorId: null,
  });
  if (ai.public_config.default_provider !== "openai") {
    throw new Error("Default provider selection was not saved.");
  }

  store.setIntegrationConfigMemoryForTests(true);
  await store.saveProviderConfig({
    configKey: "openai",
    publicConfig: { model: "gpt-4.1-mini" },
    secrets: { api_key: "sk-synthetic-openai-updated" },
    actorId: null,
  });
  await store.saveProviderConfig({
    configKey: "ai",
    publicConfig: { default_provider: "openai" },
    secrets: {},
    actorId: null,
  });
  await runtime.hydrateIntegrationRuntimeSecrets();
  const status = providers.getGuruProviderStatus();
  if (status.default_provider !== "openai") throw new Error("Runtime default provider did not follow the saved selection.");
  if (status.live_calls_enabled !== false) throw new Error("Live AI calls were enabled during verification.");
  store.setIntegrationConfigMemoryForTests(false);
  store.setIntegrationConfigAdminClientForTests(createPsqlAdminClient());

  const configCountAfter = scalar("select count(*) from public.aj_integration_provider_configs;");
  if (configCountAfter !== "16") throw new Error("Provider configuration row count changed.");
  const clientsAfter = scalar("select count(*) from public.clients;");
  if (clientsAfter !== clientsBefore) {
    throw new Error(`Client count changed from ${clientsBefore} to ${clientsAfter}.`);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        configs: configCountAfter,
        clients: clientsAfter,
        encrypted_secret_stored: true,
        default_provider: ai.public_config.default_provider,
        live_calls_enabled: false,
      },
      null,
      2,
    ),
  );
} finally {
  for (const row of originalConfigs) {
    runSql(
      `update public.aj_integration_provider_configs set public_config = ${sqlLiteral(row.public_config)}, connection_status = ${sqlLiteral(row.connection_status)}, last_test_at = ${sqlLiteral(row.last_test_at)}, last_test_status = ${sqlLiteral(row.last_test_status)}, last_test_error = ${sqlLiteral(row.last_test_error)}, updated_by = null, updated_at = now() where config_key = ${sqlLiteral(row.config_key)};`,
    );
  }
  const originalSecretKeys = new Set(originalSecrets.map((row) => row.config_key));
  const currentSecrets = queryJson("select config_key from public.aj_integration_provider_secrets");
  for (const row of currentSecrets) {
    if (!originalSecretKeys.has(row.config_key)) {
      runSql(`delete from public.aj_integration_provider_secrets where config_key = ${sqlLiteral(row.config_key)};`);
    }
  }
  store.setIntegrationConfigAdminClientForTests(null);
}
