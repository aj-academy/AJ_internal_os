import { evaluateCuratedIntent } from "./evaluation";
import { GURU_EVAL_EXAMPLES } from "./examples";

const report = evaluateCuratedIntent(GURU_EVAL_EXAMPLES);
console.log(
  JSON.stringify(
    {
      total: report.total,
      intent_accuracy: Number((report.intent_accuracy * 100).toFixed(2)),
      field_accuracy: Number((report.field_accuracy * 100).toFixed(2)),
      failures: report.failures,
    },
    null,
    2,
  ),
);
if (report.intent_accuracy < 0.95) process.exitCode = 1;
