import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeAuditLog } from "@/lib/hr/auditLog";
import { requireActiveAdminApi } from "@/lib/guru/auth";
import { attachGuruEditors } from "@/lib/guru/editors";
import {
  GURU_ENTRY_SELECT,
  escapeIlike,
  guruTableMissingMessage,
  isGuruCategory,
  isGuruStatus,
  mapGuruEntry,
  parseGuruSearch,
  parseGuruWriteInput,
} from "@/lib/guru/knowledge";

export async function GET(request: Request) {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;

  const { searchParams } = new URL(request.url);
  const q = parseGuruSearch(searchParams.get("q"));
  const statusParam = searchParams.get("status")?.trim() ?? "";
  const categoryParam = searchParams.get("category")?.trim() ?? "";

  if (statusParam && statusParam !== "all" && !isGuruStatus(statusParam)) {
    return NextResponse.json({ error: "Invalid status filter." }, { status: 400 });
  }
  if (categoryParam && categoryParam !== "all" && !isGuruCategory(categoryParam)) {
    return NextResponse.json({ error: "Invalid category filter." }, { status: 400 });
  }

  const admin = createAdminClient();
  let query = admin
    .from("aj_guru_knowledge_entries")
    .select(GURU_ENTRY_SELECT)
    .eq("brand", "aj")
    .order("updated_at", { ascending: false });

  if (statusParam && statusParam !== "all") {
    query = query.eq("status", statusParam);
  }
  if (categoryParam && categoryParam !== "all") {
    query = query.eq("category", categoryParam);
  }
  if (q) {
    const escaped = escapeIlike(q);
    query = query.or(`title.ilike.%${escaped}%,content.ilike.%${escaped}%`);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json(
      { error: guruTableMissingMessage(error.message) ?? error.message ?? "Could not load knowledge entries." },
      { status: 400 },
    );
  }

  const mapped = (data ?? [])
    .map((row) => mapGuruEntry(row as Record<string, unknown>))
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
  const entries = await attachGuruEditors(admin, mapped);
  return NextResponse.json({ entries });
}

export async function POST(request: Request) {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = parseGuruWriteInput((body ?? {}) as Record<string, unknown>, {
    requirePublishContent: true,
  });
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("aj_guru_knowledge_entries")
    .insert({
      brand: "aj",
      title: parsed.value.title,
      category: parsed.value.category,
      content: parsed.value.content,
      status: parsed.value.status,
      created_by: session.user.id,
      updated_by: session.user.id,
    })
    .select(GURU_ENTRY_SELECT)
    .single();

  if (error || !data) {
    return NextResponse.json(
      { error: guruTableMissingMessage(error?.message) ?? error?.message ?? "Could not create knowledge entry." },
      { status: 400 },
    );
  }

  const mapped = mapGuruEntry(data as Record<string, unknown>);
  if (!mapped) {
    return NextResponse.json({ error: "Created entry could not be read back." }, { status: 500 });
  }

  await writeAuditLog(admin, {
    actorId: session.user.id,
    action: "guru_knowledge_create",
    module: "guru_knowledge",
    targetTable: "aj_guru_knowledge_entries",
    targetId: mapped.id,
    newData: { title: mapped.title, category: mapped.category, status: mapped.status, revision: mapped.revision },
  });

  const [entry] = await attachGuruEditors(admin, [mapped]);
  return NextResponse.json({ entry });
}
