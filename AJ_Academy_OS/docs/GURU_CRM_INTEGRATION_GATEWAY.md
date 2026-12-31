# CRM Integration API Gateway

AJ-only machine APIs for external n8n and website workflows. n8n stays hosted separately. This CRM does **not** rebuild n8n workflows.

**Defaults:** gateway disabled, mock data mode, live CRM writes off, outbound automation off.

GURU production SQL, merge, and deploy stay pending until a recoverable backup of `urgqnaxzeffgwfnlbixv` exists. Do not apply `aj_integration_gateway_schema.sql` to production until that blocker is cleared.

## Modes

| Flag | Default | Meaning |
|------|---------|---------|
| `AJ_INTEGRATION_GATEWAY_ENABLED` | unset / false | Machine routes return 503 |
| `AJ_INTEGRATION_DATA_MODE` | `mock` | `mock` uses the in-memory store. `live` uses the real CRM adapter |
| `AJ_INTEGRATION_LIVE_WRITES` | unset / false | Real `clients` / follow-up / task / activity writes |
| Outbound automation | always off in this phase | No n8n HTTP, email, or WhatsApp send |

Mock mode remains available for local development.

## Authentication

HMAC v2 signs:

```
v2
METHOD
PATH
canonical_query
timestamp
nonce
sha256(rawBody)
```

Headers:

- `X-AJ-Timestamp` unix seconds, 5 minute skew
- `X-AJ-Nonce` unique 8–128 character value
- `X-AJ-Signature` `sha256=` HMAC of the canonical string
- Optional `Authorization: Bearer <token>`

Scoped credentials in `AJ_INTEGRATION_CREDENTIALS` are stored as hashes and start disabled unless `enabled: true`.

Scopes: `leads.read`, `leads.write`, `followups.write`, `tasks.read`, `tasks.write`, `activities.write`, `reports.read`, `n8n.callback`, `runs.read`.

`X-AJ-Brand` must be `aj`. `bb` is rejected.

## CRM rules reused from AJ OS

- Lead sources and statuses come from Student Master lists. `New Lead` is normalized to `New`.
- Lead assignees must be active `employee`, `manager`, `admin`, or `super_admin`.
- Task assignees must be active task-picker roles, and `assigned_to` is required.
- New follow-ups start as `Pending`, use an allowed follow-up type, and cannot be scheduled for `Admitted`, `Lost`, or `Not Interested`.
- Duplicate leads match normalized phone / WhatsApp or lowercase email and skip create.

## Persistence

When `AJ_Academy_SB/aj_integration_gateway_schema.sql` has been applied and `AJ_INTEGRATION_PERSIST=supabase`, idempotency keys, nonces, rate-limit buckets, and execution logs are stored in AJ tables. Until then the gateway uses process memory. Admin **Integrations** shows gateway status and logs from `/api/admin/integrations/gateway`.

## Endpoints

Same `/api/v1/integrations/*` paths as Phase 2. Writes still require `Idempotency-Key`.

n8n callback allow-list: `lead.intake`, `lead.add_activity`, `lead.create_followup`, `lead.assign`, `lead.update_status`, `task.create`, `report.daily`.

## Tests

```
npm run test:gateway
```

Includes mock integration tests, security tests, live-adapter tests against a fake CRM database, and a synthetic n8n website-intake contract. No production rows are modified.

## BB contract

Birthmark Brahma should implement the same machine contract in the separate BB repository. See [BB_CRM_INTEGRATION_API_CONTRACT.md](./BB_CRM_INTEGRATION_API_CONTRACT.md).
