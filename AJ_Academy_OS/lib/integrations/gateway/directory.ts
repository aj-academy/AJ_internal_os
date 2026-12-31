import type { DirectoryPerson } from "./rules";

const MOCK_STAFF: DirectoryPerson[] = [
  { id: "11111111-1111-4111-8111-111111111111", role: "employee", status: "active" },
  { id: "22222222-2222-4222-8222-222222222222", role: "admin", status: "active" },
  { id: "33333333-3333-4333-8333-333333333333", role: "student", status: "active" },
  { id: "44444444-4444-4444-8444-444444444444", role: "employee", status: "inactive" },
];

export function listMockDirectory(): DirectoryPerson[] {
  return [...MOCK_STAFF];
}

export function getMockPerson(id: string): DirectoryPerson | null {
  return MOCK_STAFF.find((row) => row.id === id) ?? null;
}
