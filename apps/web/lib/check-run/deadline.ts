import type { Database } from "@academy/db";
import { SHIPPED_CHECK_KINDS } from "../progress/shipped-kinds";
import { type ClassifiedFailure, classifyFailure } from "./log";
import type { AttemptEnd } from "./registry";
import {
  finishStaleAttempt,
  type RowlessEnd,
  type RowlessLabeller,
  type StaleAttemptTarget,
  type StaleFinishDecision,
  type UnfinishableReason,
} from "./stale-finish";
import type { StartDeps } from "./start";

// The run deadline transaction of ADR-0007 R34-15: finishes the attempt it is given, now. Whether
// the attempt is due, and the timer that calls this, belong to run-deadline.ts.

export type DeadlineOutcome =
  | { kind: "finished"; end: AttemptEnd }
  | { kind: "already-finished"; end: AttemptEnd }
  | { kind: "attempt-gone" }
  | { kind: "attempt-unfinishable"; reason: UnfinishableReason }
  | ({ kind: "deadline-failed" } & ClassifiedFailure);

const NO_RESULT: RowlessEnd = { end: "no-result" };
const RUN_DEADLINE: RowlessEnd = { end: "platform-stop", reason: "run-deadline" };

/**
 * A started rowless check gets a counted no-result, a never-started one an uncounted run-deadline
 * error. Null means this process holds no record of the attempt: only an overlapping process can
 * have started its checks, so every rowless check counts as started.
 */
export function labelAtDeadline(started: ReadonlySet<string> | null): RowlessLabeller {
  return (checkId) => (started === null || started.has(checkId) ? NO_RESULT : RUN_DEADLINE);
}

/**
 * Every rejection ends in one deadline-failed record and the deadline-failed outcome, with no event
 * and the registry entry kept. An attempt that is gone or unfinishable gets one record and keeps
 * its entry, which run-deadline.ts then drops. A listener that throws or rejects in `recordResult`
 * or `closeAttempt` is removed and logged as listener-failed, and the call still returns its
 * outcome.
 */
export async function finishRunAtDeadline(
  db: Database,
  target: StaleAttemptTarget,
  deps: StartDeps,
): Promise<DeadlineOutcome> {
  let decision: StaleFinishDecision;
  try {
    decision = await finishStaleAttempt(
      db,
      target,
      () => labelAtDeadline(deps.registry.startedChecks(target.attemptId)),
      deps.shippedKinds ?? SHIPPED_CHECK_KINDS,
    );
  } catch (error: unknown) {
    const classified = classifyFailure(error);
    deps.log({
      event: "deadline-failed",
      courseId: target.courseId,
      lessonId: target.lesson.id,
      ...classified,
    });
    return { kind: "deadline-failed", ...classified };
  }
  switch (decision.kind) {
    case "finished":
      // After the commit and outside the catch above.
      for (const result of decision.inserted) {
        deps.registry.recordResult(target.attemptId, result);
      }
      deps.registry.closeAttempt(target.attemptId, decision.end);
      return { kind: "finished", end: decision.end };
    case "already-finished":
      deps.registry.closeAttempt(target.attemptId, decision.end);
      return decision;
    case "attempt-gone":
      deps.log({
        event: "deadline-attempt-gone",
        courseId: target.courseId,
        lessonId: target.lesson.id,
      });
      return decision;
    case "unfinishable":
      deps.log({
        event: "deadline-attempt-unfinishable",
        courseId: target.courseId,
        lessonId: target.lesson.id,
        reason: decision.reason,
      });
      return { kind: "attempt-unfinishable", reason: decision.reason };
  }
}
