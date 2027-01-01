import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const psqlCandidates = [process.env.PSQL_PATH, "C:\\Program Files\\PostgreSQL\\16\\bin\\psql.exe", "psql"].filter(Boolean);
const psql = psqlCandidates.find((candidate) => candidate === "psql" || existsSync(candidate));
if (!psql) {
  console.error("psql was not found. Set PSQL_PATH to run integration configuration SQL verification.");
  process.exit(1);
}

const env = { ...process.env, PGPASSWORD: process.env.PGPASSWORD || "guru-verify-local" };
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

function runFile(path) {
  const result = spawnSync(psql, [...conn, "-f", path], { encoding: "utf8", env });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `psql failed for ${path}`);
}

function scalar(sql) {
  const result = spawnSync(psql, [...conn, "-t", "-A", "-c", sql], { encoding: "utf8", env });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `psql failed for: ${sql}`);
  return (result.stdout || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) ?? "";
}

const schemaFile = decodeURIComponent(
  new URL("../../AJ_Academy_SB/aj_integration_configuration_schema.sql", import.meta.url).pathname.replace(
    /^\/([A-Za-z]:)/,
    "$1",
  ),
);
const additiveFile = decodeURIComponent(
  new URL("../../AJ_Academy_SB/aj_ai_provider_models_schema.sql", import.meta.url).pathname.replace(
    /^\/([A-Za-z]:)/,
    "$1",
  ),
);

const clientsBefore = scalar("select count(*) from public.clients;");
runFile(schemaFile);
runFile(schemaFile);
runFile(additiveFile);
runFile(additiveFile);

const secretSelect = scalar(
  "select has_table_privilege('authenticated', 'public.aj_integration_provider_secrets', 'SELECT');",
);
const secretInsert = scalar(
  "select has_table_privilege('authenticated', 'public.aj_integration_provider_secrets', 'INSERT');",
);
const configSelect = scalar(
  "select has_table_privilege('authenticated', 'public.aj_integration_provider_configs', 'SELECT');",
);
const configInsert = scalar(
  "select has_table_privilege('authenticated', 'public.aj_integration_provider_configs', 'INSERT');",
);
if (secretSelect !== "f" || secretInsert !== "f" || configInsert !== "f" || configSelect !== "t") {
  throw new Error("Configuration table privileges are not locked correctly.");
}

const authRead = spawnSync(
  psql,
  [...conn, "-c", "set role authenticated; select ciphertext from public.aj_integration_provider_secrets;"],
  { encoding: "utf8", env },
);
if (authRead.status === 0) {
  throw new Error("Authenticated role was able to read provider secrets.");
}

const geminiSeed = scalar("select count(*) from public.aj_integration_provider_configs where config_key = 'gemini';");
if (geminiSeed !== "1") {
  throw new Error("Gemini configuration row was not seeded.");
}
const groqSeed = scalar("select count(*) from public.aj_integration_provider_configs where config_key = 'groq';");
if (groqSeed !== "1") {
  throw new Error("Groq configuration row was not seeded.");
}

const clientsAfter = scalar("select count(*) from public.clients;");
if (clientsBefore !== clientsAfter) {
  throw new Error(`Client count changed from ${clientsBefore} to ${clientsAfter}.`);
}

console.log(
  JSON.stringify(
    {
      ok: true,
      clients: clientsAfter,
      authenticated_secret_select: secretSelect,
      authenticated_config_select: configSelect,
    },
    null,
    2,
  ),
);
