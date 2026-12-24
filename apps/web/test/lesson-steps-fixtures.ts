import type { LessonProgressStatus } from "@academy/db";
import type { Check, Lesson } from "@academy/lesson-schema/schema";
import type { CourseTree, LessonNode, ModuleNode } from "@/lib/course/read";
import {
  type CheckStateView,
  hasPracticeAttemptIn,
  latestAttemptRecordIdOf,
  toCheckStateView,
} from "@/lib/progress/check-state";
import { evaluateLesson } from "@/lib/progress/rules";
import {
  type AttemptSpec,
  type ClosureSpec,
  commandCheck,
  lessonFacts,
  lessonWith,
  quizCheck,
} from "./progress-facts";

// In-memory lessons and courses for the lesson-steps rules, and check states built through the real
// evaluation (evaluateLesson, the practice-attempt helper, toCheckStateView), so a test of the gate
// runs the same filters as readCheckState does.

export const QUIZ_ID = "quiz";
export const COMMAND_ID = "command";
export const STEPS_COURSE_ID = "steps-course";

/**
 * T theory only, TQ with a quiz, TP with practice, TQP with both, as frame-and-steps.md "Step
 * sets".
 */
export type StepShape = "T" | "TQ" | "TP" | "TQP";
export const STEP_SHAPES: readonly StepShape[] = ["T", "TQ", "TP", "TQP"];

const WORKSPACE = { image: "academy-workspace:dev", starter: "starter" };

export function stepLesson(
  id: string,
  shape: StepShape,
  status: Lesson["status"] = "ready",
): Lesson {
  const checks: Check[] = [];
  if (shape === "TQ" || shape === "TQP") checks.push(quizCheck(QUIZ_ID, { limit: 3 }));
  if (shape === "TP" || shape === "TQP") checks.push(commandCheck(COMMAND_ID));
  const lesson: Lesson = { ...lessonWith(checks), id, title: `Lesson ${id}`, status };
  return shape === "TP" || shape === "TQP" ? { ...lesson, workspace: WORKSPACE } : lesson;
}

export interface ModuleSpec {
  id: string;
  status?: Lesson["status"];
  lessons: Lesson[];
}

export function stepCourse(modules: ModuleSpec[], courseId = STEPS_COURSE_ID): CourseTree {
  return {
    id: courseId,
    title: "Steps course",
    description: "A course.",
    dir: courseId,
    modules: modules.map((spec, moduleIndex): ModuleNode => {
      const number = String(moduleIndex).padStart(2, "0");
      const lessons = spec.lessons.map(
        (lesson, index): LessonNode => ({
          dir: `${number}-${spec.id}/${String(index + 1).padStart(2, "0")}-${lesson.id}`,
          number: String(index + 1).padStart(2, "0"),
          lesson,
        }),
      );
      return {
        dir: `${number}-${spec.id}`,
        number,
        module: {
          id: spec.id,
          title: `Module ${spec.id}`,
          summary: "S.",
          outcomes: [],
          status: spec.status ?? "ready",
          lessons: lessons.map((node) => node.dir.split("/")[1] ?? node.dir),
        },
        lessons,
      };
    }),
  };
}

export interface StateSpec {
  attempts?: AttemptSpec[];
  closures?: ClosureSpec[];
  stored?: LessonProgressStatus | null;
}

export function stepCheckState(lesson: Lesson, spec: StateSpec = {}): CheckStateView {
  const stored = spec.stored === undefined ? "in-progress" : spec.stored;
  const facts = lessonFacts(lesson.checks, spec.attempts ?? [], {
    hasProgressRow: stored !== null,
    closures: spec.closures ?? [],
  });
  return toCheckStateView(
    lesson,
    evaluateLesson(facts),
    stored,
    null,
    hasPracticeAttemptIn(facts.attempts),
    latestAttemptRecordIdOf(facts.attempts),
  );
}

export const QUIZ_PASSED: AttemptSpec = {
  results: [{ checkId: QUIZ_ID, kind: "quiz", status: "passed" }],
};
/** A failed exam: only a quiz with more than 12 questions can close. */
export const QUIZ_FAILED: AttemptSpec = {
  results: [{ checkId: QUIZ_ID, kind: "quiz", status: "failed", quizQuestionCount: 13 }],
};
export const QUIZ_CLOSED: ClosureSpec = { checkId: QUIZ_ID, checkKind: "quiz" };
export const COMMAND_FAILED: AttemptSpec = {
  results: [{ checkId: COMMAND_ID, kind: "command", status: "failed" }],
};
export const COMMAND_PASSED: AttemptSpec = {
  results: [{ checkId: COMMAND_ID, kind: "command", status: "passed" }],
};
/** `isRunAttempt` counts it as a run; ADR-0015 2(d) does not. */
export const NO_CHECK_ATTEMPT: AttemptSpec = { results: [] };
