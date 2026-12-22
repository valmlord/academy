import type { CourseLookup } from "../course/courses";
import { findLesson } from "../course/view";
import type { AttemptView, CheckStateView } from "../progress/check-state";
import type { OutcomeTarget } from "../progress/outcome-writer";
import type { ReadSession } from "../workspace/environment";
import { classifyFailure } from "./log";

// The signed-in learner's reads of the check panel, for the lesson actions and the check stream. Every
// read takes the user from the session, never from an argument, and readAttempt matches the attempt
// among that user's attempts, so another user's attempt reads like an unknown id (R34-16).

export type LookupCheckTarget = (
  userId: string,
  courseId: unknown,
  lessonId: unknown,
) => Promise<OutcomeTarget | null>;

/**
 * The visible lesson the ids name, or null. Not lookupWorkspaceKey: it refuses a lesson without a
 * workspace, and a lesson whose checks are all quizzes has none.
 */
export async function lookupCheckTarget(
  getCourseById: (courseId: unknown) => Promise<CourseLookup>,
  userId: string,
  courseId: unknown,
  lessonId: unknown,
): Promise<OutcomeTarget | null> {
  if (typeof lessonId !== "string") return null;
  const lookup = await getCourseById(courseId);
  if (lookup.kind !== "course") return null;
  const found = findLesson(lookup.tree, lessonId);
  if (found === undefined) return null;
  // From the tree, never from the argument: the target names the listed course.
  return { userId, courseId: lookup.tree.id, lesson: found.node.lesson };
}

/**
 * `failure=<class> constraint=<name>`, both from classifyFailure's closed sets. Not describeDbError,
 * which prints the error's name, and a thrown value chooses its own name.
 */
export function checkFailureFields(error: unknown): string {
  const { failure, constraint } = classifyFailure(error);
  return `failure=${failure} constraint=${constraint}`;
}

export type CheckStateResult =
  | { kind: "state"; state: CheckStateView }
  | { kind: "unauthenticated" }
  | { kind: "failed" };

export type AttemptResult =
  | { kind: "attempt"; attempt: AttemptView }
  | { kind: "not-found" }
  | { kind: "unauthenticated" }
  | { kind: "failed" };

export interface CheckReadDeps {
  lookupTarget: LookupCheckTarget;
  readState(target: OutcomeTarget): Promise<CheckStateView>;
  readAttempt(target: OutcomeTarget & { attemptId: string }): Promise<AttemptView | null>;
  log(line: string): void;
}

export interface CheckReads {
  readCheckState(
    readSession: ReadSession,
    courseId: unknown,
    lessonId: unknown,
  ): Promise<CheckStateResult>;
  readAttempt(
    readSession: ReadSession,
    courseId: unknown,
    lessonId: unknown,
    attemptId: unknown,
  ): Promise<AttemptResult>;
}

export function createCheckReads(deps: CheckReadDeps): CheckReads {
  // A SessionReadError or a database error ends here rather than in Next's error log, which would
  // print it whole.
  const failed = (error: unknown): { kind: "failed" } => {
    deps.log(`web: check state read failed ${checkFailureFields(error)}`);
    return { kind: "failed" };
  };
  return {
    async readCheckState(readSession, courseId, lessonId) {
      try {
        const session = await readSession();
        if (session === null) return { kind: "unauthenticated" };
        const target = await deps.lookupTarget(session.user.id, courseId, lessonId);
        // The page asks only for the lesson it shows, so an unknown one is a fault, not a state.
        if (target === null) return { kind: "failed" };
        return { kind: "state", state: await deps.readState(target) };
      } catch (error: unknown) {
        return failed(error);
      }
    },
    async readAttempt(readSession, courseId, lessonId, attemptId) {
      try {
        const session = await readSession();
        if (session === null) return { kind: "unauthenticated" };
        if (typeof attemptId !== "string") return { kind: "not-found" };
        const target = await deps.lookupTarget(session.user.id, courseId, lessonId);
        if (target === null) return { kind: "not-found" };
        const attempt = await deps.readAttempt({ ...target, attemptId });
        return attempt === null ? { kind: "not-found" } : { kind: "attempt", attempt };
      } catch (error: unknown) {
        return failed(error);
      }
    },
  };
}
