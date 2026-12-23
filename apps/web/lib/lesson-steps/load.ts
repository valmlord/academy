import { readFirstCheckState } from "@/components/check-bar/check-bar-slot";
import { type CheckStateResult, checkFailureFields } from "@/lib/check-run/reads";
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
import { getStoredProgress } from "@/lib/progress/server";
import type { ProgressRead } from "@/lib/progress/stored-progress";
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
  progress: ProgressRead;
  /** Null on a lesson with no counted check. */
  checkState: CheckStateResult | null;
}

export type StepPageLoad =
  | { kind: "course-error" }
  | { kind: "not-found" }
  | { kind: "ready"; page: StepPageData };

/** The same data with the check-state read still running, for a page that streams what depends on it (#471). */
export interface StepPageStartData extends Omit<StepPageData, "checkState"> {
  checkState: Promise<CheckStateResult | null>;
}

export type StepPageStart =
  | { kind: "course-error" }
  | { kind: "not-found" }
  | { kind: "ready"; page: StepPageStartData };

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

export async function startStepPage(
  courseId: string,
  lessonId: string,
  step: LessonStep,
  userId: string,
): Promise<StepPageStart> {
  const course = await getCourseById(courseId);
  if (course.kind === "not-found") return { kind: "not-found" };
  if (course.kind !== "course") return { kind: "course-error" };
  const { tree } = course;
  const found = findLesson(tree, lessonId);
  if (found === undefined) return { kind: "not-found" };
  const steps = lessonSteps(found.node.lesson);
  if (!steps.includes(step)) return { kind: "not-found" };
  // Started before the progress read is awaited, so the two still run side by side.
  const checkState = readFirstCheckState({
    lesson: found.node.lesson,
    courseId: tree.id,
    lessonId,
  });
  // The read answers its failures as results. Should it ever reject, this logs it and keeps it from being reported
  // as unhandled while the progress read below is awaited, before any page attaches; loadStepPage still rethrows it.
  // Both ids are safe to log: the course was found and findLesson matched, so they come from the course tree.
  checkState.catch((error: unknown) => {
    console.error(
      `web: check state read rejected courseId=${tree.id} lessonId=${lessonId} ${checkFailureFields(error)}`,
    );
  });
  const progress = await getStoredProgress(userId);
  const view = toLessonView(tree, found);
  const lesson = {
    ...view,
    prerequisites: unpassedPrerequisites(view.prerequisites, progress, tree.id),
  };
  return { kind: "ready", page: { tree, found, lesson, steps, progress, checkState } };
}

export async function loadStepPage(
  courseId: string,
  lessonId: string,
  step: LessonStep,
  userId: string,
): Promise<StepPageLoad> {
  const start = await startStepPage(courseId, lessonId, step, userId);
  if (start.kind !== "ready") return start;
  return { kind: "ready", page: { ...start.page, checkState: await start.page.checkState } };
}
