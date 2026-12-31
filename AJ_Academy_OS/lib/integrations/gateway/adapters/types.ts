import type { DirectoryPerson } from "../rules";
import type { MockActivity, MockFollowup, MockLead, MockTask } from "../types";

export type LeadQuery = { phone?: string; email?: string; status?: string };

export type CrmAdapter = {
  mocked: boolean;
  liveWrites: boolean;
  listLeads(query?: LeadQuery): Promise<MockLead[]>;
  getLead(id: string): Promise<MockLead | null>;
  findDuplicateLead(phone: string, email: string): Promise<{ lead: MockLead; matchedOn: "phone" | "email" } | null>;
  createLead(input: Omit<MockLead, "id" | "brand" | "created_at" | "updated_at">): Promise<MockLead>;
  updateLead(id: string, patch: Partial<Pick<MockLead, "status" | "assigned_to" | "notes" | "lead_name">>): Promise<MockLead | null>;
  createFollowup(input: Omit<MockFollowup, "id" | "created_at">): Promise<MockFollowup>;
  listFollowups(leadId: string): Promise<MockFollowup[]>;
  createTask(input: Omit<MockTask, "id" | "created_at" | "updated_at">): Promise<MockTask>;
  getTask(id: string): Promise<MockTask | null>;
  listTasks(): Promise<MockTask[]>;
  updateTask(id: string, patch: Partial<Pick<MockTask, "status" | "assigned_to" | "priority" | "due_date">>): Promise<MockTask | null>;
  createActivity(input: Omit<MockActivity, "id" | "created_at">): Promise<MockActivity>;
  listActivities(leadId?: string): Promise<MockActivity[]>;
  dailyReport(date: string): Promise<Record<string, unknown>>;
  getPerson(id: string): Promise<DirectoryPerson | null>;
};
