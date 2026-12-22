import type { DeadlineOutcome } from "./deadline";
import type { DriverOutcome, RunHandle } from "./driver";
import type { CheckRun, StartDeps } from "./start";

// The run deadline of ADR-0007 R34-15 as amended by #383 and #382: a timer armed when the run's
// driver is launched stops the run at its deadline, waits for the driver to end, then finishes the
// attempt through finishRunAtDeadline, and tries again while that fails. A wait that has not ended
// after a minute is logged once and goes on.

export interface RunDeadlineTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface RunDeadlineSettings {
  timers: RunDeadlineTimers;
  marginPerCheckMs: number;
  retryIntervalMs: number;
  tries: number;
}

// Node runs a longer delay after 1 ms, with a TimeoutOverflowWarning (node 22), so a longer
// deadline is waited in segments.
export const MAX_TIMER_DELAY_MS = 2_147_483_647;

// The driver's write path after the stop is at most two short transactions, and the other writers
// of those rows wait at most 2 s per lock (lock.ts, stale-finish.ts, recompute.ts), so this
// project's own writers end such a wait within seconds; one that stalls between two statements is
// ended by the server after 10 s (createDb's idle-in-transaction timeout,
// packages/db/src/client.ts). The result and finish writers set no lock_timeout, and a wait for a
// pool client or a new connection ends after 5 s (createDb's connection timeout), so a wait this
// long points, for example, at several stalled holders in a row, at a lock held by a statement that
// does not end or by a session createDb did not open, or at a connection whose server does not
// answer, on which each statement gives up 20 s after it was issued (createDb's query timeout) and
// a transaction's rollback 20 s after that, so at several such statements in a row.
export const WAIT_RECORD_DELAY_MS = 60_000;

// 70 s per included check: the workspace service ends a check with no `started` 60 s after it took
// the slot (CHECK_START_BOUND_MS, services/workspace/src/checks/runner.ts) and a started one at its
// `timeoutSec`; the other 10 s per check are, summed over the run, for web's requests and writes,
// the finish included (ADR-0007 R34-15 as amended by #382).
const MARGIN_PER_CHECK_MS = 70_000;

// Every 30 s, 20 tries in all: the database's container restarts on its own and its healthcheck
// allows 100 s, so this covers several restarts; a failure no retry clears ends in
// deadline-given-up instead of a record every 30 s.
const RETRY_INTERVAL_MS = 30_000;
const DEADLINE_TRIES = 20;

// A kind with no `timeoutSec` counts as the largest one the lesson schema allows (hidden-task), so
// the deadline never comes before any check's own bound.
const LARGEST_TIMEOUT_SEC = 3600;

const MS_PER_SECOND = 1000;

