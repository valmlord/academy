import type { CheckStateView } from "../progress/check-state";
import { hasStep, type StepSet } from "./steps";

// ADR-0015 item 2. The gate takes a state that was read: a failed read has no type here, so the
// policy for it lives in each caller's wiring (the step pages render practice unlocked, #528 may
// refuse).

/** Practice is locked while the lesson has a quiz and no condition of ADR-0015 2(a)-(d) holds. */
export function isPracticeLocked(steps: StepSet, state: CheckStateView): boolean {
  if (!hasStep(steps, "quiz") || !hasStep(steps, "practice")) return false;
  const isQuizDone = state.checks.some(
    (check) => check.kind === "quiz" && (check.hasPassed || check.isClosed),
  );
  return !(isQuizDone || state.outcome === "passed" || state.hasPracticeAttempt);
}
