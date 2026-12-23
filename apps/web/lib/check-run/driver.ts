import type { Database } from "@academy/db";
import { isAccountDeletionStarted } from "../account/deletion-record";
// All three client modules start with `import "server-only"`; the inline `import { type ... }` form
// would keep a runtime import of them under verbatimModuleSyntax, so only their types come in.
import type { CheckRunPort, CheckStreamOutcome } from "../workspace/check-run-client";
import type { WorkspaceKey } from "../workspace/client";
import type { TranscriptCapturePort } from "../workspace/transcript-client";
import { finishRunAtDeadline } from "./deadline";
import { finishCheckRun } from "./finish";
import { endOfKind } from "./kind-ends";
import { classifyFailure } from "./log";
import { type CheckEnd, commitCheckResult } from "./result";
import { armRunDeadline, RUN_DEADLINE_SETTINGS, type RunDeadlineSettings } from "./run-deadline";
import type { CheckRun, StartDeps } from "./start";
import { captureAfterRun } from "./transcript-capture";

// Drives one started run at the workspace service: its included checks one at a time in their stored
// order, each end committed by commitCheckResult, then finishCheckRun (ADR-0007 R34-3 and R34-15 as
// amended by #383). The driver writes only through those writers and reads nothing from the
// database; launchCheckRun also arms the run's deadline (run-deadline.ts), which writes through
// finishRunAtDeadline, and hands the deadline's end to transcript-capture.ts, which decides whether
// to send a capture. The driver's own calls on `deps` are registry.checkStarted and log; `deps`
// reaches both writers and the deadline unchanged, so registry, log and shippedKinds stay the
// start's.
//
// An abort is honoured between calls, never by racing one: a signal check precedes every port and
// writer call with no await between them, so after abort() the driver starts no writer call, and a
// writer call in flight is awaited to its answer before the driver returns.

export type DriverOutcome =
  | { kind: "finished" }
  | { kind: "left-to-deadline"; cause: "result-lost" | "rows-missing" | "finish-failed" }
  | { kind: "stopped" }
  | { kind: "failed" };

export interface RunHandle {
  readonly attemptId: string;
  abort(): void;
  /** Never rejects; settles only after the writer call in flight settled. */
  readonly done: Promise<DriverOutcome>;
  /**
   * Never rejects; settles when the run's transcript capture ended, or when the run ended without
   * one. Pending while the deadline is armed, and for good when a database write of the driver, of
   * the deadline or of the capture does not settle.
   */
  readonly captured: Promise<void>;
}

// The first try and one immediate retry: a finish whose COMMIT applied although the call rejected
// answers already-finished on the next call, and a delayed retry would need a timer the driver does
// not hold.
const FINISH_TRIES = 2;

const STOPPED: DriverOutcome = { kind: "stopped" };
const FINISHED: DriverOutcome = { kind: "finished" };
const FAILED: DriverOutcome = { kind: "failed" };

const SERVICE_UNREACHABLE: CheckEnd = { end: "not-started", stage: "service-unreachable" };
const SERVICE_STOP: CheckEnd = { end: "platform-stop", reason: "service-stop" };
const NO_RESULT: CheckEnd = { end: "no-result" };

/**
 * A web-detected fault or a refusal before web read `started` is the uncounted pre-start stage
 * service-unreachable; a fault after it is a counted no-result (ADR-0007 rule 3 and S199-9 as amended
 * by #383). The client refuses an end out of order, so an end maps by its own value alone.
 */
function toCheckEnd(outcome: Exclude<CheckStreamOutcome, { kind: "aborted" }>): CheckEnd {
  switch (outcome.kind) {
    case "refused":
      return SERVICE_UNREACHABLE;
    case "fault":
      return outcome.hasStarted ? NO_RESULT : SERVICE_UNREACHABLE;
    case "end": {
      const { end } = outcome;
      switch (end.end) {
        case "exit":
          return { end: "exit", exitCode: end.exitCode, stdout: end.stdout };
        case "not-started":
          return { end: "not-started", stage: end.stage };
        case "service-stop":
          return SERVICE_STOP;
        default:
          return { end: end.end };
      }
    }
  }
}

/** Before the commit, so the operator sees the fault also when the commit is lost. */
function logServiceAnswer(
  run: CheckRun,
  checkId: string,
  outcome: CheckStreamOutcome,
  deps: StartDeps,
): void {
  const ids = { courseId: run.courseId, lessonId: run.lesson.id, checkId };
  if (outcome.kind === "fault") {
    deps.log({
      event: "service-fault",
      ...ids,
      fault: outcome.fault,
      hasStarted: outcome.hasStarted,
    });
  } else if (outcome.kind === "refused") {
    deps.log({ event: "service-refused", ...ids, httpStatus: outcome.httpStatus });
  }
}

