import type { Lesson } from "@academy/lesson-schema/schema";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";

// A525-1 and ADR-0015 item 1: a lesson's steps follow from its content, never from its `type`,
// because the files split this way and `type` says nothing about which of them exist.

export const LESSON_STEPS = ["theory", "quiz", "practice"] as const;
export type LessonStep = (typeof LESSON_STEPS)[number];

/** The steps of one lesson in walk order; theory is always the first. */
export type StepSet = readonly LessonStep[];

/**
 * The quiz step needs a quiz check the check state counts (its kind shipped); the practice step
 * needs a workspace or a check of any other kind, counted or not.
 */
export function lessonSteps(
  lesson: Lesson,
  shippedKinds: ReadonlySet<CheckKind> = SHIPPED_CHECK_KINDS,
): StepSet {
  const hasQuiz = lesson.checks.some(
    (check) => check.kind === "quiz" && shippedKinds.has(check.kind),
  );
  const hasPractice =
    lesson.workspace !== undefined || lesson.checks.some((check) => check.kind !== "quiz");
  return LESSON_STEPS.filter(
    (step) => step === "theory" || (step === "quiz" ? hasQuiz : hasPractice),
  );
}

export function hasStep(steps: StepSet, step: LessonStep): boolean {
  return steps.includes(step);
}

/**
 * A step rule was asked about a lesson the learner cannot see, or a step that lesson does not have.
 */
export class StepOutsideCourseError extends Error {
  constructor(
    readonly courseId: string,
    readonly lessonId: string,
    readonly step: LessonStep,
  ) {
    super(`course ${courseId} has no visible lesson ${lessonId} with a ${step} step`);
    this.name = "StepOutsideCourseError";
  }
}
