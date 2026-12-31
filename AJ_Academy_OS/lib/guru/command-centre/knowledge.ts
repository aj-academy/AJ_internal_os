import { createAdminClient } from "@/lib/supabase/admin";
import type { GuruPublishedKnowledge } from "@/types/guru-command-centre";

export const GURU_PUBLISHED_VIEW = "aj_guru_knowledge_published";

type KnowledgeReader = (categories: string[]) => Promise<GuruPublishedKnowledge[]>;

let knowledgeReaderOverride: KnowledgeReader | null = null;

export function setPublishedKnowledgeReaderForTests(reader: KnowledgeReader | null) {
  knowledgeReaderOverride = reader;
}

function mapPublishedRow(row: Record<string, unknown>): GuruPublishedKnowledge | null {
  if (typeof row.id !== "string" || typeof row.title !== "string" || typeof row.category !== "string") {
    return null;
  }
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    content: typeof row.content === "string" ? row.content : "",
  };
}

/** AI retrieval must read the published AJ view only. Drafts and archived rows are excluded. */
export async function readPublishedKnowledge(categories: string[]): Promise<GuruPublishedKnowledge[]> {
  if (knowledgeReaderOverride) return knowledgeReaderOverride(categories);

  try {
    const admin = createAdminClient();
    let query = admin
      .from(GURU_PUBLISHED_VIEW)
      .select("id,title,category,content")
      .eq("brand", "aj")
      .order("updated_at", { ascending: false })
      .limit(12);
    if (categories.length) {
      query = query.in("category", categories);
    }
    const { data, error } = await query;
    if (error || !data) return [];
    return data
      .map((row) => mapPublishedRow(row as Record<string, unknown>))
      .filter((row): row is GuruPublishedKnowledge => Boolean(row));
  } catch {
    return [];
  }
}

export function publishedKnowledgeSource(): string {
  return GURU_PUBLISHED_VIEW;
}
