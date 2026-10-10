import { readApiJson } from "@/lib/readApiJson";

export const STUDENT_MASTER_IMPORT_MAX_ROWS = 10_000;
export const STUDENT_MASTER_IMPORT_CHUNK = 400;
export const STUDENT_MASTER_IMPORT_CONCURRENCY = 3;
export const STUDENT_MASTER_IMPORT_CONFLICT_REVIEW_MAX = 50;

const TEXT_KEYS = [
  "lead_name",
  "name",
  "phone",
  "whatsapp",
  "email",
  "city",
  "current_profile",
  "degree",
  "college_company",
  "company_name",
  "year_of_passing",
  "employment_status",
  "interested_program",
  "service_interest",
  "career_goal",
  "preferred_job_role",
  "current_skill_level",
  "main_career_problem",
  "joining_timeline",
  "payment_plan",
  "parent_approval_required",
  "decision_maker",
  "preferred_batch",
  "laptop_availability",
  "source",
  "lead_stage",
  "status",
  "priority",
  "primary_objection",
  "follow_up_date",
  "payment_status",
  "admission_status",
] as const;

const NUMBER_KEYS = ["current_salary", "target_salary", "budget", "fee_quoted", "final_fee"] as const;

function textOrNull(value: unknown): string | null {
  const text = String(value ?? "").trim();
  return text ? text : null;
}

function numberOrNull(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(String(value).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function sanitizeStudentMasterImportRow(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const leadName = String(row.lead_name ?? row.name ?? "").trim();
  if (!leadName) return null;

  const out: Record<string, unknown> = {
    lead_name: leadName,
    name: String(row.name ?? leadName).trim() || leadName,
  };

  for (const key of TEXT_KEYS) {
    if (key === "lead_name" || key === "name") continue;
    out[key] = textOrNull(row[key]);
  }
  for (const key of NUMBER_KEYS) {
    out[key] = numberOrNull(row[key]);
  }

  if (!out.status) out.status = "New";
  if (!out.priority) out.priority = "Warm";
  return out;
}

export function chunkItems<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export async function runWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
  onItemDone?: (result: R, index: number) => void,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  async function run() {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      const result = await worker(items[index], index);
      results[index] = result;
      onItemDone?.(result, index);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, () => run()));
  return results;
}

export type StudentMasterImportChunkResult = {
  inserted: number;
  failed: number;
  errors: string[];
};

export async function postStudentMasterImportChunk(
  rows: Record<string, unknown>[],
): Promise<StudentMasterImportChunkResult> {
  const res = await fetch("/api/student-master/import", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ rows }),
  });
  const json = await readApiJson<{
    inserted?: number;
    failed?: number;
    errors?: string[];
    error?: string;
  }>(res);
  if (!res.ok) {
    throw new Error(json.error || "Import upload failed.");
  }
  return {
    inserted: Number(json.inserted) || 0,
    failed: Number(json.failed) || 0,
    errors: Array.isArray(json.errors) ? json.errors.map(String).filter(Boolean) : [],
  };
}
