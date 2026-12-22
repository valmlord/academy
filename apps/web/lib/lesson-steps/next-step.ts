import type { CourseTree } from "../course/read";
import { isLessonVisible } from "../course/view";
import { type CheckKind, SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import { catalogPath, lessonStepPath } from "../routes";
import { type LessonStep, lessonSteps, StepOutsideCourseError } from "./steps";

// A525-11 and the step walk table of design/flows/frame-and-steps.md: the next step of the lesson,
// then the theory of the next visible lesson in catalog order across modules, whatever this
// lesson's status, because prerequisites do not block. After the course's last step the link opens
// the course page.

export type NextStepTarget =
  | { kind: "step"; lessonId: string; step: LessonStep; href: string }
  | { kind: "course"; href: string };

export function nextStepTarget(
  tree: CourseTree,
  lessonId: string,
  step: LessonStep,
  shippedKinds: ReadonlySet<CheckKind> = SHIPPED_CHECK_KINDS,
): NextStepTarget {
  const visible = tree.modules.flatMap((module) =>
    module.lessons.filter((node) => isLessonVisible(module, node)).map((node) => node.lesson),
  );
  const position = visible.findIndex((lesson) => lesson.id === lessonId);
  const lesson = visible[position];
  const steps = lesson === undefined ? [] : lessonSteps(lesson, shippedKinds);
  const stepPosition = steps.indexOf(step);
  if (lesson === undefined || stepPosition === -1) {
    throw new StepOutsideCourseError(tree.id, lessonId, step);
  }
  const nextStep = steps[stepPosition + 1];
  if (nextStep !== undefined) {
    return {
      kind: "step",
      lessonId,
      step: nextStep,
      href: lessonStepPath(tree.id, lessonId, nextStep),
    };
  }
  const nextLesson = visible[position + 1];
  if (nextLesson === undefined) return { kind: "course", href: catalogPath(tree.id) };
  return {
    kind: "step",
    lessonId: nextLesson.id,
    step: "theory",
    href: lessonStepPath(tree.id, nextLesson.id, "theory"),
  };
}
