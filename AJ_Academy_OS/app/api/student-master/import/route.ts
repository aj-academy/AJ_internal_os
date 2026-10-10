import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireStaffApiSession } from "@/lib/security";
import {
  STUDENT_MASTER_IMPORT_CHUNK,
  sanitizeStudentMasterImportRow,
} from "@/lib/student-lead-master/bulkImport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type InsertStats = {
  inserted: number;
  failed: number;
  errors: string[];
};

async function insertRows(
  admin: ReturnType<typeof createAdminClient>,
  rows: Record<string, unknown>[],
): Promise<InsertStats> {
  if (!rows.length) return { inserted: 0, failed: 0, errors: [] };

  const { error } = await admin.from("clients").insert(rows);
  if (!error) return { inserted: rows.length, failed: 0, errors: [] };
  if (rows.length === 1) {
    return { inserted: 0, failed: 1, errors: [error.message] };
  }

  const mid = Math.ceil(rows.length / 2);
  const [left, right] = await Promise.all([
    insertRows(admin, rows.slice(0, mid)),
    insertRows(admin, rows.slice(mid)),
  ]);
  return {
    inserted: left.inserted + right.inserted,
    failed: left.failed + right.failed,
    errors: [...left.errors, ...right.errors].slice(0, 8),
  };
}

/**
 * POST /api/student-master/import
 * Staff session. Inserts one chunk of Student Master leads (max 400).
 * Employees are always assigned the uploading user.
 */
export async function POST(request: Request) {
  const { response, user, profile } = await requireStaffApiSession();
  if (response || !user || !profile) return response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const rawRows = Array.isArray((body as { rows?: unknown }).rows)
    ? ((body as { rows: unknown[] }).rows)
    : [];
  if (!rawRows.length) {
    return NextResponse.json({ error: "No rows to import." }, { status: 400 });
  }
  if (rawRows.length > STUDENT_MASTER_IMPORT_CHUNK) {
    return NextResponse.json(
      { error: `Send at most ${STUDENT_MASTER_IMPORT_CHUNK} rows per request.` },
      { status: 400 },
    );
  }

  const isAdmin = profile.role === "admin" || profile.role === "super_admin";
  const prepared: Record<string, unknown>[] = [];
  for (const raw of rawRows) {
    const row = sanitizeStudentMasterImportRow(raw);
    if (!row) continue;
    const assignedTo =
      isAdmin && typeof (raw as { assigned_to?: unknown })?.assigned_to === "string"
        ? String((raw as { assigned_to: string }).assigned_to).trim() || user.id
        : user.id;
    prepared.push({
      ...row,
      assigned_to: assignedTo,
      assigned_by: user.id,
    });
  }

  if (!prepared.length) {
    return NextResponse.json({ error: "No valid student rows in this chunk." }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    const result = await insertRows(admin, prepared);
    return NextResponse.json(result);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Import failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
