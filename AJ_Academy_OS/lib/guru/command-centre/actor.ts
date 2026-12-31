export type GuruCrmActor = {
  id: string | null;
  role: string;
};

export function isAdminActor(actor?: GuruCrmActor | null): boolean {
  const role = (actor?.role || "").trim().toLowerCase();
  return role === "admin" || role === "super_admin";
}

export function employeeAssignedTo(actor?: GuruCrmActor | null): string | null {
  if (!actor || isAdminActor(actor)) return null;
  return actor.id;
}
