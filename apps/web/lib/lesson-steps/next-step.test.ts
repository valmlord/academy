// @vitest-environment node
import type { Lesson } from "@academy/lesson-schema/schema";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type ModuleSpec,
  STEP_SHAPES,
  STEPS_COURSE_ID,
  type StepShape,
  stepCourse,
  stepLesson,
} from "@/test/lesson-steps-fixtures";
import type { CourseTree } from "../course/read";
import { catalogPath, lessonStepPath } from "../routes";
import { nextStepTarget } from "./next-step";
import { type LessonStep, lessonSteps, StepOutsideCourseError } from "./steps";

const COURSE = stepCourse([
  {
    id: "first",
    lessons: [stepLesson("a", "TQP"), stepLesson("hidden", "TP", "draft"), stepLesson("b", "TP")],
  },
  { id: "unready", status: "draft", lessons: [stepLesson("in-draft-module", "TQP")] },
  { id: "exams", lessons: [stepLesson("exam-a", "TQ"), stepLesson("exam-b", "TQ")] },
]);

function stepHref(lessonId: string, step: LessonStep): string {
  return lessonStepPath(STEPS_COURSE_ID, lessonId, step);
}

describe("nextStepTarget", () => {
  it.each<[string, LessonStep, string, LessonStep]>([
    ["a", "theory", "a", "quiz"],
    ["a", "quiz", "a", "practice"],
    ["b", "theory", "b", "practice"],
    ["exam-a", "theory", "exam-a", "quiz"],
  ])("walks from %s %s to %s %s", (lessonId, step, nextLessonId, nextStep) => {
    expect(nextStepTarget(COURSE, lessonId, step)).toEqual({
      kind: "step",
      lessonId: nextLessonId,
      step: nextStep,
      href: stepHref(nextLessonId, nextStep),
    });
  });

  it("goes from a lesson's last step to the next visible lesson's theory, skipping a draft lesson", () => {
    expect(nextStepTarget(COURSE, "a", "practice")).toMatchObject({
      lessonId: "b",
      step: "theory",
    });
  });

  it("crosses into the next module, skipping a module that is not ready", () => {
    expect(nextStepTarget(COURSE, "b", "practice")).toMatchObject({
      lessonId: "exam-a",
      step: "theory",
    });
  });

  it("goes from exam A's quiz to exam B's theory", () => {
    expect(nextStepTarget(COURSE, "exam-a", "quiz")).toEqual({
      kind: "step",
      lessonId: "exam-b",
      step: "theory",
      href: stepHref("exam-b", "theory"),
    });
  });

  it("opens the course page after the course's last step", () => {
    expect(nextStepTarget(COURSE, "exam-b", "quiz")).toEqual({
      kind: "course",
      href: catalogPath(STEPS_COURSE_ID),
    });
  });

  it.each<[string, LessonStep]>([
    ["hidden", "theory"],
    ["in-draft-module", "theory"],
    ["no-such-lesson", "theory"],
    ["b", "quiz"],
  ])("refuses to walk from %s %s, which the learner cannot see", (lessonId, step) => {
    expect(() => nextStepTarget(COURSE, lessonId, step)).toThrow(StepOutsideCourseError);
  });
});

const LESSON_SPEC = fc.record({
  shape: fc.constantFrom(...STEP_SHAPES),
  isReady: fc.boolean(),
});
const MODULE_SPEC = fc.record({
  isReady: fc.boolean(),
  lessons: fc.array(LESSON_SPEC, { maxLength: 4 }),
});

interface GeneratedModule {
  isReady: boolean;
  lessons: { shape: StepShape; isReady: boolean }[];
}

function courseOf(modules: readonly GeneratedModule[]): CourseTree {
  let count = 0;
  const specs = modules.map(
    (module, index): ModuleSpec => ({
      id: `module-${index}`,
      status: module.isReady ? "ready" : "draft",
      lessons: module.lessons.map((lesson): Lesson => {
        count += 1;
        return stepLesson(`lesson-${count}`, lesson.shape, lesson.isReady ? "ready" : "draft");
      }),
    }),
  );
  return stepCourse(specs);
}

describe("nextStepTarget property", () => {
  it("visits every step of every visible lesson once from the first step and ends at the course page", () => {
    fc.assert(
      fc.property(fc.array(MODULE_SPEC, { maxLength: 4 }), (modules) => {
        const course = courseOf(modules);
        const expected = course.modules.flatMap((module) =>
          module.module.status !== "ready"
            ? []
            : module.lessons
                .filter((node) => node.lesson.status === "ready")
                .flatMap((node) =>
                  lessonSteps(node.lesson).map((step) => ({ lessonId: node.lesson.id, step })),
                ),
        );
        const [first] = expected;
        if (first === undefined) return;

        const visited = [first];
        let position = first;
        for (;;) {
          const next = nextStepTarget(course, position.lessonId, position.step);
          if (next.kind === "course") {
            expect(next.href).toBe(catalogPath(course.id));
            break;
          }
          expect(next.href).toBe(stepHref(next.lessonId, next.step));
          expect(visited.length).toBeLessThan(expected.length);
          position = { lessonId: next.lessonId, step: next.step };
          visited.push(position);
        }

        expect(visited).toEqual(expected);
      }),
    );
  });
});
