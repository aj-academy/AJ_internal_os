import type { SupabaseClient } from "@supabase/supabase-js";
import type { GuruKnowledgeEditor, GuruKnowledgeEntry } from "@/types/guru-knowledge";

export async function attachGuruEditors(
  client: SupabaseClient,
  entries: GuruKnowledgeEntry[],
): Promise<GuruKnowledgeEntry[]> {
  const ids = [
    ...new Set(
      entries.flatMap((entry) => [entry.created_by, entry.updated_by]).filter((id): id is string => Boolean(id)),
    ),
  ];
  if (ids.length === 0) return entries;

  const { data } = await client.from("profiles").select("id,full_name,email").in("id", ids);
  const byId = new Map<string, GuruKnowledgeEditor>();
  for (const row of data ?? []) {
    if (typeof row.id !== "string") continue;
    byId.set(row.id, {
      id: row.id,
      full_name: typeof row.full_name === "string" ? row.full_name : null,
      email: typeof row.email === "string" ? row.email : null,
    });
  }

  return entries.map((entry) => ({
    ...entry,
    created_by_profile: entry.created_by ? (byId.get(entry.created_by) ?? null) : null,
    updated_by_profile: entry.updated_by ? (byId.get(entry.updated_by) ?? null) : null,
  }));
}
