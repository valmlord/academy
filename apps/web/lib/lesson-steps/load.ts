import { readFirstCheckState } from "@/components/check-bar/check-bar-slot";
import type { CheckStateResult } from "@/lib/check-run/reads";
import type { CourseTree } from "@/lib/course/read";
import { getCourseById } from "@/lib/course/server";
import {
  type FoundLesson,
  findLesson,
  type LessonLink,
  type LessonView,
  toLessonView,
} from "@/lib/course/view";
import { storedOutcome } from "@/lib/progress/rules";
import { getCheckMarks, getStoredProgress } from "@/lib/progress/server";
import type { ProgressRead } from "@/lib/progress/stored-progress";
import { closedExams } from "./closed-exams";
import { type StepRailView, toStepRailView } from "./rail-view";
import { type LessonStep, lessonSteps, type StepSet } from "./steps";

// The reads every step page makes after its session check, in one place so the step pages agree on what is not
// found: a course id that names no course of the root, a lesson that is unknown or not visible, and a step the
// lesson does not have (A525-2). A course that cannot be read is the course error, shown in place.

export interface StepPageData {
  tree: CourseTree;
  found: FoundLesson;
  /** Its prerequisites are only the ones not passed, all of them while progress cannot be read (F6.2). */
  lesson: LessonView;
  steps: StepSet;
  rail: StepRailView;
  /** Null on the theory step, which does not read it, and on a lesson with no counted check. */
  checkState: CheckStateResult | null;
}

export type StepPageLoad =
  | { kind: "course-error" }
  | { kind: "not-found" }
  | { kind: "ready"; page: StepPageData };

function unpassedPrerequisites(
  prerequisites: LessonLink[],
  progress: ProgressRead,
  courseId: string,
): LessonLink[] {
  if (progress.kind !== "read") return prerequisites;
  const statuses = progress.progress.get(courseId);
  return prerequisites.filter(
    (prerequisite) => storedOutcome(statuses?.get(prerequisite.id) ?? null) !== "passed",
  );
}

export async function loadStepPage(
  courseId: string,
  lessonId: string,
  step: LessonStep,
  userId: string,
): Promise<StepPageLoad> {
  const course = await getCourseById(courseId);
  if (course.kind === "not-found") return { kind: "not-found" };
  if (course.kind !== "course") return { kind: "course-error" };
  const { tree } = course;
  const found = findLesson(tree, lessonId);
  if (found === undefined) return { kind: "not-found" };
  const steps = lessonSteps(found.node.lesson);
  if (!steps.includes(step)) return { kind: "not-found" };
  const [progress, marks, checkState] = await Promise.all([
    getStoredProgress(userId),
    getCheckMarks(userId),
    step === "theory"
      ? null
      : readFirstCheckState({ lesson: found.node.lesson, courseId: tree.id, lessonId }),
  ]);
  const closedExamDirs = await closedExams([tree], marks);
  const rail = toStepRailView({ tree, lessonId, step, progress, marks, closedExamDirs });
  const view = toLessonView(tree, found);
  const lesson = {
    ...view,
    prerequisites: unpassedPrerequisites(view.prerequisites, progress, tree.id),
  };
  return { kind: "ready", page: { tree, found, lesson, steps, rail, checkState } };
}
