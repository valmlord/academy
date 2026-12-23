// @vitest-environment node
import type { LessonProgressStatus } from "@academy/db";
import { describe, expect, it } from "vitest";
import {
  COMMAND_FAILED,
  COMMAND_PASSED,
  QUIZ_CLOSED,
  QUIZ_FAILED,
  QUIZ_PASSED,
  STEPS_COURSE_ID,
  type StateSpec,
  stepCheckState,
  stepCourse,
  stepLesson,
} from "@/test/lesson-steps-fixtures";
import { toDashboardView } from "../course/view";
import type { LessonStatuses, ProgressRead } from "../progress/stored-progress";
import { lessonPath, lessonStepPath } from "../routes";
import {
  type RailStepView,
  type StepRailInput,
  type StepRailView,
  toStepRailView,
} from "./rail-view";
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

function railOf(overrides: Partial<StepRailInput> = {}): StepRailView {
  return toStepRailView({
    tree: COURSE,
    lessonId: "current",
    step: "quiz",
    progress: PROGRESS,
    checkState: stepCheckState(CURRENT),
    ...overrides,
  });
}

function marksOf(spec: StateSpec): Record<string, RailStepView["mark"]> {
  const current = railOf({ checkState: stepCheckState(CURRENT, spec) }).lessons.find(
    (lesson) => lesson.id === "current",
  );
  return Object.fromEntries((current?.steps ?? []).map((step) => [step.step, step.mark]));
}

describe("toStepRailView", () => {
  it("lists the module's visible lessons with their stored status and bare lesson links", () => {
    const view = railOf();

    expect(view.lessons.map(({ id, status, href }) => [id, status, href])).toEqual([
      ["done", "passed", lessonPath(STEPS_COURSE_ID, "done")],
      ["current", "in-progress", lessonPath(STEPS_COURSE_ID, "current")],
      ["reading", "not-started", lessonPath(STEPS_COURSE_ID, "reading")],
      ["failed", "not-passed", lessonPath(STEPS_COURSE_ID, "failed")],
    ]);
  });

  it("expands only the current lesson into its step links, the shown step current", () => {
    const view = railOf();

    expect(
      view.lessons.filter((lesson) => lesson.steps !== null).map((lesson) => lesson.id),
    ).toEqual(["current"]);
    expect(
      view.lessons[1]?.steps?.map(({ step, href, isCurrent }) => [step, href, isCurrent]),
    ).toEqual([
      ["theory", lessonStepPath(STEPS_COURSE_ID, "current", "theory"), false],
      ["quiz", lessonStepPath(STEPS_COURSE_ID, "current", "quiz"), true],
      ["practice", lessonStepPath(STEPS_COURSE_ID, "current", "practice"), false],
    ]);
  });

  it.each<[string, StateSpec, Record<string, string | null>]>([
    ["an open quiz and no run", {}, { theory: null, quiz: null, practice: null }],
    [
      "a failed quiz send",
      { attempts: [QUIZ_FAILED] },
      { theory: null, quiz: null, practice: null },
    ],
    [
      "a passed quiz",
      { attempts: [QUIZ_PASSED] },
      { theory: null, quiz: "passed", practice: null },
    ],
    [
      "a closed quiz",
      { attempts: [QUIZ_FAILED], closures: [QUIZ_CLOSED] },
      { theory: null, quiz: "not-passed", practice: null },
    ],
    [
      "a failed practice run",
      { attempts: [QUIZ_PASSED, COMMAND_FAILED] },
      { theory: null, quiz: "passed", practice: null },
    ],
    [
      "a passed practice run",
      { attempts: [QUIZ_PASSED, COMMAND_PASSED] },
      { theory: null, quiz: "passed", practice: "passed" },
    ],
    [
      "a passed practice run and an open quiz",
      { attempts: [COMMAND_PASSED] },
      { theory: null, quiz: null, practice: "passed" },
    ],
  ])("marks the current lesson's steps after %s", (_case, spec, marks) => {
    expect(marksOf(spec)).toEqual(marks);
  });

  it("marks nothing when the check state is missing or could not be read", () => {
    const current = railOf({ checkState: null }).lessons[1];

    expect(current?.steps?.map((step) => step.mark)).toEqual([null, null, null]);
  });

  it("leaves practice unmarked on a lesson whose only counted check is its passed quiz", () => {
    const lesson = { ...stepLesson("workspace-quiz", "TQ"), workspace: CURRENT.workspace };
    const course = stepCourse([{ id: "module", lessons: [lesson] }]);

    const view = toStepRailView({
      tree: course,
      lessonId: lesson.id,
      step: "practice",
      progress: PROGRESS,
      checkState: stepCheckState(lesson, { attempts: [QUIZ_PASSED] }),
    });

    expect(view.lessons[0]?.steps?.map(({ step, mark }) => [step, mark])).toEqual([
      ["theory", null],
      ["quiz", "passed"],
      ["practice", null],
    ]);
  });

  it("counts the module line as the dashboard counts the module, with its uncounted lessons", () => {
    const dashboard = toDashboardView(COURSE, STATUSES).modules[0];

    expect(railOf().line).toEqual({
      kind: "count",
      passed: dashboard?.passedCount,
      total: dashboard?.lessonCount,
      uncounted: 1,
    });
    expect(railOf().line).toEqual({ kind: "count", passed: 1, total: 3, uncounted: 1 });
  });

  it("gives a module with no counted lesson only its uncounted line", () => {
    const view = railOf({ lessonId: "read-a", step: "theory" });

    expect(view.line).toEqual({ kind: "uncounted", uncounted: 2 });
  });

  it("shows rows without status and no module line while progress cannot be read", () => {
    const view = railOf({ progress: { kind: "failed" } });

    expect(view.line).toBeNull();
    expect(view.lessons.map((lesson) => lesson.status)).toEqual([null, null, null, null]);
    expect(view.lessons[1]?.steps?.map((step) => step.step)).toEqual([
      "theory",
      "quiz",
      "practice",
    ]);
  });

  it.each([
    ["draft", "theory"],
    ["no-such-lesson", "theory"],
    ["reading", "quiz"],
  ] as const)("refuses a rail for %s %s, which the learner cannot open", (lessonId, step) => {
    expect(() => railOf({ lessonId, step })).toThrow(StepOutsideCourseError);
  });
});
