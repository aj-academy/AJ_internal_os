import { isValidUuid, trimString } from "@/lib/security/validate";
import {
  GURU_CONTENT_MAX,
  GURU_KNOWLEDGE_CATEGORIES,
  GURU_KNOWLEDGE_STATUSES,
  GURU_SEARCH_MAX,
  GURU_TITLE_MAX,
  type GuruKnowledgeCategory,
  type GuruKnowledgeEditor,
  type GuruKnowledgeEntry,
  type GuruKnowledgeStatus,
} from "@/types/guru-knowledge";

export const GURU_ENTRY_SELECT =
  "id,brand,title,category,content,status,revision,created_by,updated_by,created_at,updated_at,published_at,archived_at";

export function isGuruCategory(value: unknown): value is GuruKnowledgeCategory {
  return typeof value === "string" && (GURU_KNOWLEDGE_CATEGORIES as readonly string[]).includes(value);
}

export function isGuruStatus(value: unknown): value is GuruKnowledgeStatus {
  return typeof value === "string" && (GURU_KNOWLEDGE_STATUSES as readonly string[]).includes(value);
}

export function parseGuruSearch(value: string | null): string {
  return trimString(value ?? "", GURU_SEARCH_MAX);
}

export function escapeIlike(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/%/g, "\\%")
    .replace(/_/g, "\\_")
    .replace(/,/g, " ")
    .replace(/[()]/g, " ");
}

export function parseExpectedRevision(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 1) return value;
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim());
    if (Number.isInteger(n) && n >= 1) return n;
  }
  return null;
}

export type GuruWriteInput = {
  title: string;
  category: GuruKnowledgeCategory;
  content: string;
  status: GuruKnowledgeStatus;
};

export function parseGuruWriteInput(
  body: Record<string, unknown>,
  options: { requirePublishContent: boolean },
): { ok: true; value: GuruWriteInput } | { ok: false; error: string } {
  const title = trimString(body.title, GURU_TITLE_MAX);
  const category = body.category;
  const content = typeof body.content === "string" ? body.content.replace(/\r\n/g, "\n") : "";
  const statusRaw = body.status ?? "draft";

  if (!title) {
    return { ok: false, error: "Title is required." };
  }
  if (!isGuruCategory(category)) {
    return { ok: false, error: "Choose a valid category." };
  }
  if (!isGuruStatus(statusRaw)) {
    return { ok: false, error: "Status must be draft, published, or archived." };
  }
  if (content.length > GURU_CONTENT_MAX) {
    return { ok: false, error: `Content must be ${GURU_CONTENT_MAX.toLocaleString()} characters or fewer.` };
  }
  if (options.requirePublishContent && statusRaw === "published" && !content.trim()) {
    return { ok: false, error: "Published entries need content." };
  }

  return {
    ok: true,
    value: { title, category, content, status: statusRaw },
  };
}

function asEditor(value: unknown): GuruKnowledgeEditor | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.id !== "string") return null;
  return {
    id: row.id,
    full_name: typeof row.full_name === "string" ? row.full_name : null,
    email: typeof row.email === "string" ? row.email : null,
  };
}

export function mapGuruEntry(row: Record<string, unknown>): GuruKnowledgeEntry | null {
  const id = typeof row.id === "string" ? row.id : "";
  if (!isValidUuid(id)) return null;
  if (!isGuruCategory(row.category) || !isGuruStatus(row.status)) return null;
  const revision = typeof row.revision === "number" ? row.revision : Number(row.revision);
  if (!Number.isInteger(revision) || revision < 1) return null;

  return {
    id,
    brand: "aj",
    title: typeof row.title === "string" ? row.title : "",
    category: row.category,
    content: typeof row.content === "string" ? row.content : "",
    status: row.status,
    revision,
    created_by: typeof row.created_by === "string" ? row.created_by : null,
    updated_by: typeof row.updated_by === "string" ? row.updated_by : null,
    created_at: typeof row.created_at === "string" ? row.created_at : "",
    updated_at: typeof row.updated_at === "string" ? row.updated_at : "",
    published_at: typeof row.published_at === "string" ? row.published_at : null,
    archived_at: typeof row.archived_at === "string" ? row.archived_at : null,
    created_by_profile: asEditor(row.created_by_profile),
    updated_by_profile: asEditor(row.updated_by_profile),
  };
}

export function guruTableMissingMessage(errorMessage: string | undefined): string | null {
  const message = errorMessage ?? "";
  if (/aj_guru_knowledge|schema cache|does not exist|Could not find the table/i.test(message)) {
    return "Knowledge Base tables are missing. Run AJ_Academy_SB/aj_guru_knowledge_schema.sql in the test Supabase project, then reload.";
  }
  return null;
}
