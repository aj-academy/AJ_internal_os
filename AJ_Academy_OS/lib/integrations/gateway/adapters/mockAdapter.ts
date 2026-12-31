import { getMockPerson } from "../directory";
import {
  buildDailyReport,
  findDuplicateLead,
  getMockLead,
  getMockTask,
  insertMockActivity,
  insertMockFollowup,
  insertMockLead,
  insertMockTask,
  listMockActivities,
  listMockFollowups,
  listMockLeads,
  listMockTasks,
  updateMockLead,
  updateMockTask,
} from "../mockStore";
import { normalizeEmail, normalizePhone } from "../phone";
import type { CrmAdapter } from "./types";

export function createMockAdapter(): CrmAdapter {
  return {
    mocked: true,
    liveWrites: false,
    async listLeads(query) {
      return listMockLeads(query);
    },
    async getLead(id) {
      return getMockLead(id);
    },
    async findDuplicateLead(phone, email) {
      const lead = findDuplicateLead(phone, email);
      if (!lead) return null;
      const matchedOn =
        normalizePhone(phone) && normalizePhone(lead.phone) === normalizePhone(phone) ? "phone" : "email";
      if (!normalizePhone(phone) && normalizeEmail(email)) return { lead, matchedOn: "email" };
      return { lead, matchedOn };
    },
    async createLead(input) {
      return insertMockLead(input);
    },
    async updateLead(id, patch) {
      return updateMockLead(id, patch);
    },
    async createFollowup(input) {
      return insertMockFollowup(input);
    },
    async listFollowups(leadId) {
      return listMockFollowups(leadId);
    },
    async createTask(input) {
      return insertMockTask(input);
    },
    async getTask(id) {
      return getMockTask(id);
    },
    async listTasks() {
      return listMockTasks();
    },
    async updateTask(id, patch) {
      return updateMockTask(id, patch);
    },
    async createActivity(input) {
      return insertMockActivity(input);
    },
    async listActivities(leadId) {
      return listMockActivities(leadId);
    },
    async dailyReport(date) {
      return buildDailyReport(date);
    },
    async getPerson(id) {
      return getMockPerson(id);
    },
  };
}
