import { createAdminClient } from "@/lib/supabase/admin";

export type GuruDirectoryRecord = {
  id: string;
  name: string;
  phone: string;
};

type DirectoryReader = () => Promise<GuruDirectoryRecord[]>;

let directoryOverride: DirectoryReader | null = null;

export function setCrmDirectoryReaderForTests(reader: DirectoryReader | null) {
  directoryOverride = reader;
}

export async function readCrmDirectory(): Promise<GuruDirectoryRecord[]> {
  if (directoryOverride) return directoryOverride();
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from("clients").select("id,name,phone").limit(500);
    if (error || !data) return [];
    return data
      .map((row) => ({
        id: typeof row.id === "string" ? row.id : "",
        name: typeof row.name === "string" ? row.name : "",
        phone: typeof row.phone === "string" ? row.phone : "",
      }))
      .filter((row) => row.id && row.name);
  } catch {
    return [];
  }
}

export function findDirectoryMatches(records: GuruDirectoryRecord[], query: string): GuruDirectoryRecord[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const digits = needle.replace(/\D/g, "");
  return records.filter((row) => {
    const name = row.name.toLowerCase();
    const phone = row.phone.replace(/\D/g, "");
    return name.includes(needle) || (digits.length >= 6 && phone.includes(digits));
  });
}
