// @vitest-environment node
import type { Check } from "@academy/lesson-schema/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  checkOfKind,
  commandCheck,
  lessonFacts,
  lessonWith,
  quizCheck,
} from "@/test/progress-facts";
import type { CheckMark } from "../progress/check-marks";
import { type CheckEvaluation, evaluateLesson } from "../progress/rules";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import { QUIZ_EXAM_SCREEN_ABOVE } from "../quiz/mode";
import { type StepDot, stepDots } from "./step-dots";

const KINDS: readonly CheckKind[] = ["quiz", "command", "rubric", "hidden-task", "bug-hunt"];
const CHECK_COUNT = 3;

const resultArb = fc.record({
  slot: fc.nat({ max: CHECK_COUNT - 1 }),
  /** Null: the check's current kind; another kind is a row stored before the check changed. */
  staleKind: fc.option(fc.constantFrom(...KINDS), { nil: null }),
  status: fc.constantFrom("passed" as const, "failed" as const, "error" as const),
});

const lessonArb = fc.record({
  kinds: fc.array(fc.constantFrom(...KINDS), { minLength: CHECK_COUNT, maxLength: CHECK_COUNT }),
  limit: fc.option(fc.integer({ min: 1, max: 2 }), { nil: undefined }),
  results: fc.array(resultArb, { maxLength: 8 }),
  /** Checks closed earlier, under a lower limit: a pass may have come since. */
  closedSlots: fc.uniqueArray(fc.nat({ max: CHECK_COUNT - 1 })),
});

/** The dot evaluateLesson's answers call for, over the counted checks of one step. */
function expectedDot(checks: readonly CheckEvaluation[]): StepDot {
  if (checks.length > 0 && checks.every((check) => check.hasPassed)) return "passed";
  return checks.some((check) => check.isClosed) ? "closed" : "open";
}

describe("stepDots", () => {
  it("agrees with evaluateLesson over the rows its writer stores, rows of a stale kind included", () => {
    fc.assert(
      fc.property(lessonArb, ({ kinds, limit, results, closedSlots }) => {
        const checks: Check[] = kinds.map((kind, slot) =>
          checkOfKind(kind, `c${slot}`, limit === undefined ? undefined : { limit }),
        );
        // The writer closes a check only on a counted failure, and a quiz only on one of an exam (#782).
        const closing = closedSlots.map((slot) => ({
          slot,
          staleKind: null,
          status: "failed" as const,
        }));
        const rows = [...closing, ...results].map(({ slot, staleKind, status }) => ({
          checkId: `c${slot}`,
          kind: staleKind ?? kinds[slot] ?? "command",
          status,
          quizQuestionCount: QUIZ_EXAM_SCREEN_ABOVE + 1,
        }));
        const stored = closedSlots.map((slot) => ({
          checkId: `c${slot}`,
          checkKind: kinds[slot] ?? "command",
        }));
        const attempts = rows.map((row) => ({ results: [row] }));
        const evaluation = evaluateLesson(lessonFacts(checks, attempts, { closures: stored }));
        const marks: CheckMark[] = [
          ...rows
            .filter((row) => row.status === "passed")
            .map((row) => ({ checkId: row.checkId, checkKind: row.kind, mark: "passed" as const })),
          ...stored.map((closure) => ({ ...closure, mark: "closed" as const })),
          ...evaluation.checks
            .filter((check) => check.needsClosure)
            .map((check) => ({
              checkId: check.checkId,
              checkKind: check.kind,
              mark: "closed" as const,
            })),
        ];

        const dots = stepDots(lessonWith(checks), marks, true);

        const counted = evaluation.checks.filter((check) => check.isCounted);
        const quiz = counted.filter((check) => check.kind === "quiz");
        expect(dots.quiz).toBe(quiz.length === 0 ? null : expectedDot(quiz));
        expect(dots.practice).toBe(
          kinds.every((kind) => kind === "quiz")
            ? null
            : expectedDot(counted.filter((check) => check.kind !== "quiz")),
        );
      }),
    );
  });

  it("shows a check with both a closure and a passed result as passed", () => {
    const marks: CheckMark[] = (["closed", "passed"] as const).map((mark) => ({
      checkId: "tests",
      checkKind: "command",
      mark,
    }));

    expect(stepDots(lessonWith([commandCheck("tests")]), marks, false).practice).toBe("passed");
  });

  it("ignores a mark stored for the same check id under another kind", () => {
    const marks: CheckMark[] = [{ checkId: "tests", checkKind: "rubric", mark: "passed" }];

    expect(stepDots(lessonWith([commandCheck("tests")]), marks, false).practice).toBe("open");
  });

  it.each([
    ["an ordinary quiz", false, "open"],
    ["an exam", true, "closed"],
  ] as const)("shows %s with a stored closure as its mode has it", (_label, isExam, dot) => {
    const marks: CheckMark[] = [{ checkId: "quiz", checkKind: "quiz", mark: "closed" }];

    expect(stepDots(lessonWith([quizCheck("quiz")]), marks, isExam)).toEqual({
      quiz: dot,
      practice: null,
    });
  });

  it("leaves the practice dot of a lesson with only an unshipped check open", () => {
    const hidden = checkOfKind("hidden-task", "task");
    const marks: CheckMark[] = [{ checkId: "task", checkKind: "hidden-task", mark: "passed" }];
    const shipped = new Set([...SHIPPED_CHECK_KINDS].filter((kind) => kind !== "hidden-task"));

    expect(stepDots(lessonWith([hidden]), marks, false, shipped).practice).toBe("open");
  });
});
