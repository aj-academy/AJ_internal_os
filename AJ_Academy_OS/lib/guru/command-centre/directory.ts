import { createClient } from "@/lib/supabase/server";
import { employeeAssignedTo, isAdminActor, type GuruCrmActor } from "@/lib/guru/command-centre/actor";

export type GuruDirectoryRecord = {
  id: string;
  name: string;
  phone: string;
  assigned_to?: string | null;
};

type DirectoryReader = (actor?: GuruCrmActor | null) => Promise<GuruDirectoryRecord[]>;

let directoryOverride: DirectoryReader | null = null;

export function setCrmDirectoryReaderForTests(reader: DirectoryReader | null) {
  directoryOverride = reader;
}

export function scopeDirectoryRecords(records: GuruDirectoryRecord[], actor?: GuruCrmActor | null): GuruDirectoryRecord[] {
  if (!actor || isAdminActor(actor)) return records;
  if (!actor.id) return [];
  return records.filter((row) => row.assigned_to === actor.id);
}

export async function readCrmDirectory(actor?: GuruCrmActor | null): Promise<GuruDirectoryRecord[]> {
  if (directoryOverride) return scopeDirectoryRecords(await directoryOverride(actor), actor);
  try {
    const supabase = await createClient();
    let query = supabase.from("clients").select("id,name,phone,assigned_to").limit(500);
    const assignedTo = employeeAssignedTo(actor);
    if (actor && !isAdminActor(actor) && !actor.id) return [];
    if (assignedTo) query = query.eq("assigned_to", assignedTo);
    const { data, error } = await query;
    if (error || !data) return [];
    const records = data
      .map((row) => ({
        id: typeof row.id === "string" ? row.id : "",
        name: typeof row.name === "string" ? row.name : "",
        phone: typeof row.phone === "string" ? row.phone : "",
        assigned_to: typeof row.assigned_to === "string" ? row.assigned_to : null,
      }))
      .filter((row) => row.id && row.name);
    return scopeDirectoryRecords(records, actor);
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
