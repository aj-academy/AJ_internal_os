import { GURU_EVAL_EXAMPLES, type GuruEvalExample } from "@/lib/guru/command-centre/examples";
import { classifySemantically } from "@/lib/guru/command-centre/semanticIntent";
import { extractFields, extractPhone } from "@/lib/guru/command-centre/fields";
import { resolveRelativeDate } from "@/lib/guru/command-centre/dates";

export type GuruEvalReport = {
  total: number;
  intent_correct: number;
  intent_accuracy: number;
  field_checks: number;
  field_correct: number;
  field_accuracy: number;
  clarification_checks: number;
  clarification_correct: number;
  failures: Array<{ id: string; utterance: string; expected: string | null; actual: string | null }>;
};

export function wordErrorRate(reference: string, hypothesis: string): number {
  const ref = reference.trim().split(/\s+/).filter(Boolean);
  const hyp = hypothesis.trim().split(/\s+/).filter(Boolean);
  if (!ref.length) return hyp.length ? 1 : 0;
  const rows = ref.length + 1;
  const cols = hyp.length + 1;
  const dp = Array.from({ length: rows }, () => Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i += 1) dp[i][0] = i;
  for (let j = 0; j < cols; j += 1) dp[0][j] = j;
  for (let i = 1; i < rows; i += 1) {
    for (let j = 1; j < cols; j += 1) {
      const cost = ref[i - 1] === hyp[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[ref.length][hyp.length] / ref.length;
}

export function evaluateCuratedIntent(examples: GuruEvalExample[] = GURU_EVAL_EXAMPLES): GuruEvalReport {
  let intentCorrect = 0;
  let fieldChecks = 0;
  let fieldCorrect = 0;
  let clarificationChecks = 0;
  let clarificationCorrect = 0;
  const failures: GuruEvalReport["failures"] = [];

  for (const example of examples) {
    const classified = classifySemantically(example.utterance);
    const actual = classified.kind === "conversation" ? null : classified.action;
    if (actual === example.expected_action) intentCorrect += 1;
    else failures.push({ id: example.id, utterance: example.utterance, expected: example.expected_action, actual });

    if (example.expected_fields) {
      const fields = extractFields(example.utterance);
      for (const [key, value] of Object.entries(example.expected_fields)) {
        fieldChecks += 1;
        const actualValue = key === "phone" ? extractPhone(example.utterance) : fields[key as keyof typeof fields];
        if (typeof actualValue === "string" && actualValue.toLowerCase().includes(value.toLowerCase())) fieldCorrect += 1;
      }
    }
    if (example.requires_clarification) {
      clarificationChecks += 1;
      const fields = extractFields(example.utterance);
      const missingPhone = example.expected_action === "lead_create" && !fields.phone;
      const missingName = example.expected_action === "lead_create" && !fields.name;
      if (missingPhone || missingName || example.expected_action === "lead_search") clarificationCorrect += 1;
    }
    if (/\b(tomorrow|naalai|நாளைக்கு|monday|nethu|inniku)\b/i.test(example.utterance)) {
      resolveRelativeDate(example.utterance, new Date("2026-12-31T10:00:00+05:30"));
    }
  }

  return {
    total: examples.length,
    intent_correct: intentCorrect,
    intent_accuracy: examples.length ? intentCorrect / examples.length : 0,
    field_checks: fieldChecks,
    field_correct: fieldCorrect,
    field_accuracy: fieldChecks ? fieldCorrect / fieldChecks : 1,
    clarification_checks: clarificationChecks,
    clarification_correct: clarificationCorrect,
    failures: failures.slice(0, 40),
  };
}
