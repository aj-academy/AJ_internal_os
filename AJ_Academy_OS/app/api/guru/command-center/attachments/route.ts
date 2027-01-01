import { NextResponse } from "next/server";
import { requireActiveStaffApi } from "@/lib/guru/command-centre/staffAuth";
import { attachmentContext, GURU_ATTACHMENT_MAX_FILES, summariseGuruAttachment } from "@/lib/guru/command-centre/attachments";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const session = await requireActiveStaffApi();
  if (session.response || !session.user) return session.response!;
  try {
    const form = await request.formData();
    const files = form.getAll("files").filter((item): item is File => item instanceof File);
    if (!files.length) return NextResponse.json({ error: "Choose at least one file." }, { status: 400 });
    if (files.length > GURU_ATTACHMENT_MAX_FILES) {
      return NextResponse.json({ error: "Attach up to 3 files at a time." }, { status: 400 });
    }
    const summaries = [];
    for (const file of files) {
      summaries.push(
        await summariseGuruAttachment({
          name: file.name,
          type: file.type,
          size: file.size,
          buffer: Buffer.from(await file.arrayBuffer()),
        }),
      );
    }
    return NextResponse.json({
      attachments: summaries.map((item) => ({
        name: item.name,
        type: item.type,
        size: item.size,
        kind: item.kind,
        preview: item.preview,
      })),
      summary: attachmentContext(summaries),
      crm_import: false,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read the attachment.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
