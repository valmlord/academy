import type { CheckStateResult } from "../check-run/reads";
import type { CheckBarView } from "./machine";

/**
 * What the page shows before the check bar's machine mounts: the server render and the first client
 * render. A run going on load already fills the rows, or the checks tab would show their old words
 * first. The phase stays idle, because what a followed run adds (the timers) depends on the clock,
 * and the browser's first render has to match the server's HTML.
 */
export function viewBeforeMount(initial: CheckStateResult): CheckBarView {
  const state = initial.kind === "state" ? initial.state : null;
  return {
    phase: "idle",
    attemptId: null,
    runStartedAt: null,
    state,
    attemptChecks: state?.runningAttempt?.checks ?? [],
    isStateUnreadable: initial.kind === "failed",
  };
}
