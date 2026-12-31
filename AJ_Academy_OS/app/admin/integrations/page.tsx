import { IntegrationsWorkbench } from "@/components/integrations/IntegrationsWorkbench";
import { requireRole } from "@/lib/auth/requireRole";

export default async function AdminIntegrationsPage() {
  await requireRole(["super_admin", "admin"]);
  return <IntegrationsWorkbench />;
}
