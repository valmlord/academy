import type { Duplex } from "node:stream";
import { DockerApiError, DockerResponseShapeError } from "../errors.js";
import type {
  CheckProcess,
  CleanupResult,
  CleanupStepKind,
  CleanupStepResult,
  ExitStatus,
  ObserveStepKind,
  ObserveStepResult,
  SetupOutcome,
  StreamEnd,
  TerminateOptions,
} from "../runtime.js";
import { CheckStreamDemuxer, type DemuxSetup } from "./demux.js";
import type { DockerEngine } from "./engine.js";
import { checkCleanupExecCreateBody, slotObserveExecCreateBody } from "./spec.js";

// A started check exec as the runtime port sees it: the setup outcome and the end come from the attach stream,
// the exit status from Docker's exec record. `terminate` ends it, cleans up its slot with the cleanup exec and,
// after a cleanup exit 0, counts the slot's processes with the observer exec.

const NOT_FOUND = 404;
const CONFLICT = 409;

/**
 * Period of the exec inspect of the cleanup and of the observer; the next one is scheduled only after the previous
 * one answered.
 */
export const CLEANUP_POLL_MS = 250;
/**
 * How long a waiting `terminate` polls after the cleanup's start answered. The script ends within about 4 s
 * (five rounds, four one-second pauses); the rest is margin for a slow daemon. The create and the start themselves
 * are bounded by the engine's inactivity timeout.
 */
export const CHECK_CLEANUP_TIMEOUT_MS = 30_000;
/**
 * How long a waiting `terminate` polls after the observer's start answered. The script takes four one-second pauses
 * and up to 100 windows; the rest is margin for a slow daemon and for windows a busy CPU slows. When they use it up
 * the result is `timed-out`, not `unsettled`.
 */
export const SLOT_OBSERVE_TIMEOUT_MS = 30_000;

/**
 * The non-zero exit codes the cleanup script names, and 137 for a SIGKILLed script. Its exit 0 is no result: it
 * starts the observer.
 */
export const CLEANUP_EXIT_KINDS: ReadonlyMap<number, CleanupStepKind> = new Map<
  number,
  CleanupStepKind
>([
  [4, "processes-left"],
  [5, "files-left"],
  [6, "no-proc"],
  [7, "processes-and-files-left"],
  [137, "killed"],
]);
/** The exit codes the observer script names, and 137 for a SIGKILLed script. Exit 0 is the only `clean`. */
export const OBSERVE_EXIT_KINDS: ReadonlyMap<number, ObserveStepKind> = new Map<
  number,
  ObserveStepKind
>([
  [0, "clean"],
  [4, "processes-left"],
  [6, "no-proc"],
  [8, "unsettled"],
  [137, "killed"],
]);
/** Docker's codes for an exec it could not start (128 at a full pids limit) or could not invoke or find. */
export const CLEANUP_NOT_STARTED_EXITS: ReadonlySet<number> = new Set([126, 127, 128]);

const CLEANUP_STARTED: CleanupStepResult = {
  step: "cleanup",
  kind: "cleanup-started",
  exitCode: null,
  httpStatus: null,
};

type ExecCall = "create" | "start" | "inspect";

/** Docker's refusal of an exec call, the same for the cleanup and the observer. */
interface DockerFailure {
  readonly kind: "container-stopped" | "not-started" | "docker-error";
  readonly httpStatus: number | null;
}

/**
 * Per call, the statuses that mean the container is stopped or gone, and the kind of every other status. A stopped
 * container keeps its exec records, so only a removed one makes the inspect 404.
 */
const EXEC_CALL_STATUSES: Readonly<
  Record<ExecCall, { stopped: ReadonlySet<number>; otherKind: DockerFailure["kind"] }>
> = {
  create: { stopped: new Set([NOT_FOUND, CONFLICT]), otherKind: "docker-error" },
  start: { stopped: new Set([NOT_FOUND, CONFLICT]), otherKind: "not-started" },
  inspect: { stopped: new Set([NOT_FOUND]), otherKind: "docker-error" },
};

/** Status 0 is "no status" at every call, so no result carries `httpStatus: 0`. */
function hasStatus(error: unknown): error is DockerApiError {
  return error instanceof DockerApiError && error.statusCode > 0;
}

function dockerFailure(call: ExecCall, error: unknown): DockerFailure {
  if (!hasStatus(error)) return { kind: "docker-error", httpStatus: null };
  const { stopped, otherKind } = EXEC_CALL_STATUSES[call];
  const kind = stopped.has(error.statusCode) ? "container-stopped" : otherKind;
  return { kind, httpStatus: error.statusCode };
}

