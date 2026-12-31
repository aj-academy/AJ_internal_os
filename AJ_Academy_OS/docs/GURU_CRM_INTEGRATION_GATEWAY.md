# CRM Integration API Gateway (Phase 2)

AJ-only machine APIs for later n8n and website workflows. n8n stays hosted separately. This CRM does **not** rebuild n8n workflows.

**Defaults:** gateway disabled, mock store only, live CRM writes off. Existing Student Master, tasks, outreach, and analytics APIs are unchanged.

GURU production SQL, merge, and deploy stay pending until a recoverable backup of `urgqnaxzeffgwfnlbixv` exists.

## Audit summary

This repository is AJ Academy OS. Birthmark Brahma CRM APIs are not in this checkout. The header CRM switcher only redirects to `NEXT_PUBLIC_BB_CRM_URL`. AJ and BB do not share sessions or databases.

| Need | Existing AJ API | Gateway |
|------|-----------------|---------|
| Lead create / retrieve | Student Master UI writes `clients` from the browser. `POST /api/student-master/import` is a staff-session insert without shared server dedupe. | `POST/GET /api/v1/integrations/leads` |
| Assignment / status | Student Master UI. Call complete can update lead status. | `PATCH /api/v1/integrations/leads/:id` |
| Follow-ups | Student Master + `/api/leads/call/complete` write `lead_followups`. | `POST/GET /api/v1/integrations/leads/:id/followups` |
| Tasks | Task UI + `/api/tasks/linked-crm`. | `POST/GET/PATCH /api/v1/integrations/tasks` |
| Communication activity | `/api/outreach/send-email` sends mail. WhatsApp opens `wa.me`. Activities live on `lead_activities`. | `POST /api/v1/integrations/activities` logs only and never sends |
| Daily reporting | `/api/analytics/query` and `/api/analytics/eod` are staff/admin session APIs. | `GET /api/v1/integrations/reports/daily` |
| n8n / webhooks | Missing. Cron uses `CRON_SECRET`. | `POST /api/v1/integrations/n8n/callback` and dry-run `POST /api/v1/integrations/n8n/events` |

## Enable locally (optional)

Leave these unset in production. Do not enable until a later approved phase.

```
AJ_INTEGRATION_GATEWAY_ENABLED=true
AJ_INTEGRATION_HMAC_SECRET=replace-with-a-long-random-value
AJ_INTEGRATION_API_TOKEN=replace-with-a-long-random-value
```

Server-only. Never put these in browser code or `NEXT_PUBLIC_*`.

If the flag is missing or not `true`, machine routes return `503` `{ "error": "Integration gateway is disabled." }`. Health stays public so operators can confirm the flag.

## Authentication

Machine callers use one of:

1. HMAC headers  
   - `X-AJ-Timestamp`: unix seconds  
   - `X-AJ-Signature`: `sha256=` HMAC-SHA256 of `{timestamp}.{rawBody}`  
   - Max clock skew: 5 minutes  
   - GET signs an empty body
2. `Authorization: Bearer <AJ_INTEGRATION_API_TOKEN>`

Never send a user password. `X-AJ-Brand` must be `aj` or omitted. `bb` is rejected.

Writes require `Idempotency-Key` or JSON `idempotency_key`. Replays return the original result.

Rate limit: 60 requests / minute / IP.

Every machine call after health receives `X-Correlation-Id`. Execution logs are kept in memory for this mock phase. Active admins can read `GET /api/admin/integrations/gateway`.

## Endpoints

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/v1/integrations/health` | Enabled flag, mock mode, live writes off |
| POST | `/api/v1/integrations/leads` | Create lead or skip duplicate phone/email |
| POST | `/api/v1/integrations/leads/intake` | Same as lead create |
| GET | `/api/v1/integrations/leads` | List mocked leads (`phone`, `email`, `status`) |
| GET | `/api/v1/integrations/leads/:id` | Retrieve one lead |
| PATCH | `/api/v1/integrations/leads/:id` | Assignment and status |
| POST/GET | `/api/v1/integrations/leads/:id/followups` | Follow-ups |
| POST/GET | `/api/v1/integrations/tasks` | Tasks |
| GET/PATCH | `/api/v1/integrations/tasks/:id` | Task read/update |
| POST/GET | `/api/v1/integrations/activities` | Communication log only |
| GET | `/api/v1/integrations/reports/daily?date=YYYY-MM-DD` | Mock daily counts |
| POST | `/api/v1/integrations/n8n/callback` | Allow-listed n8n actions |
| POST | `/api/v1/integrations/n8n/events` | Dry-run outbound event, no HTTP to n8n |
| GET | `/api/v1/integrations/runs` | Recent gateway execution logs |

n8n callback allow-list: `lead.intake`, `lead.add_activity`, `lead.create_followup`, `lead.assign`, `lead.update_status`, `task.create`, `report.daily`.

Duplicate policy: match normalized phone (last 10 digits) or lowercase email, skip create.

This phase writes **only** the in-memory mock store. It does not insert or update `clients`, `lead_followups`, `lead_activities`, or `tasks`.

## Sample n8n HTTP requests

Replace the host and sign with the same HMAC key configured on the AJ server. These examples do not send mail or WhatsApp.

### HMAC helper (n8n Code node)

```javascript
const crypto = require("crypto");
const timestamp = Math.floor(Date.now() / 1000).toString();
const rawBody = JSON.stringify($json);
const signature = "sha256=" + crypto.createHmac("sha256", $env.AJ_INTEGRATION_HMAC_SECRET)
  .update(`${timestamp}.${rawBody}`)
  .digest("hex");
return [{ json: { ...$json, timestamp, signature, rawBody } }];
```

### Create a lead

```
POST /api/v1/integrations/leads
Content-Type: application/json
X-AJ-Timestamp: 1767180000
X-AJ-Signature: sha256=...
X-Correlation-Id: n8n-lead-1
Idempotency-Key: n8n:lead:website:1001
X-AJ-Brand: aj

{
  "lead_name": "Asha",
  "phone": "9876543210",
  "email": "asha@example.com",
  "source": "Website",
  "notes": "Asked about weekend batch"
}
```

### Assign and update status

```
PATCH /api/v1/integrations/leads/{id}
Idempotency-Key: n8n:lead:assign:1001

{
  "assigned_to": "11111111-1111-4111-8111-111111111111",
  "status": "Contacted"
}
```

### Follow-up

```
POST /api/v1/integrations/leads/{id}/followups
Idempotency-Key: n8n:followup:1001

{
  "follow_up_date": "2026-12-31",
  "follow_up_type": "Call",
  "notes": "Call after 5"
}
```

### Communication activity (no send)

```
POST /api/v1/integrations/activities
Idempotency-Key: n8n:activity:1001

{
  "lead_id": "{id}",
  "channel": "whatsapp",
  "direction": "out",
  "notes": "Drafted brochure message"
}
```

### n8n callback

```
POST /api/v1/integrations/n8n/callback
Idempotency-Key: n8n:callback:1001

{
  "action": "lead.intake",
  "payload": {
    "lead_name": "Asha",
    "phone": "9876543210"
  }
}
```

## Tests

From `AJ_Academy_OS`:

```
npm run test:gateway
```

Tests use mocked in-memory data and test-only env values. They do not touch production CRM rows.

## Out of scope for this phase

- Production SQL, deploy, or enabling the gateway on Vercel
- Live CRM writes
- Rebuilding n8n workflows
- Meta, WhatsApp Cloud, or outbound email/WhatsApp
- Birthmark Brahma API implementation