// Unref'd, so a pending deadline never keeps the process alive at shutdown; the startup sweep
// finishes the attempt at the next start. `clear` only receives handles this object's `set`
// returned, hence the `as`.
const UNREFERENCED_TIMERS: RunDeadlineTimers = {
  set: (fn, ms) => setTimeout(fn, ms).unref(),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export const RUN_DEADLINE_SETTINGS: RunDeadlineSettings = {
  timers: UNREFERENCED_TIMERS,
  marginPerCheckMs: MARGIN_PER_CHECK_MS,
  retryIntervalMs: RETRY_INTERVAL_MS,
  tries: DEADLINE_TRIES,
};

export type RunDeadlineEnd =
  | "run-finished"
  | "finished"
  | "already-finished"
  | "attempt-gone"
  | "attempt-unfinishable"
  | "given-up"
  | "crashed";

export function runDeadlineMs(
  run: Pick<CheckRun, "lesson" | "includedChecks">,
  marginPerCheckMs: number,
): number {
  let budgetMs = 0;
  for (const { checkId } of run.includedChecks) {
    const check = run.lesson.checks.find((candidate) => candidate.id === checkId);
    const timeoutSec =
      check !== undefined && "timeoutSec" in check ? check.timeoutSec : LARGEST_TIMEOUT_SEC;
    budgetMs += timeoutSec * MS_PER_SECOND + marginPerCheckMs;
  }
  return budgetMs;
}

// The log sink is the one output this module has, so a throw from it is not reported (as driver.ts
// says for the driver). The wait record runs in a timer callback, where a throw is uncaught: Next's
// server, which apps/web/server/app.ts constructs, prints it whole with console.error (next 16.4.5
// dist/server/next-server.js:517 installs
// dist/server/node-environment-extensions/process-error-handlers.js:149-151) and plain node exits
// (measured, node 22.23.1).
function didRunWithoutThrow(step: () => void): boolean {
  try {
    step();
    return true;
  } catch {
    return false;
  }
}

async function awaitWatched<T>(
  wait: Promise<T>,
  timers: RunDeadlineTimers,
  recordWaiting: () => void,
): Promise<T> {
  const record = timers.set(() => {
    didRunWithoutThrow(recordWaiting);
  }, WAIT_RECORD_DELAY_MS);
  try {
    return await wait;
  } finally {
    timers.clear(record);
  }
}

interface DeadlineChain {
  run: CheckRun;
  deps: StartDeps;
  settings: RunDeadlineSettings;
  finishAtDeadline: () => Promise<DeadlineOutcome>;
  recordWaiting: () => void;
}

function waitRetryInterval(settings: RunDeadlineSettings): Promise<void> {
  return new Promise((resolve) => {
    settings.timers.set(resolve, settings.retryIntervalMs);
  });
}

async function finishWithRetries(chain: DeadlineChain): Promise<RunDeadlineEnd> {
  const { run, deps, settings } = chain;
  for (let tried = 1; ; tried += 1) {
    const outcome = await awaitWatched(
      chain.finishAtDeadline(),
      settings.timers,
      chain.recordWaiting,
    );
    switch (outcome.kind) {
      case "finished":
      case "already-finished":
        return outcome.kind;
      case "attempt-gone":
      case "attempt-unfinishable":
        deps.registry.dropAttempt(run.attemptId);
        return outcome.kind;
      case "deadline-failed":
        if (tried >= settings.tries) {
          deps.registry.dropAttempt(run.attemptId);
          deps.log({ event: "deadline-given-up", courseId: run.courseId, lessonId: run.lesson.id });
          return "given-up";
        }
        await waitRetryInterval(settings);
    }
  }
}

async function finishAfterStop(
  ended: Promise<DriverOutcome>,
  chain: DeadlineChain,
): Promise<RunDeadlineEnd> {
  try {
    // No bound: the deadline's transaction runs after the driver's write in flight (ADR-0007 R34-15
    // as amended by #383 and #382). Every statement of a write settles within createDb's query
    // timeout of being issued, the rollback after one that gave up within the same again, and a
    // wait for a connection within 5 s, so a write settles unless its transaction callback never
    // settles; one that never settles keeps the attempt running until the startup sweep of a later
    // web start at which its lesson is visible finishes it. The wait record names the lesson after
    // a minute.
    const outcome = await ended;
    if (outcome.kind === "finished") return "run-finished";
    return await finishWithRetries(chain);
  } catch {
    // finishRunAtDeadline, dropAttempt and the given-up record throw only when the log sink throws
    // (deadline.ts, registry.ts), so nothing is logged here, and the drop is best effort for the
    // same reason.
    didRunWithoutThrow(() => chain.deps.registry.dropAttempt(chain.run.attemptId));
    return "crashed";
  }
}

/** Never rejects; resolves once with how the deadline ended. */
export function armRunDeadline(
  handle: Pick<RunHandle, "abort" | "done">,
  run: CheckRun,
  deps: StartDeps,
  settings: RunDeadlineSettings,
  finishAtDeadline: () => Promise<DeadlineOutcome>,
): Promise<RunDeadlineEnd> {
  const { timers } = settings;
  const chain: DeadlineChain = {
    run,
    deps,
    settings,
    finishAtDeadline,
    recordWaiting: () =>
      deps.log({ event: "deadline-waiting", courseId: run.courseId, lessonId: run.lesson.id }),
  };
  return new Promise((resolve) => {
    let remainingMs = runDeadlineMs(run, settings.marginPerCheckMs);
    let isFired = false;
    let current: unknown;
    const armSegment = (): void => {
      const delayMs = Math.min(remainingMs, MAX_TIMER_DELAY_MS);
      remainingMs -= delayMs;
      current = timers.set(onSegment, delayMs);
    };
    // A timer callback, a macrotask, so the fire never falls between the client's hand-over of an
    // end and the driver's abort check (ADR-0007 R34-15 as amended by #383).
    const onSegment = (): void => {
      if (remainingMs > 0) {
        armSegment();
        return;
      }
      isFired = true;
      const ended = awaitWatched(handle.done, timers, chain.recordWaiting);
      handle.abort();
      void finishAfterStop(ended, chain).then(resolve);
    };
    armSegment();
    void handle.done.then((outcome) => {
      if (isFired || outcome.kind !== "finished") return;
      timers.clear(current);
      resolve("run-finished");
    });
  });
}
