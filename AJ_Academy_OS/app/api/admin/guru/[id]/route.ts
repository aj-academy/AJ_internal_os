import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeAuditLog } from "@/lib/hr/auditLog";
import { isValidUuid } from "@/lib/security/validate";
import { requireActiveAdminApi } from "@/lib/guru/auth";
import { attachGuruEditors } from "@/lib/guru/editors";
import {
  GURU_ENTRY_SELECT,
  guruTableMissingMessage,
  mapGuruEntry,
  parseExpectedRevision,
  parseGuruWriteInput,
} from "@/lib/guru/knowledge";

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, { params }: RouteParams) {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid entry id." }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data, error } = await admin
    .from("aj_guru_knowledge_entries")
    .select(GURU_ENTRY_SELECT)
    .eq("id", id)
    .eq("brand", "aj")
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: guruTableMissingMessage(error.message) ?? error.message ?? "Could not load knowledge entry." },
      { status: 400 },
    );
  }
  if (!data) {
    return NextResponse.json({ error: "Knowledge entry not found." }, { status: 404 });
  }

  const mapped = mapGuruEntry(data as Record<string, unknown>);
  if (!mapped) {
    return NextResponse.json({ error: "Knowledge entry could not be read." }, { status: 500 });
  }
  const [entry] = await attachGuruEditors(admin, [mapped]);
  return NextResponse.json({ entry });
}

export async function PATCH(request: Request, { params }: RouteParams) {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;

  const { id } = await params;
  if (!isValidUuid(id)) {
    return NextResponse.json({ error: "Invalid entry id." }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const record = (body ?? {}) as Record<string, unknown>;
  const expectedRevision = parseExpectedRevision(record.expected_revision);
  if (!expectedRevision) {
    return NextResponse.json(
      { error: "expected_revision is required so a newer save cannot be overwritten." },
      { status: 400 },
    );
  }

  const parsed = parseGuruWriteInput(record, { requirePublishContent: true });
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const admin = createAdminClient();
  const { data: current, error: currentError } = await admin
    .from("aj_guru_knowledge_entries")
    .select(GURU_ENTRY_SELECT)
    .eq("id", id)
    .eq("brand", "aj")
    .maybeSingle();

  if (currentError) {
    return NextResponse.json(
      {
        error:
          guruTableMissingMessage(currentError.message) ??
          currentError.message ??
          "Could not load knowledge entry.",
      },
      { status: 400 },
    );
  }
  if (!current) {
    return NextResponse.json({ error: "Knowledge entry not found." }, { status: 404 });
  }

  const currentMapped = mapGuruEntry(current as Record<string, unknown>);
  if (!currentMapped) {
    return NextResponse.json({ error: "Knowledge entry could not be read." }, { status: 500 });
  }
  if (currentMapped.revision !== expectedRevision) {
    const [latest] = await attachGuruEditors(admin, [currentMapped]);
    return NextResponse.json(
      {
        error: "This entry was updated by someone else. Reload the latest version before saving.",
        conflict: true,
        entry: latest,
      },
      { status: 409 },
    );
  }

  const { data, error } = await admin
    .from("aj_guru_knowledge_entries")
    .update({
      title: parsed.value.title,
      category: parsed.value.category,
      content: parsed.value.content,
      status: parsed.value.status,
      updated_by: session.user.id,
    })
    .eq("id", id)
    .eq("brand", "aj")
    .eq("revision", expectedRevision)
    .select(GURU_ENTRY_SELECT)
    .maybeSingle();

  if (error) {
    return NextResponse.json(
      { error: guruTableMissingMessage(error.message) ?? error.message ?? "Could not save knowledge entry." },
      { status: 400 },
    );
  }

  if (!data) {
    const { data: latestRow } = await admin
      .from("aj_guru_knowledge_entries")
      .select(GURU_ENTRY_SELECT)
      .eq("id", id)
      .eq("brand", "aj")
      .maybeSingle();
    const latestMapped = latestRow ? mapGuruEntry(latestRow as Record<string, unknown>) : null;
    const latest = latestMapped ? (await attachGuruEditors(admin, [latestMapped]))[0] : null;
    return NextResponse.json(
      {
        error: "This entry was updated by someone else. Reload the latest version before saving.",
        conflict: true,
        entry: latest,
      },
      { status: 409 },
    );
  }

  const mapped = mapGuruEntry(data as Record<string, unknown>);
  if (!mapped) {
    return NextResponse.json({ error: "Saved entry could not be read back." }, { status: 500 });
  }

  await writeAuditLog(admin, {
    actorId: session.user.id,
    action:
      mapped.status === "published"
        ? "guru_knowledge_publish"
        : mapped.status === "archived"
          ? "guru_knowledge_archive"
          : "guru_knowledge_update",
    module: "guru_knowledge",
    targetTable: "aj_guru_knowledge_entries",
    targetId: mapped.id,
    oldData: {
      title: currentMapped.title,
      category: currentMapped.category,
      status: currentMapped.status,
      revision: currentMapped.revision,
    },
    newData: {
      title: mapped.title,
      category: mapped.category,
      status: mapped.status,
      revision: mapped.revision,
    },
  });

  const [entry] = await attachGuruEditors(admin, [mapped]);
  return NextResponse.json({ entry });
}
