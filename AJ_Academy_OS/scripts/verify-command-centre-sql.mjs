import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const psqlCandidates = [
  process.env.PSQL_PATH,
  "C:\\Program Files\\PostgreSQL\\16\\bin\\psql.exe",
  "psql",
].filter(Boolean);

const psql = psqlCandidates.find((candidate) => candidate === "psql" || existsSync(candidate));
if (!psql) {
  console.error("psql was not found. Set PSQL_PATH to run Command Centre SQL verification.");
  process.exit(1);
}

const env = {
  ...process.env,
  PGPASSWORD: process.env.PGPASSWORD || "guru-verify-local",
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

function runFile(path) {
  const result = spawnSync(psql, [...conn, "-f", path], { encoding: "utf8", env });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `psql failed for ${path}`);
  }
}

function scalar(sql) {
  const result = spawnSync(psql, [...conn, "-t", "-A", "-c", sql], { encoding: "utf8", env });
  if (result.status !== 0) {
    throw new Error(result.stderr || result.stdout || `psql failed for: ${sql}`);
  }
  return (result.stdout || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean) ?? "";
}

const schemaPath = new URL("../../AJ_Academy_SB/aj_guru_command_centre_schema.sql", import.meta.url);
const schemaFile = decodeURIComponent(schemaPath.pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const fixesPath = new URL("../../AJ_Academy_SB/aj_guru_command_release_fixes_schema.sql", import.meta.url);
const fixesFile = decodeURIComponent(fixesPath.pathname.replace(/^\/([A-Za-z]:)/, "$1"));

const clientsBefore = scalar("select count(*) from public.clients;");
runFile(schemaFile);
runFile(schemaFile);
runFile(fixesFile);
runFile(fixesFile);

const actionInsert = scalar("select has_table_privilege('authenticated', 'public.aj_guru_command_actions', 'INSERT');");
const actionUpdate = scalar("select has_table_privilege('authenticated', 'public.aj_guru_command_actions', 'UPDATE');");
const executionInsert = scalar("select has_table_privilege('authenticated', 'public.aj_guru_command_executions', 'INSERT');");
const functionAuth = scalar(
  "select has_function_privilege('authenticated', 'public.aj_guru_command_decide_action(uuid,text,uuid,jsonb)', 'EXECUTE');",
);
const functionService = scalar(
  "select has_function_privilege('service_role', 'public.aj_guru_command_decide_action(uuid,text,uuid,jsonb)', 'EXECUTE');",
);

if (actionInsert !== "f" || actionUpdate !== "f" || executionInsert !== "f") {
  throw new Error("Authenticated role still has action or execution write privileges.");
}
if (functionAuth !== "f" || functionService !== "t") {
  throw new Error("Decision function privileges are not locked to service_role.");
}

const sessionId = scalar("insert into public.aj_guru_command_sessions (title) values ('sql-verify') returning id;");
const actionId = scalar(`
  insert into public.aj_guru_command_actions (session_id, capability, title, risk, requires_approval, status)
  values ('${sessionId}', 'whatsapp_draft', 'WhatsApp drafting', 'external_communication', true, 'proposed')
  returning id;
`);

const decideSql = `set role service_role; select public.aj_guru_command_decide_action('${actionId}'::uuid, 'approve', null, '{"dry_run":true}'::jsonb);`;

function runAsync(sql) {
  return new Promise((resolve, reject) => {
    const child = spawn(psql, [...conn, "-c", sql], { env });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr || "Concurrent decision call failed."));
    });
  });
}

await Promise.all([runAsync(decideSql), runAsync(decideSql), runAsync(decideSql)]);

const executionCount = scalar(
  `select count(*) from public.aj_guru_command_executions where action_id = '${actionId}';`,
);
const actionStatus = scalar(`select status from public.aj_guru_command_actions where id = '${actionId}';`);
if (executionCount !== "1" || actionStatus !== "executed") {
  throw new Error(`Expected one execution and executed status, got ${executionCount} / ${actionStatus}`);
}

const authInsert = spawnSync(
  psql,
  [
    ...conn,
    "-c",
    `set role authenticated; insert into public.aj_guru_command_actions (session_id, capability, title, risk) values ('${sessionId}', 'whatsapp_draft', 'blocked', 'draft');`,
  ],
  { encoding: "utf8", env },
);
if (authInsert.status === 0) {
  throw new Error("Authenticated role was able to insert a command action.");
}

const claimSql = `set role service_role; select public.aj_guru_claim_workflow_idempotency('sql-verify-key', 'website-lead-intake', null);`;
await Promise.all([runAsync(claimSql), runAsync(claimSql), runAsync(claimSql)]);
const claimCount = scalar("select count(*) from public.aj_guru_workflow_idempotency where idempotency_key = 'sql-verify-key';");
if (claimCount !== "1") {
  throw new Error(`Expected one workflow idempotency claim, got ${claimCount}`);
}
const completeSql = `set role service_role; select public.aj_guru_complete_workflow_idempotency('sql-verify-key', 'blocked', false, '{"status":"blocked"}'::jsonb);`;
scalar(completeSql);
const claimAuth = scalar(
  "select has_function_privilege('authenticated', 'public.aj_guru_claim_workflow_idempotency(text,text,uuid)', 'EXECUTE');",
);
if (claimAuth !== "f") {
  throw new Error("Authenticated role can execute workflow idempotency claims.");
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
      executions_for_action: executionCount,
      action_status: actionStatus,
      authenticated_action_insert: actionInsert,
      authenticated_execution_insert: executionInsert,
      service_role_decide: functionService,
      workflow_claims: claimCount,
    },
    null,
    2,
  ),
);
