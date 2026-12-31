import { createAdminClient } from "@/lib/supabase/admin";
import type { GuruCrmSnapshot } from "@/types/guru-command-centre";

type SnapshotReader = () => Promise<GuruCrmSnapshot>;

let snapshotReaderOverride: SnapshotReader | null = null;

export function setCrmSnapshotReaderForTests(reader: SnapshotReader | null) {
  snapshotReaderOverride = reader;
}

function mockSnapshot(): GuruCrmSnapshot {
  return {
    mocked: true,
    leads_total: 0,
    leads_by_status: {},
    followups_pending: 0,
    source: "mock",
  };
}

function countBy(values: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const value of values) {
    const key = value.trim() || "Unknown";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** Read-only AJ CRM summary. Never writes clients, follow-ups, or activities. */
export async function readCrmSnapshot(): Promise<GuruCrmSnapshot> {
  if (snapshotReaderOverride) return snapshotReaderOverride();

  try {
    const admin = createAdminClient();
    const { data, error } = await admin.from("clients").select("status").limit(2000);
    if (error || !data) return mockSnapshot();

    const statuses = data.map((row) => (typeof row.status === "string" ? row.status : "Unknown"));
    let followupsPending = 0;
    const followups = await admin
      .from("lead_followups")
      .select("id", { count: "exact", head: true })
      .eq("status", "Pending");
    if (!followups.error && typeof followups.count === "number") {
      followupsPending = followups.count;
    }

    return {
      mocked: false,
      leads_total: data.length,
      leads_by_status: countBy(statuses),
      followups_pending: followupsPending,
      source: "crm",
    };
  } catch {
    return mockSnapshot();
  }
}
