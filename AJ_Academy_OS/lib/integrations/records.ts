import {
  INTEGRATION_PROVIDERS,
  INTEGRATION_PROVIDER_LABELS,
  NOT_CONNECTED_LABEL,
  type IntegrationProvider,
  type IntegrationRecord,
  type IntegrationRunRecord,
  type IntegrationRunStatus,
} from "@/types/integrations";

const RUN_STATUSES: IntegrationRunStatus[] = [
  "received",
  "processed",
  "duplicate",
  "failed",
  "paused",
  "skipped",
];

export function isIntegrationProvider(value: unknown): value is IntegrationProvider {
  return typeof value === "string" && (INTEGRATION_PROVIDERS as readonly string[]).includes(value);
}

function isDuplicateKeyError(message: string): boolean {
  return /duplicate key|unique constraint|23505/i.test(message);
}

function isMissingTableError(message: string, tablePattern: RegExp): boolean {
  if (!message || isDuplicateKeyError(message)) return false;
  const missingTable =
    /could not find the table|schema cache|does not exist|undefined table|42P01/i.test(message);
  return missingTable && tablePattern.test(message);
}

export function integrationsTableMissingMessage(errorMessage: string | undefined): string | null {
  const message = errorMessage ?? "";
  if (isMissingTableError(message, /aj_integration_provider_/i)) {
    return "Integration configuration tables are missing. Run AJ_Academy_SB/aj_integration_configuration_schema.sql, then reload.";
  }
  if (isMissingTableError(message, /aj_integrations|aj_integration_runs/i)) {
    return "Integration tables are missing. Run AJ_Academy_SB/aj_integrations_schema.sql in the test Supabase project, then reload.";
  }
  return null;
}

export function sanitizeSafeError(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) return null;
  return trimmed
    .replace(/(api[_-]?key|secret|token|password|authorization)\s*[:=]\s*\S+/gi, "$1=[redacted]")
    .slice(0, 280);
}

export function mapIntegration(row: Record<string, unknown>): IntegrationRecord | null {
  if (!isIntegrationProvider(row.provider)) return null;
  if (typeof row.id !== "string") return null;
  return {
    id: row.id,
    provider: row.provider,
    display_name:
      typeof row.display_name === "string" && row.display_name.trim()
        ? row.display_name
        : INTEGRATION_PROVIDER_LABELS[row.provider],
    enabled: Boolean(row.enabled),
    paused: Boolean(row.paused),
    test_mode: true,
    connection_status:
      row.connection_status === "configured" ||
      row.connection_status === "connected" ||
      row.connection_status === "connection_failed" ||
      row.connection_status === "pending" ||
      row.connection_status === "error" ||
      row.connection_status === "not_configured"
        ? row.connection_status
        : "not_connected",
    last_health_check_at: typeof row.last_health_check_at === "string" ? row.last_health_check_at : null,
    last_health_status: typeof row.last_health_status === "string" ? row.last_health_status : null,
    updated_at: typeof row.updated_at === "string" ? row.updated_at : "",
    connected: row.connection_status === "connected",
    connection_label:
      row.connection_status === "connected"
        ? "Connected"
        : row.connection_status === "connection_failed"
          ? "Connection failed"
          : row.connection_status === "configured"
            ? "Configured"
            : NOT_CONNECTED_LABEL,
    display_status: !row.enabled
      ? "disabled"
      : row.connection_status === "connected"
        ? "connected"
        : row.connection_status === "connection_failed"
          ? "connection_failed"
          : row.connection_status === "configured"
            ? "configured"
            : "not_configured",
  };
}

export function mapIntegrationRun(row: Record<string, unknown>): IntegrationRunRecord | null {
  if (typeof row.id !== "string" || !isIntegrationProvider(row.provider)) return null;
  const status = typeof row.status === "string" ? row.status : "";
  if (!RUN_STATUSES.includes(status as IntegrationRunStatus)) return null;
  const direction = row.direction === "in" || row.direction === "out" || row.direction === "admin" ? row.direction : null;
  if (!direction) return null;
  return {
    id: row.id,
    provider: row.provider,
    direction,
    event_name: typeof row.event_name === "string" ? row.event_name : "",
    correlation_id: typeof row.correlation_id === "string" ? row.correlation_id : null,
    status: status as IntegrationRunStatus,
    safe_error: sanitizeSafeError(row.safe_error),
    created_at: typeof row.created_at === "string" ? row.created_at : "",
    processed_at: typeof row.processed_at === "string" ? row.processed_at : null,
  };
}
