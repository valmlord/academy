import type { Check, Lesson } from "@academy/lesson-schema/schema";
import type { CheckMark } from "../progress/check-marks";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import { hasStep, lessonSteps } from "./steps";

/** The dot of a step the lesson has; open also when the marks were not read, because an empty dot claims nothing. */
export type StepDot = "open" | "passed" | "closed";

/** Null: the lesson has no such step. */
export interface StepDots {
  quiz: StepDot | null;
  practice: StepDot | null;
}

// A mark counts only for the check's current id and kind, and passed wins over closed, both as in evaluateLesson
// (lib/progress/rules.ts).
function dotOf(checks: readonly Check[], marks: readonly CheckMark[]): StepDot {
  const hasMark = (check: Check, mark: CheckMark["mark"]): boolean =>
    marks.some(
      (row) => row.checkId === check.id && row.checkKind === check.kind && row.mark === mark,
    );
  const unpassed = checks.filter((check) => !hasMark(check, "passed"));
  if (checks.length > 0 && unpassed.length === 0) return "passed";
  return unpassed.some((check) => hasMark(check, "closed")) ? "closed" : "open";
}

/**
 * The dots of a lesson's quiz and practice steps (reference-structure.md A764-4). An ordinary quiz is never closed
 * here, whatever closure is stored for it: only an exam's dot is crossed.
 */
export function stepDots(
  lesson: Lesson,
  marks: readonly CheckMark[],
  isExam: boolean,
  shippedKinds: ReadonlySet<CheckKind> = SHIPPED_CHECK_KINDS,
): StepDots {
  const steps = lessonSteps(lesson, shippedKinds);
  const shipped = lesson.checks.filter((check) => shippedKinds.has(check.kind));
  const quiz = dotOf(
    shipped.filter((check) => check.kind === "quiz"),
    marks,
  );
  const practice = dotOf(
    shipped.filter((check) => check.kind !== "quiz"),
    marks,
  );
  return {
    quiz: hasStep(steps, "quiz") ? (quiz === "closed" && !isExam ? "open" : quiz) : null,
    practice: hasStep(steps, "practice") ? practice : null,
  };
}
