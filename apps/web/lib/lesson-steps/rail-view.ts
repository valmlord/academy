import type { CourseTree } from "../course/read";
import {
  findLesson,
  type ModuleView,
  NO_LESSON_STATUSES,
  toDashboardView,
  toModuleViews,
} from "../course/view";
import type { CheckMarksRead } from "../progress/check-marks";
import { storedOutcome } from "../progress/rules";
import type { ProgressRead } from "../progress/stored-progress";
import { type LessonStep, lessonSteps, StepOutsideCourseError } from "./steps";

/** What the rail of a lesson step shows of its module (reference-structure.md A764-2). */
export interface StepRailView {
  /** The module of the lesson, its dialog's arrow at this lesson also while progress cannot be read. */
  module: ModuleView;
  /** Null while progress cannot be read and for a module with no counted lesson. */
  progress: { passed: number; total: number } | null;
  isLessonPassed: boolean;
}

export interface StepRailInput {
  tree: CourseTree;
  lessonId: string;
  step: LessonStep;
  progress: ProgressRead;
  marks: CheckMarksRead;
  /** closedExams' answer for the course. */
  closedExamDirs: ReadonlySet<string>;
}

export function toStepRailView(input: StepRailInput): StepRailView {
  const { tree, lessonId, step, progress } = input;
  const found = findLesson(tree, lessonId);
  const moduleId = found?.module.module.id;
  const module = toModuleViews(tree, progress, input.marks, input.closedExamDirs).find(
    (candidate) => candidate.id === moduleId,
  );
  if (
    found === undefined ||
    module === undefined ||
    !lessonSteps(found.node.lesson).includes(step)
  ) {
    throw new StepOutsideCourseError(tree.id, lessonId, step);
  }
  const statuses =
    progress.kind === "read" ? (progress.progress.get(tree.id) ?? NO_LESSON_STATUSES) : null;
  // The dashboard's own counts, so the rail and the dashboard cannot disagree on a module.
  const counts =
    statuses === null
      ? undefined
      : toDashboardView(tree, statuses).modules.find((candidate) => candidate.id === moduleId);
  return {
    module: { ...module, marker: { kind: "current", lessonId } },
    progress:
      counts === undefined || counts.lessonCount === 0
        ? null
        : { passed: counts.passedCount, total: counts.lessonCount },
    isLessonPassed: storedOutcome(statuses?.get(lessonId) ?? null) === "passed",
  };
}
