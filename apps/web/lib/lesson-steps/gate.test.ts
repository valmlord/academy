// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { CheckStateResult } from "@/lib/check-run/reads";
import {
  COMMAND_FAILED,
  COMMAND_ID,
  NO_CHECK_ATTEMPT,
  QUIZ_CLOSED,
  QUIZ_FAILED,
  QUIZ_PASSED,
  STEP_SHAPES,
  type StateSpec,
  stepCheckState,
  stepLesson,
} from "@/test/lesson-steps-fixtures";
import { isPracticeLocked, practiceAccessOf } from "./gate";
import { lessonSteps } from "./steps";

const QUIZ_AND_PRACTICE = stepLesson("lesson", "TQP");
const STEPS = lessonSteps(QUIZ_AND_PRACTICE);

function isLocked(spec: StateSpec): boolean {
  return isPracticeLocked(STEPS, stepCheckState(QUIZ_AND_PRACTICE, spec));
}

describe("isPracticeLocked", () => {
  it("locks practice on a started lesson whose quiz is open and which has no practice attempt", () => {
    expect(isLocked({})).toBe(true);
  });

  it("locks practice on a lesson that is not started", () => {
    expect(isLocked({ stored: null })).toBe(true);
  });

  it.each<[string, StateSpec]>([
    ["(a) the quiz is passed", { attempts: [QUIZ_PASSED] }],
    ["(b) the quiz is closed", { attempts: [QUIZ_FAILED], closures: [QUIZ_CLOSED] }],
    ["(c) the lesson is stored completed", { stored: "completed" }],
    ["(d) a finished attempt included a command check", { attempts: [COMMAND_FAILED] }],
    [
      "(d) a running attempt includes a command check",
      {
        attempts: [
          {
            status: "running",
            results: [],
            missing: [{ checkId: COMMAND_ID, checkKind: "command" }],
          },
        ],
      },
    ],
  ])("unlocks practice when %s alone holds", (_case, spec) => {
    expect(isLocked(spec)).toBe(false);
  });

  it("keeps practice locked after a quiz-only attempt", () => {
    expect(isLocked({ attempts: [QUIZ_FAILED, QUIZ_FAILED] })).toBe(true);
  });

  it("keeps practice locked after an attempt with no included check", () => {
    expect(isLocked({ attempts: [NO_CHECK_ATTEMPT] })).toBe(true);
  });

  it("never locks a not-passed lesson, whose quiz is closed", () => {
    expect(
      isLocked({ attempts: [QUIZ_FAILED], closures: [QUIZ_CLOSED], stored: "not-passed" }),
    ).toBe(false);
  });

  it("never locks a practice-only lesson with no progress row and no attempt", () => {
    const lesson = stepLesson("lesson", "TP");

    const isLockedPractice = isPracticeLocked(
      lessonSteps(lesson),
      stepCheckState(lesson, { stored: null }),
    );

    expect(isLockedPractice).toBe(false);
  });

  it.each(STEP_SHAPES.filter((shape) => shape !== "TQP"))(
    "never locks the %s lesson, which lacks a quiz or a practice step",
    (shape) => {
      const lesson = stepLesson("lesson", shape);

      expect(isPracticeLocked(lessonSteps(lesson), stepCheckState(lesson))).toBe(false);
    },
  );
});

describe("practiceAccessOf", () => {
  const stateOf = (spec: StateSpec): CheckStateResult => ({
    kind: "state",
    state: stepCheckState(QUIZ_AND_PRACTICE, spec),
  });

  it.each<[string, CheckStateResult | null]>([
    ["a failed read", { kind: "failed" }],
    ["an unauthenticated read", { kind: "unauthenticated" }],
    ["no read at all", null],
  ])("is unknown for a gated lesson after %s", (_case, checkState) => {
    expect(practiceAccessOf(STEPS, checkState)).toBe("unknown");
  });

  it("is open for a practice-only lesson whose read failed, which has no gate", () => {
    const steps = lessonSteps(stepLesson("lesson", "TP"));

    expect(practiceAccessOf(steps, { kind: "failed" })).toBe("open");
  });

  it("is locked for a gated lesson whose read shows an open quiz and no practice attempt", () => {
    expect(practiceAccessOf(STEPS, stateOf({}))).toBe("locked");
  });

  it("is open for a gated lesson whose read shows a passed quiz", () => {
    expect(practiceAccessOf(STEPS, stateOf({ attempts: [QUIZ_PASSED] }))).toBe("open");
  });
});
