# GURU AI Knowledge Base (AJ only)

Admin module for maintaining AJ Academy knowledge entries. This phase does **not** connect an AI model, upload files, or read/write BB data.

## Database setup

1. Confirm the target is the AJ project `urgqnaxzeffgwfnlbixv` and that a recent recoverable backup exists.
2. In the SQL Editor, run **`AJ_Academy_SB/aj_guru_knowledge_schema.sql`** after `schema.sql` (profiles + `is_admin()` helpers).
3. Confirm tables/views exist: `aj_guru_knowledge_entries`, `aj_guru_knowledge_published`.
4. Do **not** apply this SQL until production migration is explicitly approved.

The script is additive and safe to re-run. It creates AJ-only rows (`brand = 'aj'`), RLS for **active** `admin` / `super_admin` users, indexes, grants, a revision counter, and a published-only view for future retrieval.

## Open locally

1. In `AJ_Academy_OS`, create `.env.local` with the AJ project `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` (see `SUPABASE_SETUP_GUIDE.md`).
2. `npm install` then `npm run dev`.
3. Sign in as an **active** admin or super-admin.
4. Open **GURU AI – Knowledge Base** in the admin sidebar, or go to [http://localhost:3000/admin/guru](http://localhost:3000/admin/guru).

Inactive admins and non-admin roles are redirected or receive `403` from `/api/admin/guru`.

## Behaviour notes

- Statuses: `draft`, `published`, `archived`.
- Categories are a fixed list (company profile, courses and services, pricing, FAQs, sales scripts, templates, brand guidelines, business rules). Settings does not currently provide a configurable GURU category list.
- Saves send `expected_revision`. A stale save returns HTTP 409 instead of overwriting a newer row.
- Future AI retrieval must read **`public.aj_guru_knowledge_published`** only (published AJ entries). Drafts and archived rows are excluded.
- The Command Centre at `/admin/guru/command-center` reads that published view only. See [GURU_COMMAND_CENTRE.md](./GURU_COMMAND_CENTRE.md).

## Test verification

Follow [GURU_TEST_VERIFICATION.md](./GURU_TEST_VERIFICATION.md). Confirm a recoverable backup before applying SQL to the live AJ project.
