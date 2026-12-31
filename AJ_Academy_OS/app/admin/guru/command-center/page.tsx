import { GuruCommandCentreWorkbench } from "@/components/guru/GuruCommandCentreWorkbench";
import { requireRole } from "@/lib/auth/requireRole";

export default async function AdminGuruCommandCentrePage() {
  await requireRole(["super_admin", "admin"]);
  return <GuruCommandCentreWorkbench />;
}
