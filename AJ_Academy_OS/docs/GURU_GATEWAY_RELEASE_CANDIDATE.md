# GURU CRM Integration Gateway release candidate

This is the final local release candidate for the AJ CRM Integration Gateway. It does **not** authorize production SQL, merge, deploy, or enabling integrations.

Base verification started from `88bb903` on `feat/crm-integration-gateway-readiness`.

Live app: `https://aj-internal-os.vercel.app`  
Live database: `urgqnaxzeffgwfnlbixv`

## Candidate contents

- Gateway remains disabled unless `AJ_INTEGRATION_GATEWAY_ENABLED=true`.
- Mock mode remains the default.
- Live CRM writes remain off unless `AJ_INTEGRATION_LIVE_WRITES=true`.
- Outbound automation remains off.
- Privileged gateway SQL functions revoke `EXECUTE` from `PUBLIC`, `anon`, and `authenticated`, and grant `EXECUTE` only to `service_role`.
- Lead and follow-up writes record an idempotency recovery marker in the same database transaction. A crash after the CRM write and before completion can replay the recorded result without creating a second row.

## Local checks completed

Isolated local PostgreSQL, synthetic records only. Production project `urgqnaxzeffgwfnlbixv` was not used.

| Check | Result |
|------|--------|
| Apply `aj_guru_knowledge_schema.sql`, `aj_integrations_schema.sql`, `aj_integration_gateway_schema.sql` | Passed |
| Re-run the three GURU migrations | Passed; synthetic CRM row count unchanged |
| `anon` / `authenticated` cannot execute privileged gateway RPCs | Passed; permission denied |
| `anon` / `authenticated` cannot insert CRM leads directly | Passed |
| `PUBLIC` has no `EXECUTE` on privileged gateway functions | Passed |
| `service_role` can execute the lead-create function | Passed |
| Follow-up transaction rollback after a later activity failure | Passed; no follow-up, activity, or lead snapshot remained |
| Concurrent duplicate lead creates | Passed; one CRM row, one duplicate skip |
| Crash recovery after lead write, before idempotency completion | Passed; replay recorded, one lead row |
| Crash recovery after follow-up write, before idempotency completion | Passed; replay recorded, one follow-up row |
| `npm run test:gateway` | 31/31 passed |
| TypeScript | Passed |
| Scoped ESLint | Passed |
| Production build | Passed |

## Remaining blockers

1. Live AJ project `urgqnaxzeffgwfnlbixv` still has no recoverable backup. Do not apply production SQL.
2. Do not merge to `main` or deploy until that backup exists and the release is explicitly approved.
3. Keep `AJ_INTEGRATION_GATEWAY_ENABLED`, `AJ_INTEGRATION_DATA_MODE=live`, `AJ_INTEGRATION_LIVE_WRITES`, and `AJ_INTEGRATION_PERSIST` unset in production.
4. Keep all integration providers disabled. Do not connect n8n, email, WhatsApp, or other live providers.
5. Production has not executed these migrations, so production permission grants remain unverified until the approved SQL run.

## Apply later, only after approval

Follow [GURU_RELEASE_SEQUENCE.md](./GURU_RELEASE_SEQUENCE.md). After the gateway SQL is applied, confirm:

```sql
select p.proname,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
       has_function_privilege('service_role', p.oid, 'execute') as service_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname like 'aj_integration_%'
  and p.proname not like 'aj_integrations_%'
order by p.proname;
```

Expect `anon_exec = false`, `auth_exec = false`, `service_exec = true` for every row.
