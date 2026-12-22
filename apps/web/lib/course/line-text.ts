import { noPassedLessonsMessage, passedLessonsLine } from "../copy";
import type { CourseModuleView, LessonLineView } from "./view";

// The visible texts of the course, module and lesson lines. They live outside the components that render them
// because the e2e specs build their expected names from the same templates, and Playwright's loader cannot load a
// component module: it resolves `next/link` as a bare ESM path and fails, which stops the whole e2e collection.

/** Copy "course line" of the count form: the passed count once a counted lesson is completed, else first-run text. */
export function courseLineText(passed: number, total: number): string {
  return passed >= 1 ? passedLessonsLine(passed, total) : noPassedLessonsMessage;
}

export function moduleHeading(module: Pick<CourseModuleView, "number" | "title">): string {
  return `${module.number}. ${module.title}`;
}

export function lessonLineTitle(lesson: Pick<LessonLineView, "number" | "title">): string {
  return `${lesson.number}. ${lesson.title}`;
}
