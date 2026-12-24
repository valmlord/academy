import type { CheckStateResult } from "../check-run/reads";
import type { LessonOutcome } from "../progress/rules";
import type { CheckKind } from "../progress/shipped-kinds";
import { hasStep, type StepSet } from "./steps";

// ADR-0015 items 2 and 3. The step pages and the server entries (check run start, terminal
// ticket) apply the same predicate. The practice page fails closed through practiceAccessOf; the
// quiz page's next link and the bare lesson URL still treat a failed read as open or as theory,
// because they only navigate and the practice page refuses.

/** The facts ADR-0015 item 2 reads; a CheckStateView is one. */
export interface PracticeGateFacts {
  checks: readonly { kind: CheckKind; hasPassed: boolean; isClosed: boolean }[];
  /** "passed" exactly when the stored lesson_progress.status is completed: 2(c). */
  outcome: LessonOutcome;
  /** 2(d): some attempt of the lesson included a check of a kind other than quiz. */
  hasPracticeAttempt: boolean;
}

/** The lesson has both a quiz step and a practice step, so the gate applies to it. */
export function hasPracticeGate(steps: StepSet): boolean {
  return hasStep(steps, "quiz") && hasStep(steps, "practice");
}

/** Practice is locked while the lesson has a quiz and no condition of ADR-0015 2(a)-(d) holds. */
export function isPracticeLocked(steps: StepSet, facts: PracticeGateFacts): boolean {
  if (!hasPracticeGate(steps)) return false;
  const isQuizDone = facts.checks.some(
    (check) => check.kind === "quiz" && (check.hasPassed || check.isClosed),
  );
  return !(isQuizDone || facts.outcome === "passed" || facts.hasPracticeAttempt);
}

/** `unknown`: the lesson has a gate and its check state was not read, so the page must not open. */
export type PracticeAccess = "open" | "locked" | "unknown";

/** A failed, unauthenticated or missing check state of a gated lesson is `unknown`, not `open`. */
export function practiceAccessOf(
  steps: StepSet,
  checkState: CheckStateResult | null,
): PracticeAccess {
  if (!hasPracticeGate(steps)) return "open";
  if (checkState?.kind !== "state") return "unknown";
  return isPracticeLocked(steps, checkState.state) ? "locked" : "open";
}
