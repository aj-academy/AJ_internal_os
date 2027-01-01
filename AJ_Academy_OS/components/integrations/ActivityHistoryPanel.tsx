"use client";

import { useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { TablePagination } from "@/components/ui/TablePagination";
import { selectClass } from "@/components/integrations/integrationUi";
import { formatDateTimeIST } from "@/lib/datetime";
import {
  INTEGRATION_PROVIDER_LABELS,
  INTEGRATION_PROVIDERS,
  type IntegrationProvider,
  type IntegrationRunRecord,
  type IntegrationRunStatus,
} from "@/types/integrations";

function resultLabel(status: IntegrationRunStatus): string {
  if (status === "failed") return "Failure";
  if (status === "processed" || status === "received") return "Success";
  return status;
}

const STATUS_OPTIONS: Array<"all" | IntegrationRunStatus> = [
  "all",
  "received",
  "processed",
  "duplicate",
  "failed",
  "paused",
  "skipped",
];

export function ActivityHistoryPanel({
  runs,
  loading,
  providerFilter,
  onProviderFilterChange,
}: {
  runs: IntegrationRunRecord[];
  loading: boolean;
  providerFilter: "all" | IntegrationProvider;
  onProviderFilterChange: (value: "all" | IntegrationProvider) => void;
}) {
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | IntegrationRunStatus>("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return runs.filter((run) => {
      if (statusFilter !== "all" && run.status !== statusFilter) return false;
      if (!query) return true;
      return (
        run.event_name.toLowerCase().includes(query) ||
        INTEGRATION_PROVIDER_LABELS[run.provider].toLowerCase().includes(query) ||
        (run.safe_error ?? "").toLowerCase().includes(query) ||
        run.status.toLowerCase().includes(query)
      );
    });
  }, [runs, search, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  return (
    <div className="space-y-4">
      <div className="grid gap-2 md:grid-cols-3">
        <Input
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(1);
          }}
          placeholder="Search activity"
          aria-label="Search activity history"
        />
        <select
          aria-label="Filter activity by provider"
          className={selectClass}
          value={providerFilter}
          onChange={(event) => {
            onProviderFilterChange(event.target.value as "all" | IntegrationProvider);
            setPage(1);
          }}
        >
          <option value="all">All providers</option>
          {INTEGRATION_PROVIDERS.map((provider) => (
            <option key={provider} value={provider}>
              {INTEGRATION_PROVIDER_LABELS[provider]}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter activity by status"
          className={selectClass}
          value={statusFilter}
          onChange={(event) => {
            setStatusFilter(event.target.value as "all" | IntegrationRunStatus);
            setPage(1);
          }}
        >
          {STATUS_OPTIONS.map((status) => (
            <option key={status} value={status}>
              {status === "all" ? "All statuses" : status}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }).map((_, index) => (
            <div key={index} className="h-12 animate-pulse rounded-xl bg-[#f4efe4]" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[#e8dcc8] px-4 py-10 text-center text-sm text-[#6b5d4d]">
          No integration activity matches these filters.
        </p>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-2xl border border-[#e8dcc8] md:block">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#fffdf8] text-[#6b5d4d]">
                <tr>
                  {["Date and time", "Integration", "Event", "Result", "Details"].map((heading) => (
                    <th key={heading} className="px-4 py-3 font-medium">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#efe6d6] text-[#3d3428]">
                {pageRows.map((run) => (
                  <tr key={run.id}>
                    <td className="px-4 py-3 whitespace-nowrap">{formatDateTimeIST(run.created_at)}</td>
                    <td className="px-4 py-3">{INTEGRATION_PROVIDER_LABELS[run.provider]}</td>
                    <td className="px-4 py-3">{run.event_name}</td>
                    <td className="px-4 py-3 capitalize">{resultLabel(run.status)}</td>
                    <td className="px-4 py-3 text-[#6b5d4d]">{run.safe_error ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="space-y-2 md:hidden">
            {pageRows.map((run) => (
              <li key={run.id} className="rounded-xl border border-[#e8dcc8] px-3 py-3">
                <p className="text-sm font-medium text-[#3d3428]">{run.event_name}</p>
                <p className="text-xs text-[#6b5d4d]">
                  {INTEGRATION_PROVIDER_LABELS[run.provider]} · {formatDateTimeIST(run.created_at)}
                </p>
                <p className="mt-1 text-xs capitalize text-[#3d3428]">{resultLabel(run.status)}</p>
                {run.safe_error ? <p className="mt-1 text-xs text-[#6b5d4d]">{run.safe_error}</p> : null}
              </li>
            ))}
          </ul>
          <TablePagination
            page={currentPage}
            totalPages={totalPages}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            alwaysShow={false}
          />
        </>
      )}
    </div>
  );
}
