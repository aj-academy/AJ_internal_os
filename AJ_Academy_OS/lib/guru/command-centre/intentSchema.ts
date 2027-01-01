import { z } from "zod";
import { GURU_COMMAND_CAPABILITIES } from "@/types/guru-command-centre";

export const GURU_INTENT_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "kind",
    "goal",
    "languages",
    "actions",
    "people",
    "organizations",
    "contacts",
    "course_or_service",
    "datetime_text",
    "amounts",
    "missing_fields",
    "crm_references",
    "proposed_workflow",
    "requires_approval",
    "execution_requested",
    "clarification",
  ],
  properties: {
    kind: { type: "string", enum: ["conversation", "action"] },
    goal: { type: "string" },
    languages: { type: "array", items: { type: "string" } },
    action: { type: ["string", "null"], enum: [...GURU_COMMAND_CAPABILITIES, null] },
    actions: { type: "array", items: { type: "string" } },
    people: { type: "array", items: { type: "string" } },
    organizations: { type: "array", items: { type: "string" } },
    contacts: {
      type: "object",
      additionalProperties: false,
      properties: {
        name: { type: ["string", "null"] },
        phone: { type: ["string", "null"] },
      },
    },
    course_or_service: { type: ["string", "null"] },
    datetime_text: { type: ["string", "null"] },
    amounts: { type: "array", items: { type: "string" } },
    missing_fields: { type: "array", items: { type: "string" } },
    crm_references: { type: "array", items: { type: "string" } },
    proposed_workflow: { type: ["string", "null"] },
    requires_approval: { type: "boolean" },
    execution_requested: { type: "boolean" },
    clarification: { type: ["string", "null"] },
    preferred_language: { type: ["string", "null"] },
    company: { type: "string", enum: ["aj", "bb"] },
  },
} as const;

export const guruIntentSchema = z.object({
  kind: z.enum(["conversation", "action"]),
  goal: z.string().max(500),
  languages: z.array(z.string()).max(8),
  action: z.enum(GURU_COMMAND_CAPABILITIES).nullable().optional(),
  actions: z.array(z.string()).max(8),
  people: z.array(z.string()).max(12),
  organizations: z.array(z.string()).max(12),
  contacts: z
    .object({
      name: z.string().nullable().optional(),
      phone: z.string().nullable().optional(),
    })
    .optional(),
  course_or_service: z.string().nullable().optional(),
  datetime_text: z.string().nullable().optional(),
  amounts: z.array(z.string()).max(8),
  missing_fields: z.array(z.string()).max(12),
  crm_references: z.array(z.string()).max(12),
  proposed_workflow: z.string().nullable().optional(),
  requires_approval: z.boolean(),
  execution_requested: z.boolean(),
  clarification: z.string().nullable().optional(),
  preferred_language: z.string().nullable().optional(),
  company: z.enum(["aj", "bb"]).optional(),
});

export type GuruStructuredIntent = z.infer<typeof guruIntentSchema>;

export function parseStructuredIntent(payload: unknown): GuruStructuredIntent | null {
  const parsed = guruIntentSchema.safeParse(payload);
  return parsed.success ? parsed.data : null;
}
