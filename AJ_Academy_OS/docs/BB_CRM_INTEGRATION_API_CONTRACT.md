# Birthmark Brahma CRM Integration API contract

This document is for the Birthmark Brahma developer. BB CRM lives in a separate repository and database. AJ OS does **not** implement BB endpoints, share sessions, or read BB records.

Implement this contract in the BB repo if BB later needs machine access for its own n8n workflows.

## Isolation

- BB APIs must accept only `X-BB-Brand: bb` or an omitted brand that defaults to BB.
- Reject `aj` and any AJ credential.
- Do not accept AJ HMAC keys, AJ tokens, AJ cookies, or AJ service-role keys.
- Do not write AJ `clients`, `lead_followups`, `lead_activities`, or `tasks`.

## Defaults

- Gateway disabled until an explicit BB server flag is on.
- Mock or dry-run mode for development.
- Real BB writes off by default.
- Outbound email / WhatsApp / n8n delivery off by default.

## Base path

`/api/v1/integrations`

Suggested endpoints, matching the AJ gateway shape:

| Method | Path | Scope |
|--------|------|-------|
| GET | `/health` | public |
| POST/GET | `/leads` | `leads.write` / `leads.read` |
| GET/PATCH | `/leads/:id` | `leads.read` / `leads.write` |
| POST/GET | `/leads/:id/followups` | `followups.write` / `leads.read` |
| POST/GET | `/tasks` | `tasks.write` / `tasks.read` |
| GET/PATCH | `/tasks/:id` | `tasks.read` / `tasks.write` |
| POST/GET | `/activities` | `activities.write` / `leads.read` |
| GET | `/reports/daily` | `reports.read` |
| POST | `/n8n/callback` | `n8n.callback` |
| POST | `/n8n/events` | `n8n.callback` dry-run only |

## Authentication

Use HMAC SHA-256 over:

```
v2
METHOD
PATH
canonical_query
timestamp
nonce
sha256(rawBody)
```

Headers: `X-BB-Timestamp`, `X-BB-Nonce`, `X-BB-Signature`.

Alternatively use scoped bearer tokens hashed at rest. Never use a staff password.

Reject reused nonces and timestamps outside a 5 minute window.

## Writes

- Require `Idempotency-Key`.
- Replay returns the original result.
- Duplicate leads match BB phone / email rules and skip create unless a later BB policy allows update.
- Validate BB assignees, statuses, and follow-up rules against the BB application, not AJ lists.
- Activity endpoints log communication only. They must not send messages.

## Errors

| Status | Meaning |
|--------|---------|
| 401 | Missing or invalid machine auth |
| 403 | Wrong brand, disabled credential, missing scope, or live writes off |
| 409 | Optional conflict if BB chooses not to skip duplicates |
| 429 | Rate limited |
| 503 | Gateway disabled |

## n8n

n8n workflows stay hosted outside BB CRM. BB should expose signed callbacks only. Do not rebuild n8n inside the CRM.

## Out of scope for AJ OS

AJ will not add BB routes, BB SQL, or BB credentials to this repository.
