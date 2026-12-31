import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { requireActiveAdminApi } from "@/lib/integrations/auth";
import {
  integrationsTableMissingMessage,
  isIntegrationProvider,
  mapIntegrationRun,
} from "@/lib/integrations/records";

export async function GET(request: Request) {
  const session = await requireActiveAdminApi();
  if (session.response || !session.user) return session.response!;

  const { searchParams } = new URL(request.url);
  const providerParam = searchParams.get("provider")?.trim() ?? "";
  if (providerParam && providerParam !== "all" && !isIntegrationProvider(providerParam)) {
    return NextResponse.json({ error: "Unknown provider filter." }, { status: 400 });
  }

  const admin = createAdminClient();
  let query = admin
    .from("aj_integration_runs")
    .select("id,provider,direction,event_name,correlation_id,status,safe_error,created_at,processed_at")
    .eq("brand", "aj")
    .order("created_at", { ascending: false })
    .limit(100);

  if (providerParam && providerParam !== "all") {
    query = query.eq("provider", providerParam);
  }

  const { data, error } = await query;
  if (error) {
    return NextResponse.json(
      {
        error:
          integrationsTableMissingMessage(error.message) ??
          error.message ??
          "Could not load integration runs.",
      },
      { status: 400 },
    );
  }

  const runs = (data ?? [])
    .map((row) => mapIntegrationRun(row as Record<string, unknown>))
    .filter((row): row is NonNullable<typeof row> => Boolean(row));

  return NextResponse.json({ runs });
}
