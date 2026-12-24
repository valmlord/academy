// @vitest-environment node
import type { LessonProgressStatus } from "@academy/db";
import { describe, expect, it } from "vitest";
import { QUIZ_ID, STEPS_COURSE_ID, stepCourse, stepLesson } from "@/test/lesson-steps-fixtures";
import { toDashboardView, toModuleViews } from "../course/view";
import type { CheckMarksRead } from "../progress/check-marks";
import type { LessonStatuses, ProgressRead } from "../progress/stored-progress";
import { type StepRailInput, type StepRailView, toStepRailView } from "./rail-view";
import { StepOutsideCourseError } from "./steps";

const CURRENT = stepLesson("current", "TQP");
const COURSE = stepCourse([
  {
    id: "module",
    lessons: [
      stepLesson("done", "TP"),
      CURRENT,
      stepLesson("draft", "TP", "draft"),
      stepLesson("reading", "T"),
      stepLesson("failed", "TQ"),
    ],
  },
  { id: "other", lessons: [stepLesson("elsewhere", "TP")] },
  { id: "reading-only", lessons: [stepLesson("read-a", "T"), stepLesson("read-b", "T")] },
]);

const STATUSES: LessonStatuses = new Map<string, LessonProgressStatus>([
  ["done", "completed"],
  ["current", "in-progress"],
  ["failed", "not-passed"],
  ["elsewhere", "completed"],
]);
const PROGRESS: ProgressRead = { kind: "read", progress: new Map([[STEPS_COURSE_ID, STATUSES]]) };

const MARKS: CheckMarksRead = {
  kind: "read",
  marks: new Map([
    [
      STEPS_COURSE_ID,
      new Map([["current", [{ checkId: QUIZ_ID, checkKind: "quiz", mark: "passed" }]]]),
    ],
  ]),
};

function railOf(overrides: Partial<StepRailInput> = {}): StepRailView {
  return toStepRailView({
    tree: COURSE,
    lessonId: "current",
    step: "quiz",
    progress: PROGRESS,
    marks: MARKS,
    closedExamDirs: new Set(),
    ...overrides,
  });
}

describe("toStepRailView", () => {
  it("shows the lesson's module as the course page does, its marker on this lesson", () => {
    const [module] = toModuleViews(COURSE, PROGRESS, MARKS, new Set());

    expect(railOf().module).toEqual({
      ...module,
      marker: { kind: "current", lessonId: "current" },
    });
    expect(railOf().module.lessons.map(({ id, quiz }) => [id, quiz])).toEqual([
      ["done", null],
      ["current", "passed"],
      ["reading", null],
      ["failed", "open"],
    ]);
  });

  // The next lesson of the course is another one here.
  it("marks this lesson also when it is passed and while progress cannot be read", () => {
    const marker = { kind: "current", lessonId: "done" };

    expect(railOf({ lessonId: "done", step: "theory" }).module.marker).toEqual(marker);
    expect(
      railOf({ lessonId: "done", step: "theory", progress: { kind: "failed" } }).module.marker,
    ).toEqual(marker);
  });

  it("counts the module's progress as the dashboard counts the module", () => {
    const dashboard = toDashboardView(COURSE, STATUSES).modules[0];

    expect(railOf().progress).toEqual({
      passed: dashboard?.passedCount,
      total: dashboard?.lessonCount,
    });
    expect(railOf().progress).toEqual({ passed: 1, total: 3 });
  });

  it("has no progress for a module with no counted lesson and while progress cannot be read", () => {
    expect(railOf({ lessonId: "read-a", step: "theory" }).progress).toBeNull();
    expect(railOf({ progress: { kind: "failed" } }).progress).toBeNull();
  });

  it.each([
    ["a completed lesson", "done", PROGRESS, true],
    ["a lesson in progress", "current", PROGRESS, false],
    ["a lesson finished without a pass", "failed", PROGRESS, false],
    ["progress that cannot be read", "done", { kind: "failed" }, false],
  ] as const)("reads the lesson passed for %s: %s", (_case, lessonId, progress, isPassed) => {
    expect(railOf({ lessonId, step: "theory", progress }).isLessonPassed).toBe(isPassed);
  });

  it.each([
    ["draft", "theory"],
    ["no-such-lesson", "theory"],
    ["reading", "quiz"],
  ] as const)("refuses a rail for %s %s, which the learner cannot open", (lessonId, step) => {
    expect(() => railOf({ lessonId, step })).toThrow(StepOutsideCourseError);
  });
});
