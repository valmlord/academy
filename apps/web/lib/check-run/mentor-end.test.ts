// @vitest-environment node
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  budgetStdout,
  MEASURED_API_ERROR_STDOUT,
  type VerdictFields,
  verdictStdout,
} from "@/test/mentor-results";
import { mentorEnd } from "./mentor-end";
import type { GradedEnd } from "./result";

// U-me: the mapping table of a rubric check's stdout, one case per row, in the table's order.

const PASS_SCORE = 0.7;
const FEEDBACK = "Which criterion of the plan does the file not cover yet?";
const PASSING: VerdictFields = { passed: true, score: 0.9, feedback: FEEDBACK };

function errorEnd(reason: string, costUsd: string | null): GradedEnd {
  return {
    end: "graded",
    status: "error",
    message: null,
    rawError: `mentor: ${reason}`,
    score: null,
    costUsd,
    isBudgetExhausted: false,
  };
}

function verdictEnd(status: "passed" | "failed", score: number): GradedEnd {
  return {
    end: "graded",
    status,
    message: FEEDBACK,
    rawError: null,
    score,
    costUsd: "0.042100",
    isBudgetExhausted: false,
  };
}

const result = (fields: object): string => JSON.stringify({ type: "result", ...fields });

describe("mentorEnd maps the CLI result by the table's rows, in order", () => {
  it.each([
    { case: "empty stdout", stdout: "" },
    { case: "text that is not JSON", stdout: "error: unknown option '--bare'" },
    { case: "JSON truncated at the service's cap", stdout: verdictStdout(PASSING).slice(0, 40) },
    { case: "a JSON array", stdout: "[]" },
    { case: "no is_error", stdout: result({ subtype: "success", total_cost_usd: 0.1 }) },
    {
      case: "a negative cost",
      stdout: result({ subtype: "success", is_error: false, total_cost_usd: -1 }),
    },
  ])("is error mentor: no-verdict with no cost for $case", ({ stdout }) => {
    expect(mentorEnd(stdout, PASS_SCORE).graded).toEqual(errorEnd("no-verdict", null));
  });

  it("is error mentor: budget-exceeded with the cost for a run stopped by the cap", () => {
    const mapped = mentorEnd(budgetStdout(1.0213), PASS_SCORE);

    expect(mapped.graded).toEqual(errorEnd("budget-exceeded", "1.021300"));
    expect(mapped.failure).toEqual({ reason: "budget-exceeded", costMicroUsd: 1_021_300 });
  });

  it("is error mentor: api-error for the measured no-key result, whose api_error_status is null", () => {
    const mapped = mentorEnd(MEASURED_API_ERROR_STDOUT, PASS_SCORE);

    expect(mapped.graded).toEqual(errorEnd("api-error", "0.000000"));
    expect(mapped.failure).toEqual({ reason: "api-error", costMicroUsd: 0 });
  });

  it("is error mentor: api-error for an error result that carries only an integer api_error_status", () => {
    const stdout = result({
      subtype: "success",
      is_error: true,
      api_error_status: 529,
      total_cost_usd: 0.01,
    });

    expect(mentorEnd(stdout, PASS_SCORE).graded).toEqual(errorEnd("api-error", "0.010000"));
  });

  it("is error mentor: no-verdict for a refusal even when a passing verdict came with it", () => {
    const stdout = result({
      subtype: "success",
      is_error: false,
      stop_reason: "refusal",
      total_cost_usd: 0.0421,
      structured_output: PASSING,
    });

    expect(mentorEnd(stdout, PASS_SCORE).graded).toEqual(errorEnd("no-verdict", "0.042100"));
  });

  it.each([
    {
      case: "an error result with no API error",
      fields: { subtype: "success", is_error: true, structured_output: PASSING },
    },
    {
      case: "subtype error_max_turns",
      fields: { subtype: "error_max_turns", is_error: false, structured_output: PASSING },
    },
    {
      case: "a success with no structured_output",
      fields: { subtype: "success", is_error: false },
    },
    {
      case: "a verdict with an extra property",
      fields: { subtype: "success", is_error: false, structured_output: { ...PASSING, extra: 1 } },
    },
    {
      case: "a verdict score above 1",
      fields: {
        subtype: "success",
        is_error: false,
        structured_output: { ...PASSING, score: 1.5 },
      },
    },
    {
      case: "an empty feedback",
      fields: {
        subtype: "success",
        is_error: false,
        structured_output: { ...PASSING, feedback: "" },
      },
    },
    {
      case: "a feedback over 2000 characters",
      fields: {
        subtype: "success",
        is_error: false,
        structured_output: { ...PASSING, feedback: "x".repeat(2_001) },
      },
    },
  ])("is error mentor: no-verdict with the cost for $case", ({ fields }) => {
    const stdout = result({ ...fields, total_cost_usd: 0.0421 });

    expect(mentorEnd(stdout, PASS_SCORE).graded).toEqual(errorEnd("no-verdict", "0.042100"));
  });

  it("is passed with the feedback, score and cost for a passed verdict at or above passScore", () => {
    const mapped = mentorEnd(verdictStdout(PASSING), PASS_SCORE);

    expect(mapped.graded).toEqual(verdictEnd("passed", 0.9));
    expect(mapped.failure).toBeNull();
  });

  it("is passed for a passed verdict whose score equals passScore", () => {
    const stdout = verdictStdout({ ...PASSING, score: PASS_SCORE });

    expect(mentorEnd(stdout, PASS_SCORE).graded).toEqual(verdictEnd("passed", PASS_SCORE));
  });

  it("is failed for a passed verdict whose score is below passScore", () => {
    const stdout = verdictStdout({ ...PASSING, score: 0.69 });

    expect(mentorEnd(stdout, PASS_SCORE).graded).toEqual(verdictEnd("failed", 0.69));
  });

  it("is failed for a failed verdict with score 1", () => {
    const stdout = verdictStdout({ passed: false, score: 1, feedback: FEEDBACK });

    expect(mentorEnd(stdout, PASS_SCORE).graded).toEqual(verdictEnd("failed", 1));
  });

  it("rounds the cost to the column's six decimals", () => {
    const stdout = verdictStdout(PASSING, 0.1234567);

    expect(mentorEnd(stdout, PASS_SCORE).graded.costUsd).toBe("0.123457");
  });

  it("stores no cost when the result carries none", () => {
    const stdout = result({ subtype: "success", is_error: false, structured_output: PASSING });

    expect(mentorEnd(stdout, PASS_SCORE).graded.costUsd).toBeNull();
  });

  it("normalises the feedback as a command check's stdout, dropping U+0000", () => {
    const stdout = verdictStdout({ ...PASSING, feedback: `a\u0000b` });

    expect(mentorEnd(stdout, PASS_SCORE).graded.message).toBe("ab");
  });
});

