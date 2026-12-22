// @vitest-environment node
import type { Lesson } from "@academy/lesson-schema/schema";
import { describe, expect, it } from "vitest";
import { stepLesson } from "@/test/lesson-steps-fixtures";
import { bugHuntCheck, lessonWith, quizCheck, rubricCheck } from "@/test/progress-facts";
import type { CheckKind } from "../progress/shipped-kinds";
import { lessonSteps } from "./steps";

const LESSON_TYPES: readonly Lesson["type"][] = [
  "theory",
  "quiz",
  "artifact",
  "agent-eval",
  "bug-hunt",
  "project",
];

describe("lessonSteps", () => {
  it.each([
    ["T", ["theory"]],
    ["TQ", ["theory", "quiz"]],
    ["TP", ["theory", "practice"]],
    ["TQP", ["theory", "quiz", "practice"]],
  ] as const)("gives the %s lesson the steps %o, in walk order", (shape, steps) => {
    expect(lessonSteps(stepLesson("lesson", shape))).toEqual(steps);
  });

  it.each(LESSON_TYPES)("ignores the lesson type %s", (type) => {
    for (const shape of ["T", "TQ", "TP", "TQP"] as const) {
      const lesson = stepLesson("lesson", shape);

      expect(lessonSteps({ ...lesson, type })).toEqual(lessonSteps(lesson));
    }
  });

  it("gives a workspace with no check a practice step", () => {
    const lesson: Lesson = {
      ...lessonWith([]),
      workspace: { image: "academy-workspace:dev", starter: "starter" },
    };

    expect(lessonSteps(lesson)).toEqual(["theory", "practice"]);
  });

  it.each([
    ["a rubric", rubricCheck("rubric")],
    ["a bug-hunt", bugHuntCheck("hunt")],
  ])("gives %s check without a workspace a practice step", (_name, check) => {
    expect(lessonSteps(lessonWith([check]))).toEqual(["theory", "practice"]);
  });

  it("opens no quiz step for a quiz whose kind is not counted", () => {
    const shipped: ReadonlySet<CheckKind> = new Set<CheckKind>(["command"]);

    expect(lessonSteps(lessonWith([quizCheck("quiz")]), shipped)).toEqual(["theory"]);
  });
});