/** How a polled exec ended. */
type ExecEnd =
  | { readonly kind: "exited"; readonly exitCode: number | null }
  | { readonly kind: "timed-out" }
  | { readonly kind: "inspect-failed"; readonly failure: DockerFailure };

function unnamedExitKind(exitCode: number): "not-started" | "unexpected-exit" {
  return CLEANUP_NOT_STARTED_EXITS.has(exitCode) ? "not-started" : "unexpected-exit";
}

/** An ended exec with no code is Docker's error, as `exitStatus` treats it. */
function cleanupResultOf(end: ExecEnd): CleanupStepResult {
  if (end.kind === "timed-out") {
    return { step: "cleanup", kind: "timed-out", exitCode: null, httpStatus: null };
  }
  if (end.kind === "inspect-failed") return { step: "cleanup", exitCode: null, ...end.failure };
  if (end.exitCode === null) {
    return { step: "cleanup", kind: "docker-error", exitCode: null, httpStatus: null };
  }
  const kind = CLEANUP_EXIT_KINDS.get(end.exitCode) ?? unnamedExitKind(end.exitCode);
  return { step: "cleanup", kind, exitCode: end.exitCode, httpStatus: null };
}

/** As `cleanupResultOf`, with the observer's exit codes. */
function observeResultOf(end: ExecEnd): ObserveStepResult {
  if (end.kind === "timed-out") {
    return { step: "observe", kind: "timed-out", exitCode: null, httpStatus: null };
  }
  if (end.kind === "inspect-failed") return { step: "observe", exitCode: null, ...end.failure };
  if (end.exitCode === null) {
    return { step: "observe", kind: "docker-error", exitCode: null, httpStatus: null };
  }
  const kind = OBSERVE_EXIT_KINDS.get(end.exitCode) ?? unnamedExitKind(end.exitCode);
  return { step: "observe", kind, exitCode: end.exitCode, httpStatus: null };
}

/**
 * Polls a detached exec until it ended or the cap fired; never rejects. Both timers are unref'd, so a pending wait
 * never keeps the service process alive; an inspect already in flight still does until Docker answers, and its
 * answer is ignored once the cap resolved.
 */
function waitForExecExit(engine: DockerEngine, execId: string, capMs: number): Promise<ExecEnd> {
  return new Promise<ExecEnd>((resolve) => {
    let isFinished = false;
    let pollTimer: NodeJS.Timeout | undefined;
    const capTimer = setTimeout(onCap, capMs).unref();
    schedulePoll();

    function finish(end: ExecEnd): void {
      if (isFinished) return;
      isFinished = true;
      clearTimeout(capTimer);
      clearTimeout(pollTimer);
      resolve(end);
    }
    function onCap(): void {
      finish({ kind: "timed-out" });
    }
    function schedulePoll(): void {
      pollTimer = setTimeout(pollOnce, CLEANUP_POLL_MS).unref();
    }
    // The finished check comes after the await only: an inspect that answers after the cap must not poll again.
    async function pollOnce(): Promise<void> {
      let exec: Awaited<ReturnType<DockerEngine["inspectExec"]>>;
      try {
        exec = await engine.inspectExec(execId);
      } catch (error: unknown) {
        finish({ kind: "inspect-failed", failure: dockerFailure("inspect", error) });
        return;
      }
      if (isFinished) return;
      if (exec.Running) {
        schedulePoll();
        return;
      }
      finish({ kind: "exited", exitCode: exec.ExitCode });
    }
  });
}

export interface CheckProcessOptions {
  engine: DockerEngine;
  execId: string;
  /** The hijacked attach socket of the exec, just started. */
  socket: Duplex;
  checksTar: Buffer;
  /** The Id `startCheck` inspected and label-checked; a name could point at a re-created container. */
  containerId: string;
  /** The slot uid, the `$1` of the cleanup and of the observer. */
  uid: number;
}

function setupOutcomeOf(setup: DemuxSetup): SetupOutcome {
  return setup === "started" ? { kind: "started" } : { kind: "not-started", reason: setup };
}

