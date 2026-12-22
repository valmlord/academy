import { DockerApiError } from "../errors.js";
import type { ShellSweepResult } from "../runtime.js";
import type { DockerEngine } from "./engine.js";
import { SWEEP_EXIT_CAPPED, SWEEP_EXIT_SWEPT, shellSweepExecCreateBody } from "./spec.js";

// The Docker side of the startup sweep (#125): one detached sweep exec per container and a wait for its exit code,
// which is the script's whole report. The caller holds the workspace's lock for the whole call, so a shell created
// after it returns cannot have its pid file seen by this exec, unless the call returned without seeing the exec end:
// the cap fired, or the start or an exec inspect failed after Docker may have started it.

/**
 * Period of the sweep's exec inspect, the same as the check cleanup's; the next one is scheduled only after the
 * previous one answered. With a HUP sent the script lasts at least its 2 s grace, so the period adds at most an eighth
 * to the lock hold; with nothing owed the hold is about one period.
 */
export const SHELL_SWEEP_POLL_MS = 250;
/**
 * How long the sweep's exit is polled after its start answered. The script's expected run is its 2 s grace plus at
 * most 64 `pkill` scans of `/proc` and one `rm` (measured at production limits with 32 owed sessions: 2.32 s). 6 s
 * keeps a terminal that waits on the lock under the browser's 10 s attach timeout.
 */
export const SHELL_SWEEP_TIMEOUT_MS = 6_000;

const NOT_FOUND = 404;
const CONFLICT = 409;

/** The engine calls the sweep makes, narrow so a test drives it with a plain object. */
export type ShellSweepEngine = Pick<
  DockerEngine,
  "createExec" | "startDetachedExec" | "inspectExec"
>;

const NOTHING_OWED: ShellSweepResult = { kind: "nothing-owed" };
const SWEPT: ShellSweepResult = { kind: "swept" };
const FILE_CAP_REACHED: ShellSweepResult = { kind: "file-cap-reached" };
const CONTAINER_NOT_RUNNING: ShellSweepResult = { kind: "container-not-running" };
const TIMED_OUT: ShellSweepResult = { kind: "timed-out" };

function hasStatus(error: unknown, statuses: readonly number[]): boolean {
  return error instanceof DockerApiError && statuses.includes(error.statusCode);
}

function resultOfExit(exitCode: number | null): ShellSweepResult {
  if (exitCode === 0) return NOTHING_OWED;
  if (exitCode === SWEEP_EXIT_SWEPT) return SWEPT;
  if (exitCode === SWEEP_EXIT_CAPPED) return FILE_CAP_REACHED;
  return { kind: "unexpected-exit", exitCode };
}

/**
 * Creates and starts the sweep exec in the container `containerId` names, then waits for its exit. A 404 or 409 at
 * the create or the start, or a 404 at an exec inspect, means the container stopped or went away, and its tmpfs with
 * it. Any other failure rejects; after a start or inspect failure the exec may still run.
 */
export async function runShellSweep(
  engine: ShellSweepEngine,
  containerId: string,
  liveTags: readonly string[],
  timeoutMs: number = SHELL_SWEEP_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<ShellSweepResult> {
  let execId: string;
  try {
    execId = await engine.createExec(containerId, shellSweepExecCreateBody(liveTags), signal);
    await engine.startDetachedExec(execId, signal);
  } catch (error: unknown) {
    if (hasStatus(error, [NOT_FOUND, CONFLICT])) return CONTAINER_NOT_RUNNING;
    throw error;
  }
  return waitForSweepExit(engine, execId, timeoutMs, signal);
}

/**
 * The check cleanup's wait (check-process.ts), with the sweep's results: it ends at the exec's exit, at the cap, or at
 * the first inspect that rejects. Both timers are unref'd, so a pending wait never keeps the process alive, and both
 * are cleared at every end; an inspect in flight at the cap is ignored when it answers.
 */
function waitForSweepExit(
  engine: ShellSweepEngine,
  execId: string,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<ShellSweepResult> {
  return new Promise<ShellSweepResult>((resolve, reject) => {
    let isFinished = false;
    let pollTimer: NodeJS.Timeout | undefined;
    const capTimer = setTimeout(() => finish(() => resolve(TIMED_OUT)), timeoutMs).unref();
    schedulePoll();

    function finish(settle: () => void): void {
      if (isFinished) return;
      isFinished = true;
      clearTimeout(capTimer);
      clearTimeout(pollTimer);
      settle();
    }
    function schedulePoll(): void {
      pollTimer = setTimeout(pollOnce, SHELL_SWEEP_POLL_MS).unref();
    }
    // The finished check comes after the await only: an inspect that answers after the cap must not poll again.
    async function pollOnce(): Promise<void> {
      let exec: Awaited<ReturnType<ShellSweepEngine["inspectExec"]>>;
      try {
        exec = await engine.inspectExec(execId, signal);
      } catch (error: unknown) {
        if (hasStatus(error, [NOT_FOUND])) finish(() => resolve(CONTAINER_NOT_RUNNING));
        else finish(() => reject(error));
        return;
      }
      if (isFinished) return;
      if (exec.Running) {
        schedulePoll();
        return;
      }
      finish(() => resolve(resultOfExit(exec.ExitCode)));
    }
  });
}
