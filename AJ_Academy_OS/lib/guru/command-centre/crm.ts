import { createClient } from "@/lib/supabase/server";
import type { GuruCrmSnapshot } from "@/types/guru-command-centre";
import { employeeAssignedTo, isAdminActor, type GuruCrmActor } from "@/lib/guru/command-centre/actor";

type SnapshotReader = (actor?: GuruCrmActor | null) => Promise<GuruCrmSnapshot>;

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

export function scopeClientRows<T extends { assigned_to?: string | null }>(
  rows: T[],
  actor?: GuruCrmActor | null,
): T[] {
  if (!actor || isAdminActor(actor)) return rows;
  if (!actor.id) return [];
  return rows.filter((row) => row.assigned_to === actor.id);
}

/** Read-only AJ CRM summary. Uses the signed-in user client so employee RLS applies. Never writes. */
export async function readCrmSnapshot(actor?: GuruCrmActor | null): Promise<GuruCrmSnapshot> {
  if (snapshotReaderOverride) return snapshotReaderOverride(actor);

  try {
    if (actor && !isAdminActor(actor) && !actor.id) return mockSnapshot();
    const supabase = await createClient();
    let query = supabase.from("clients").select("id,status,assigned_to").limit(2000);
    const assignedTo = employeeAssignedTo(actor);
    if (assignedTo) query = query.eq("assigned_to", assignedTo);
    const { data, error } = await query;
    if (error || !data) return mockSnapshot();

    const scoped = scopeClientRows(
      data.map((row) => ({
        id: typeof row.id === "string" ? row.id : "",
        status: typeof row.status === "string" ? row.status : "Unknown",
        assigned_to: typeof row.assigned_to === "string" ? row.assigned_to : null,
      })),
      actor,
    );
    const assignedIds = new Set(scoped.map((row) => row.id).filter(Boolean));
    const statuses = scoped.map((row) => row.status);
    let followupsPending = 0;
    const followups = await supabase.from("lead_followups").select("id,assigned_employee_id,client_id").eq("status", "Pending");
    if (!followups.error && Array.isArray(followups.data)) {
      followupsPending = followups.data.filter((row) => {
        if (!assignedTo) return true;
        if (row.assigned_employee_id === assignedTo) return true;
        return typeof row.client_id === "string" && assignedIds.has(row.client_id);
      }).length;
    }

    return {
      mocked: false,
      leads_total: scoped.length,
      leads_by_status: countBy(statuses),
      followups_pending: followupsPending,
      source: "crm",
    };
  } catch {
    return mockSnapshot();
  }
}
