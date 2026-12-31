import { GuruKnowledgeWorkbench } from "@/components/guru/GuruKnowledgeWorkbench";
import { requireRole } from "@/lib/auth/requireRole";

export default async function AdminGuruKnowledgePage() {
  await requireRole(["super_admin", "admin"]);
  return <GuruKnowledgeWorkbench />;
}
