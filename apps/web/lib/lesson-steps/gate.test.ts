// @vitest-environment node
import { describe, expect, it } from "vitest";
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
import { isPracticeLocked } from "./gate";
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

  it.each(STEP_SHAPES.filter((shape) => shape !== "TQP"))(
    "never locks the %s lesson, which lacks a quiz or a practice step",
    (shape) => {
      const lesson = stepLesson("lesson", shape);

      expect(isPracticeLocked(lessonSteps(lesson), stepCheckState(lesson))).toBe(false);
    },
  );
});