async function finishRun(
  db: Database,
  run: CheckRun,
  deps: StartDeps,
  signal: AbortSignal,
): Promise<DriverOutcome> {
  for (let tried = 0; tried < FINISH_TRIES; tried += 1) {
    if (signal.aborted) return STOPPED;
    const finished = await finishCheckRun(db, run, deps);
    switch (finished.kind) {
      case "finished":
      case "already-finished":
        return FINISHED;
      // A hand-deleted row is what reaches it today, and a retry would read the same rows.
      case "rows-missing":
        return { kind: "left-to-deadline", cause: "rows-missing" };
      case "finish-failed":
        break;
    }
  }
  return { kind: "left-to-deadline", cause: "finish-failed" };
}

/**
 * Runs every included check, also after one ended not-started or service-stop, so each row records
 * what the service said for that check. A discarded result goes on with the next check: the writer
 * also discards when its own first COMMIT applied although the try rejected, and the attempt is
 * then still running. A lost result leaves the run to the deadline with no later check and no
 * finish.
 */
export async function driveCheckRun(
  db: Database,
  run: CheckRun,
  deps: StartDeps,
  port: CheckRunPort,
  signal: AbortSignal,
): Promise<DriverOutcome> {
  try {
    const key: WorkspaceKey = {
      userId: run.userId,
      courseId: run.courseId,
      lessonId: run.lesson.id,
    };
    for (const { checkId } of run.includedChecks) {
      if (signal.aborted) return STOPPED;
      const outcome = await port.runCheck({
        key,
        checkId,
        signal,
        // The boolean is ignored: false means this run's entry is gone, with no record left to add to.
        onStarted: () => {
          deps.registry.checkStarted(run.attemptId, checkId, new Date());
        },
      });
      // An end read just before the abort is dropped: the deadline labels the check from
      // registry.startedChecks (ADR-0007 R34-15 as amended by #383).
      if (signal.aborted || outcome.kind === "aborted") return STOPPED;
      logServiceAnswer(run, checkId, outcome, deps);
      const end = endOfKind(run, checkId, toCheckEnd(outcome), deps.log);
      const answer = await commitCheckResult(db, run, checkId, end, deps);
      if (answer.kind === "lost") return { kind: "left-to-deadline", cause: "result-lost" };
    }
    return await finishRun(db, run, deps, signal);
  } catch (error: unknown) {
    // classifyFailure reads only code and constraint, so no text or id taken from the error reaches
    // the record.
    deps.log({
      event: "driver-failed",
      courseId: run.courseId,
      lessonId: run.lesson.id,
      ...classifyFailure(error),
    });
    return FAILED;
  }
}

/**
 * Starts the driver detached, not through after(), and arms the run's deadline (run-deadline.ts),
 * which holds the driver's `abort` and `done`, so the caller need keep no handle; `deadline` is for
 * tests. driveCheckRun rejects only when its catch threw, as when the log sink throws there; that
 * sink is the one output the driver has, so the rejection handler logs nothing.
 *
 * The transcript capture is detached too. It follows the deadline's promise rather than `done`, so
 * it also runs for an attempt the deadline finished. Its rejection handler logs nothing either,
 * because the sink may be what threw; left unhandled, the reason would be printed whole, and a
 * database error's text holds its query's parameters.
 */
export function launchCheckRun(
  db: Database,
  run: CheckRun,
  deps: StartDeps,
  port: CheckRunPort,
  capturePort: TranscriptCapturePort,
  deadline: RunDeadlineSettings = RUN_DEADLINE_SETTINGS,
): RunHandle {
  const controller = new AbortController();
  const done = driveCheckRun(db, run, deps, port, controller.signal).catch(
    (): DriverOutcome => FAILED,
  );
  const driver = { abort: () => controller.abort(), done };
  const captured = armRunDeadline(driver, run, deps, deadline, () =>
    finishRunAtDeadline(db, run, deps),
  )
    .then((end) =>
      captureAfterRun(db, run, deps.log, capturePort, end, (userId) =>
        isAccountDeletionStarted(db, userId),
      ),
    )
    .catch(() => undefined);
  return { attemptId: run.attemptId, ...driver, captured };
}