const verdictArbitrary = fc.record({
  passed: fc.boolean(),
  score: fc.double({ min: 0, max: 1, noNaN: true }),
  feedback: fc.string({ minLength: 1, maxLength: 2_000 }),
});
const passScoreArbitrary = fc.double({ min: 0, max: 1, noNaN: true });

// Results that reach every row: any subtype the CLI documents, either is_error, any reason, and a
// structured output that is a valid verdict, an invalid one or absent.
const resultArbitrary = fc.record(
  {
    subtype: fc.constantFrom(
      "success",
      "error_during_execution",
      "error_max_turns",
      "error_max_budget_usd",
      "error_max_structured_output_retries",
    ),
    is_error: fc.boolean(),
    total_cost_usd: fc.double({ min: 0, max: 20, noNaN: true }),
    api_error_status: fc.option(fc.constantFrom(401, 429, 529), { nil: null }),
    terminal_reason: fc.constantFrom("api_error", "completed", "max_turns"),
    stop_reason: fc.option(fc.constantFrom("refusal", "end_turn"), { nil: null }),
    structured_output: fc.oneof(verdictArbitrary, fc.anything()),
  },
  { requiredKeys: ["subtype", "is_error"] },
);

describe("mentorEnd properties", () => {
  it("passes a valid verdict only when the mentor passed it and its score reaches passScore", () => {
    fc.assert(
      fc.property(verdictArbitrary, passScoreArbitrary, (verdict, passScore) => {
        const { status } = mentorEnd(verdictStdout(verdict), passScore).graded;

        expect(status).toBe(verdict.passed && verdict.score >= passScore ? "passed" : "failed");
      }),
    );
  });

  it("gives every error a mentor label and no message or score, and every verdict no label", () => {
    fc.assert(
      fc.property(resultArbitrary, passScoreArbitrary, (fields, passScore) => {
        const { graded, failure } = mentorEnd(JSON.stringify(fields), passScore);

        if (graded.status === "error") {
          expect(graded).toMatchObject({ message: null, score: null });
          expect(graded.rawError).toBe(`mentor: ${failure?.reason}`);
        } else {
          expect(graded.rawError).toBeNull();
          expect(failure).toBeNull();
        }
      }),
    );
  });
});
