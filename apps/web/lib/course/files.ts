import { QUIZ_FILE } from "@academy/lesson-schema/schema";
import type { CourseTree } from "./read";

// The only file names the web may open under the course root (ADR-0009 item 2, as amended by #36).
export const LEARNER_FILES: readonly string[] = [
  "course.yaml",
  "module.yaml",
  "lesson.yaml",
  "theory.md",
  "task.md",
  QUIZ_FILE,
];

/**
 * Every file the web may serve or read, derived from the parsed tree only: course.yaml, each listed
 * module.yaml, lesson.yaml, theory.md, task.md of each listed lesson, and quiz.yaml of each listed lesson
 * with a quiz check. quiz.yaml holds the answers and explanations, so it is for the server alone and never
 * reaches the browser as a file (ADR-0009 as amended by #36). The image export copies exactly this list and
 * the server opens nothing else (ADR-0009 item 2).
 */
export function learnerFiles(tree: CourseTree): string[] {
  const files = [`${tree.dir}/course.yaml`];
  for (const module of tree.modules) {
    files.push(`${module.dir}/module.yaml`);
    for (const { dir, lesson } of module.lessons) {
      files.push(`${dir}/lesson.yaml`, `${dir}/theory.md`, `${dir}/task.md`);
      if (lesson.checks.some((check) => check.kind === "quiz")) files.push(`${dir}/${QUIZ_FILE}`);
    }
  }
  return files;
}
