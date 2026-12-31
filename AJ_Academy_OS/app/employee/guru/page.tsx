import { GuruCommandCentreWorkbench } from "@/components/guru/GuruCommandCentreWorkbench";
import { requireRole } from "@/lib/auth/requireRole";

export default async function EmployeeGuruPage() {
  await requireRole(["employee"]);
  return <GuruCommandCentreWorkbench apiBase="/api/guru/command-center" showGateway={false} />;
}