/** Feeds the socket into the demuxer and writes the checks tar to the exec's stdin, closing it after. */
export function openCheckProcess(options: CheckProcessOptions): CheckProcess {
  const { engine, execId, socket, checksTar, containerId, uid } = options;
  let resolveSetup: (outcome: SetupOutcome) => void = () => undefined;
  let resolveEnded: (end: StreamEnd) => void = () => undefined;
  const setup = new Promise<SetupOutcome>((resolve) => {
    resolveSetup = resolve;
  });
  const ended = new Promise<StreamEnd>((resolve) => {
    resolveEnded = resolve;
  });
  let isSetupSettled = false;
  let isEndedSettled = false;

  // Several socket events can report one end (a framing error destroys the socket, which then closes); the first
  // one decides, so each promise reports what actually happened first.
  const settleSetup = (outcome: SetupOutcome): void => {
    if (isSetupSettled) return;
    isSetupSettled = true;
    resolveSetup(outcome);
  };
  const settleEnded = (end: StreamEnd): void => {
    if (isEndedSettled) return;
    isEndedSettled = true;
    resolveEnded(end);
  };
  // The only place that settles `framing`: the demuxer ignores every later byte, so nothing more is read either.
  const onFramingError = (): void => {
    socket.destroy();
    settleEnded("framing");
  };
  const demuxer = new CheckStreamDemuxer({
    onSetup: (decided) => settleSetup(setupOutcomeOf(decided)),
    onFraming: onFramingError,
  });
  // An error, or a close with neither an end nor an error before it, settles whatever is still open, so `ended`
  // settles once the socket is gone. Broken before the checks tar was written whole, it is `stdin-failed`: a setup
  // that fails before `tar` ends the exec while the service may still be writing to its stdin.
  const onBrokenStream = (): void => {
    const reason = socket.writableFinished ? "socket-error" : "stdin-failed";
    settleSetup({ kind: "not-started", reason });
    settleEnded("socket-error");
  };

  socket.on("data", (chunk: Buffer) => demuxer.push(chunk));
  // An end inside a frame is reported through onFraming, so only a clean end settles `eof` here.
  socket.on("end", () => {
    if (demuxer.end() === "eof") settleEnded("eof");
  });
  socket.on("error", onBrokenStream);
  socket.on("close", onBrokenStream);
  socket.end(checksTar);

  // Never rejects: each Docker call awaited here is inside a try whose catch returns a result, and the two waits
  // await `waitForExecExit`, which only resolves. Only the observer's exit 0 is `clean`: a process of the slot uid
  // can, in principle, alter the cleanup (ADR-0002 item 12, residual 8).
  const runTerminate = async (options: TerminateOptions): Promise<CleanupResult> => {
    socket.destroy();
    let cleanupExecId: string;
    try {
      cleanupExecId = await engine.createExec(containerId, checkCleanupExecCreateBody(uid));
    } catch (error: unknown) {
      return { step: "cleanup", exitCode: null, ...dockerFailure("create", error) };
    }
    try {
      await engine.startDetachedExec(cleanupExecId);
    } catch (error: unknown) {
      return { step: "cleanup", exitCode: null, ...dockerFailure("start", error) };
    }
    if (!options.wait) return CLEANUP_STARTED;
    const cleanupEnd = await waitForExecExit(engine, cleanupExecId, CHECK_CLEANUP_TIMEOUT_MS);
    if (cleanupEnd.kind !== "exited" || cleanupEnd.exitCode !== 0)
      return cleanupResultOf(cleanupEnd);
    let observeExecId: string;
    try {
      observeExecId = await engine.createExec(containerId, slotObserveExecCreateBody(uid));
    } catch (error: unknown) {
      return { step: "observe", exitCode: null, ...dockerFailure("create", error) };
    }
    try {
      await engine.startDetachedExec(observeExecId);
    } catch (error: unknown) {
      return { step: "observe", exitCode: null, ...dockerFailure("start", error) };
    }
    return observeResultOf(await waitForExecExit(engine, observeExecId, SLOT_OBSERVE_TIMEOUT_MS));
  };
  let terminating: Promise<CleanupResult> | undefined;

  return {
    setup,
    ended,
    stdout: () => demuxer.stdout(),
    exitStatus: async (): Promise<ExitStatus> => {
      try {
        const exec = await engine.inspectExec(execId);
        if (exec.Running) return "running";
        if (exec.ExitCode === null) throw new DockerResponseShapeError("inspect exec", "ExitCode");
        return exec.ExitCode;
      } catch (error: unknown) {
        if (error instanceof DockerApiError && error.statusCode === NOT_FOUND) return "gone";
        throw error;
      }
    },
    isContainerRunning: async (): Promise<boolean> => {
      const container = await engine.inspectContainer(containerId);
      return container !== null && container.State.Running;
    },
    terminate: (options: TerminateOptions): Promise<CleanupResult> => {
      if (terminating !== undefined) return terminating;
      terminating = runTerminate(options);
      return terminating;
    },
  };
}
