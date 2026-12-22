import { z } from "zod";
import { normaliseGraderMessage } from "./message";
import type { GradedEnd } from "./result";

// Maps the stdout of a rubric check, the agent CLI's one result JSON, to a stored result. The CLI's
// exit code is not read: an API error exits 1 with the whole result on stdout, so the JSON is the
// report. A result with no verdict (a budget stop, an API error, an unreadable or refused result)
// is an uncounted `error` labelled `mentor: <reason>` (ADR-0007 as amended by #37): the learner did
// not cause it, so it spends no attempt.

export type MentorFailureReason = "budget-exceeded" | "api-error" | "no-verdict";

export interface MentorFailure {
  readonly reason: MentorFailureReason;
  /** The CLI's total_cost_usd in millionths of a dollar; null when the result carried none. */
  readonly costMicroUsd: number | null;
}

export interface MentorEnd {
  readonly graded: GradedEnd;
  /** Null when the mentor gave a verdict (passed or failed). */
  readonly failure: MentorFailure | null;
}

// numeric(12,6) holds six digits before the point; a larger cost would fail the insert.
const COST_USD_MAX = 999_999;
const COST_SCALE_DIGITS = 6;
const MICRO_PER_USD = 1_000_000;
const FEEDBACK_MAX_CHARS = 2_000;

// Loose: the CLI prints many more fields, and only these decide the mapping.
const CliResultSchema = z.object({
  subtype: z.string(),
  is_error: z.boolean(),
  total_cost_usd: z.number().min(0).max(COST_USD_MAX).optional(),
  api_error_status: z.number().int().nullable().optional(),
  terminal_reason: z.string().optional(),
  stop_reason: z.string().nullable().optional(),
  structured_output: z.unknown().optional(),
});
type CliResult = z.infer<typeof CliResultSchema>;

/** The verdict contract the service's --json-schema asks for (ADR-0010 as amended by #37). */
const VerdictSchema = z.strictObject({
  passed: z.boolean(),
  score: z.number().min(0).max(1),
  feedback: z.string().min(1).max(FEEDBACK_MAX_CHARS),
});

function parsedResult(stdout: string): CliResult | null {
  let value: unknown;
  try {
    value = JSON.parse(stdout);
  } catch (error: unknown) {
    // JSON.parse of a string throws only SyntaxError; anything else is not this mapping's to hide.
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  const parsed = CliResultSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

function failed(reason: MentorFailureReason, costUsd: number | undefined): MentorEnd {
  return {
    graded: {
      end: "graded",
      status: "error",
      message: null,
      rawError: `mentor: ${reason}`,
      score: null,
      costUsd: costUsd === undefined ? null : costUsd.toFixed(COST_SCALE_DIGITS),
      isBudgetExhausted: false,
    },
    failure: {
      reason,
      costMicroUsd: costUsd === undefined ? null : Math.round(costUsd * MICRO_PER_USD),
    },
  };
}

/** The `mentor: no-verdict` end with no cost, for an exit end web has no mapping for. */
export const NO_VERDICT: MentorEnd = failed("no-verdict", undefined);

function isApiError(result: CliResult): boolean {
  // Measured with no key: terminal_reason "api_error" with api_error_status null, so the status
  // alone misses it.
  return (
    result.is_error &&
    (result.terminal_reason === "api_error" || typeof result.api_error_status === "number")
  );
}

/**
 * The cases are tested in a fixed order: a budget stop, then an API error, then a refusal, all
 * before any verdict is read, so a refusal never passes even when a structured output came with
 * it. A verdict passes only when the mentor passed it and its score reaches the lesson's passScore.
 */
export function mentorEnd(stdout: string, passScore: number): MentorEnd {
  const result = parsedResult(stdout);
  if (result === null) return NO_VERDICT;
  const cost = result.total_cost_usd;
  if (result.subtype === "error_max_budget_usd") return failed("budget-exceeded", cost);
  if (isApiError(result)) return failed("api-error", cost);
  if (result.stop_reason === "refusal") return failed("no-verdict", cost);
  if (result.is_error || result.subtype !== "success") return failed("no-verdict", cost);
  const verdict = VerdictSchema.safeParse(result.structured_output);
  if (!verdict.success) return failed("no-verdict", cost);

  const { passed, score, feedback } = verdict.data;
  return {
    graded: {
      end: "graded",
      status: passed && score >= passScore ? "passed" : "failed",
      message: normaliseGraderMessage(feedback),
      rawError: null,
      score,
      costUsd: cost === undefined ? null : cost.toFixed(COST_SCALE_DIGITS),
      isBudgetExhausted: false,
    },
    failure: null,
  };
}
