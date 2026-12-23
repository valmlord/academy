import type { CourseTree } from "../course/read";
import {
  findLesson,
  isLessonVisible,
  type ModuleLineView,
  NO_LESSON_STATUSES,
  toDashboardView,
} from "../course/view";
import type { CheckStateView } from "../progress/check-state";
import { type LessonOutcome, storedOutcome } from "../progress/rules";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import type { LessonStatuses, ProgressRead } from "../progress/stored-progress";
import { lessonPath, lessonStepPath } from "../routes";
import { type LessonStep, lessonSteps, StepOutsideCourseError } from "./steps";

// A525-10 and A525-12: the rail's lesson list shows the module's visible lessons with their stored
// status, and only the current lesson opens into its step links with marks from its own check
// state, because no bulk read of other lessons' check states exists. A failed progress read shows
// the rows without status and no module line.

/** Quiz: passed, or closed without a pass. Practice: passed only. */
export type StepMark = "passed" | "not-passed";

export interface RailStepView {
  step: LessonStep;
  href: string;
  isCurrent: boolean;
  /** A promise while the check state is still being read (the theory step, #471). */
  mark: StepMark | null | Promise<StepMark | null>;
}

export interface RailLessonView {
  id: string;
  /** The two-digit number of the lesson directory, as the course page shows it. */
  number: string;
  title: string;
  /** The bare lesson URL, which opens the derived step (A525-3). */
  href: string;
  /** Null while progress cannot be read. */
  status: LessonOutcome | null;
  /** The current lesson's steps; null for every other lesson. */
  steps: RailStepView[] | null;
}

export interface StepRailView {
  /** Null while progress cannot be read. */
  line: ModuleLineView | null;
  lessons: RailLessonView[];
}

export interface StepRailInput {
  tree: CourseTree;
  lessonId: string;
  step: LessonStep;
  progress: ProgressRead;
  /**
   * Null for a lesson with no counted check and for a check-state read that failed: no marks then.
   */
  checkState: CheckStateView | null | Promise<CheckStateView | null>;
  shippedKinds?: ReadonlySet<CheckKind>;
}

function stepMark(step: LessonStep, state: CheckStateView | null): StepMark | null {
  if (state === null || step === "theory") return null;
  if (step === "quiz") {
    const quiz = state.checks.find((check) => check.kind === "quiz" && check.isCounted);
    if (quiz === undefined) return null;
    if (quiz.hasPassed) return "passed";
    return quiz.isClosed ? "not-passed" : null;
  }
  const practiceChecks = state.checks.filter((check) => check.kind !== "quiz" && check.isCounted);
  return practiceChecks.length > 0 && practiceChecks.every((check) => check.hasPassed)
    ? "passed"
    : null;
}

function markOf(
  step: LessonStep,
  checkState: StepRailInput["checkState"],
): StepMark | null | Promise<StepMark | null> {
  if (step === "theory") return null;
  if (!(checkState instanceof Promise)) return stepMark(step, checkState);
  return checkState.then((state) => stepMark(step, state));
}

// The counts come from toDashboardView itself, so the rail and the dashboard cannot disagree on a
// module.
function moduleLine(
  tree: CourseTree,
  statuses: LessonStatuses | null,
  moduleId: string,
  visibleCount: number,
  shippedKinds: ReadonlySet<CheckKind>,
): ModuleLineView | null {
  if (statuses === null) return null;
  const module = toDashboardView(tree, statuses, shippedKinds).modules.find(
    (candidate) => candidate.id === moduleId,
  );
  if (module === undefined) return null;
  const uncounted = visibleCount - module.lessonCount;
  if (module.lessonCount === 0) return { kind: "uncounted", uncounted };
  return { kind: "count", passed: module.passedCount, total: module.lessonCount, uncounted };
}

export function toStepRailView(input: StepRailInput): StepRailView {
  const { tree, lessonId, step } = input;
  const shippedKinds = input.shippedKinds ?? SHIPPED_CHECK_KINDS;
  const found = findLesson(tree, lessonId);
  const steps = found === undefined ? [] : lessonSteps(found.node.lesson, shippedKinds);
  if (found === undefined || !steps.includes(step)) {
    throw new StepOutsideCourseError(tree.id, lessonId, step);
  }
  const statuses =
    input.progress.kind === "read"
      ? (input.progress.progress.get(tree.id) ?? NO_LESSON_STATUSES)
      : null;
  const visible = found.module.lessons.filter((node) => isLessonVisible(found.module, node));
  const lessons = visible.map(
    ({ lesson, number }): RailLessonView => ({
      id: lesson.id,
      number,
      title: lesson.title,
      href: lessonPath(tree.id, lesson.id),
      status: statuses === null ? null : storedOutcome(statuses.get(lesson.id) ?? null),
      steps:
        lesson.id !== lessonId
          ? null
          : steps.map(
              (candidate): RailStepView => ({
                step: candidate,
                href: lessonStepPath(tree.id, lesson.id, candidate),
                isCurrent: candidate === step,
                mark: markOf(candidate, input.checkState),
              }),
            ),
    }),
  );
  return {
    line: moduleLine(tree, statuses, found.module.module.id, visible.length, shippedKinds),
    lessons,
  };
}
