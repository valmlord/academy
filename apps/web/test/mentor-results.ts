// The agent CLI's result JSON as a rubric check's stdout carries it, for the mapping's unit and
// integration tests. No test calls the real CLI or the API.

/**
 * Measured on academy-workspace:dev (CLI 2.1.311) with no key and no network: exit code 1, this one
 * line on stdout. Only the fields the measurement recorded are kept.
 */
export const MEASURED_API_ERROR_STDOUT =
  '{"type":"result","subtype":"success","is_error":true,"terminal_reason":"api_error","api_error_status":null,"result":"Not logged in · Please run /login","total_cost_usd":0,"num_turns":1,"permission_denials":[]}\n';

export interface VerdictFields {
  passed: boolean;
  score: number;
  feedback: string;
}

/** A successful run whose structured output is the given verdict. */
export function verdictStdout(verdict: VerdictFields, totalCostUsd = 0.0421): string {
  return JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    total_cost_usd: totalCostUsd,
    num_turns: 4,
    structured_output: verdict,
  });
}

/** A run stopped by --max-budget-usd; the cost may pass the cap. */
export function budgetStdout(totalCostUsd: number): string {
  return JSON.stringify({
    type: "result",
    subtype: "error_max_budget_usd",
    is_error: true,
    total_cost_usd: totalCostUsd,
  });
}
