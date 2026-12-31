# GURU database release sequence

This is the single documented order for the three additive AJ GURU migrations. Do **not** apply them to live project `urgqnaxzeffgwfnlbixv` until a recoverable backup exists and the release is explicitly approved.

Live app: `https://aj-internal-os.vercel.app`  
Gateway access, live CRM writes, and outbound automation stay disabled.

## Preconditions

1. Recoverable backup of `urgqnaxzeffgwfnlbixv` is confirmed.
2. Feature branch contains latest `main`, including the CRM switcher and grouped sidebar.
3. TypeScript, production build, gateway tests, and the local release-candidate checks in [GURU_GATEWAY_RELEASE_CANDIDATE.md](./GURU_GATEWAY_RELEASE_CANDIDATE.md) have passed.
4. Production env keeps `AJ_INTEGRATION_GATEWAY_ENABLED`, `AJ_INTEGRATION_LIVE_WRITES`, and `AJ_INTEGRATION_PERSIST` unset.

## Read-only pre-check

```sql
select to_regclass('public.aj_guru_knowledge_entries') as guru_entries,
       to_regclass('public.aj_integrations') as integrations,
       to_regclass('public.aj_integration_idempotency') as gateway_idempotency,
       to_regclass('public.clients') as clients,
       to_regclass('public.profiles') as profiles;
```

## Migration order

Run in the Supabase SQL Editor, in this order only:

1. `AJ_Academy_SB/aj_guru_knowledge_schema.sql`  
   Knowledge Base tables and published view. Does not modify CRM rows.
2. Confirm:

```sql
select count(*) as guru_rows from public.aj_guru_knowledge_entries;
select count(*) as published_rows from public.aj_guru_knowledge_published;
```

3. `AJ_Academy_SB/aj_integrations_schema.sql`  
   Provider flags and run history. Re-run preserves existing flags and connection history. Providers seed disabled / test mode / not connected.
4. Confirm:

```sql
select provider, enabled, paused, test_mode, connection_status
from public.aj_integrations
order by display_name;
```

5. `AJ_Academy_SB/aj_integration_gateway_schema.sql`  
   Gateway credentials, mode-separated idempotency, atomic nonce/rate-limit functions, lead-key uniqueness, full-table duplicate lookup, daily report counts, and transactional lead/follow-up helpers. Privileged functions are executable only by `service_role`. Does not rewrite existing CRM rows.
6. Confirm:

```sql
select to_regclass('public.aj_integration_lead_keys') as lead_keys,
       to_regprocedure('public.aj_integration_claim_idempotency(text,text,text)') as claim_idempotency,
       to_regprocedure('public.aj_integration_create_lead_txn(text,text,text,text,text,uuid,text,text,text,text)') as lead_txn,
       to_regprocedure('public.aj_integration_create_followup_txn(uuid,date,text,text,text,text,text)') as followup_txn;
```

## After SQL, still not a production enablement

1. Deploy only after the three migrations succeed.
2. Keep all providers disabled.
3. Keep the CRM gateway disabled.
4. Do not set `AJ_INTEGRATION_DATA_MODE=live` or `AJ_INTEGRATION_LIVE_WRITES=true` until a later verified phase.
5. Live mode must fail closed unless `AJ_INTEGRATION_PERSIST=supabase` and the gateway tables exist.

## Recovery

Drop only the objects listed at the bottom of each migration file. Restore the whole database only if CRM data was actually changed. These migrations are not supposed to change existing business records.
