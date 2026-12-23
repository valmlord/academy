import { HIDDEN_DIR } from "@academy/lesson-schema/schema";
import { type ChecksItem, loadChecks } from "../course/checks.js";
import { MISSING } from "../course/files.js";
import type { CommandCheck } from "../course/lessons.js";
import { buildChecksTar } from "../docker/tar.js";
import { CheckNotStartedError, ChecksRefusedError } from "../errors.js";
import { type CheckSlot, type WorkspaceKey, workspaceId } from "../identity.js";
import type { KeyedMutex } from "../lock.js";
import { errorKindAndCode } from "../log-fields.js";
import type {
  CheckProcess,
  CheckStage,
  CheckStartSpec,
  CleanupResult,
  ContainerStart,
} from "../runtime.js";
import type { StartTrust } from "../start-records.js";
import { bugHuntChecksItems } from "./bug-hunt.js";
import {
  type CheckEndLine,
  type CheckLine,
  type CheckLogContext,
  type CheckPhase,
  type CheckRunLog,
  cleanupLogLine,
  type EndLogFields,
  endLogLevel,
  endLogLine,
  failureLogLine,
  lateStartLogLine,
  secondExecLogLine,
  setupExitReason,
} from "./lines.js";

// One check per `run()` call, from the slot to the end line (ADR-0010 item 14): a command check, a mentor run, or a
// hidden-task run, whose agent exec and verify exec run one after the other in the same slot (#39). Every check ends
// once, through `#finish`; whatever the run awaits at that moment answers later and is dropped.

/** ADR-0010 item 14: from the response start to `started`; for a hidden-task run, the agent exec's start only. */
export const CHECK_START_BOUND_MS = 60_000;
/**
 * ADR-0010 item 14: from the end of an exec's output to the end line or, after a hidden-task run's agent exec, to
 * the follow-up's choice; armed and cleared once per exec.
 */
export const CHECK_DECIDE_CAP_MS = 5_000;
/** The cleanup poll's period (docker/check-process.ts): at most 20 asks within the cap, never two in flight. */
export const CHECK_DECIDE_POLL_MS = 250;
/** ADR-0010 item 14: a line at least this often, for intermediaries and web's own read timeout. */
export const CHECK_KEEPALIVE_MS = 15_000;
/** ADR-0010 item 14: how often a running check moves the idle window. */
export const CHECK_ACTIVITY_MS = 30_000;

const SLOTS: readonly CheckSlot[] = [0, 1, 2, 3];
const MS_PER_SECOND = 1000;

export type TrustStopReason = "start-unrecorded" | "start-untrusted" | "cleanup" | "exec-start";

export interface SlotTrust {
  judgeStart(key: WorkspaceKey, start: ContainerStart): StartTrust;
  markUntrusted(key: WorkspaceKey, start: ContainerStart): void;
  stopUntrustedInHold(key: WorkspaceKey, reason: TrustStopReason): Promise<void>;
  stopIfStill(key: WorkspaceKey, start: ContainerStart, reason: TrustStopReason): Promise<void>;
}

export interface CheckRunnerOptions {
  startCheck: (spec: CheckStartSpec) => Promise<CheckProcess>;
  mutex: KeyedMutex;
  lockKey: (key: WorkspaceKey) => string;
  touch: (key: WorkspaceKey) => void;
  /**
   * `check` and `only` as on `CheckRunTarget.check` and `CheckRunTarget.checksOnly`; `except` is
   * `CheckFollowUp.secondChecksExcept` for a hidden-task run's verify exec and `null` for every other read.
   */
  readChecksTar: (
    lessonDir: string,
    check: CommandCheck,
    only: string | null,
    except: string | null,
  ) => Promise<Buffer>;
  instance: string;
  trust: SlotTrust;
}

/** What an exec of the run printed and how it exited; `stdout` as `CheckProcess.stdout()` keeps it. */
export interface ExecOutput {
  exitCode: number;
  stdout: string;
  truncated: boolean;
}

/** What a hidden-task run does after its agent exec ended with an exit: end with `output`, or run a second exec. */
export type FollowUpStep =
  | { kind: "end"; agent: string; output: ExecOutput }
  | { kind: "second"; agent: string; run: string; compose(second: ExecOutput): ExecOutput };

/**
 * The second half of a hidden-task run (#39). `afterFirst` gets every exit of the first exec and decides; `agent` is
 * the token the runner logs, `compose` builds the end line's output from the second exec's. The second exec's
 * checks tar is the lesson's whole `checks/` without the file `secondChecksExcept` names (lesson-relative).
 */
export interface CheckFollowUp {
  secondChecksExcept: string;
  afterFirst(first: ExecOutput): FollowUpStep;
}

export interface CheckRunTarget {
  key: WorkspaceKey;
  lessonDir: string;
  /**
   * A command check, the run line `mentorRun` built for a rubric check, or the agent exec's run line
   * `hiddenTaskTarget` built for a hidden-task check.
   */
  check: CommandCheck;
  /**
   * `true` for a mentor run and for a hidden-task run's agent exec: that exec then carries the agent key (ADR-0002
   * item 14 as amended by #37 and #39). A hidden-task run's verify exec never does.
   */
  withAgentKey: boolean;
  /**
   * `null` unpacks the lesson's whole `checks/`; a lesson-relative path (`checks/<file>`) unpacks that one file, which
   * is all a mentor run needs and all its tools can then see (#37), and all a hidden-task run's agent exec gets (#39).
   */
  checksOnly: string | null;
  /** `null` for a run of one exec; a hidden-task run's verify exec and its end (#39). */
  followUp: CheckFollowUp | null;
}

export interface CheckLineSink {
  write(line: CheckLine): void;
  end(): void;
  /** Called when the caller went away; may also fire after `end()`, which the runner ignores. */
  onClose(listener: () => void): void;
}

interface EndDetail {
  exit?: number | null;
  reason?: string | null;
  cause?: string | null;
  refusal?: string | null;
}

/** An exit's end line reads the process's stdout, or the output a hidden-task run's follow-up built. */
type EndOutcome = EndDetail &
  (
    | ({ end: "exit"; exit: number } & ({ process: CheckProcess } | { output: ExecOutput }))
    | { end: "not-started"; stage: CheckStage }
    | { end: "timeout-kill" | "no-result" | "container-ended" | "aborted" | "service-stop" }
  );

interface CheckRun {
  readonly target: CheckRunTarget;
  readonly sink: CheckLineSink;
  readonly log: CheckRunLog;
  readonly workspaceId: string;
  slot: CheckSlot | null;
  phase: CheckPhase;
  /** Of the exec started last; a hidden-task run resets it once its agent exec's cleanup reported clean. */
  isExecStartSent: boolean;
  /** Set in the same synchronous step as the `started` write; after it no `not-started` end is sent. */
  isStartedSent: boolean;
  start: ContainerStart | null;
  process: CheckProcess | null;
  end: EndLogFields | null;
  /** Every timer the run armed and not yet cleared, with the clear call its kind needs. */
  readonly timers: Map<NodeJS.Timeout, "timeout" | "interval">;
  startTimer: NodeJS.Timeout | null;
  readonly endSignal: Promise<void>;
  signalEnd: () => void;
  terminating: Promise<CleanupResult> | null;
}

const ENDED: unique symbol = Symbol("check ended");

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown };

function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  return promise.then(
    (value) => ({ ok: true, value }),
    (error: unknown) => ({ ok: false, error }),
  );
}

function endLineOf(outcome: EndOutcome): CheckEndLine | null {
  switch (outcome.end) {
    case "aborted":
      return null;
    case "exit": {
      if ("output" in outcome) {
        const { stdout, truncated } = outcome.output;
        return { t: "end", end: "exit", exitCode: outcome.exit, stdout, truncated };
      }
      const { text, truncated } = outcome.process.stdout();
      return { t: "end", end: "exit", exitCode: outcome.exit, stdout: text, truncated };
    }
    case "not-started":
      return { t: "end", end: "not-started", stage: outcome.stage };
    default:
      return { t: "end", end: outcome.end };
  }
}

function causeOf(error: unknown): string | null {
  return error === null || error === undefined ? null : errorKindAndCode(error);
}

/** What the deciding phase ends with, once the exec's status and the container's state are known. */
function decision(
  status: number | "gone",
  isRunning: Settled<boolean>,
  process: CheckProcess,
): EndOutcome {
  if (typeof status === "number") {
    if (!isRunning.ok) {
      // The exit code is Docker's own record of how the grader ended; the inspect would only relabel it.
      return {
        end: "exit",
        exit: status,
        process,
        reason: "container-unknown",
        cause: causeOf(isRunning.error),
      };
    }
    return isRunning.value
      ? { end: "exit", exit: status, process }
      : { end: "container-ended", exit: status };
  }
  if (!isRunning.ok) {
    return { end: "no-result", reason: "exec-gone", cause: causeOf(isRunning.error) };
  }
  return { end: isRunning.value ? "no-result" : "container-ended", reason: "exec-gone" };
}

/**
 * A rejection that escaped `CheckRunner.run`: a runner defect. It names the slot the run held; that slot stays busy
 * only if the awaited terminate rejected, which the port forbids.
 */
export class CheckRunFailedError extends Error {
  readonly context: CheckLogContext;

  constructor(context: CheckLogContext, cause: unknown) {
    super("check run failed", { cause });
    this.name = "CheckRunFailedError";
    this.context = context;
  }
}

export class CheckRunner {
  readonly #options: CheckRunnerOptions;
  /** Per workspace id, the run holding each slot; an entry exists only while one of its slots is held. */
  readonly #slots = new Map<string, (CheckRun | null)[]>();
  /**
   * Set by `stopAll`, never cleared. Every later run ends `service-stop`, which is what makes a shutdown's
   * `wait: false` cleanups safe: no run can take a slot whose cleanup was not awaited.
   */
  #closed = false;

  constructor(options: CheckRunnerOptions) {
    this.#options = options;
  }

  /**
   * Resolves once the check's slot is released and the stop that release owes, if any, has settled (at once when no
   * slot was free or the runner is closed). Built never to reject; a defect that escapes anyway rejects with
   * `CheckRunFailedError`, which names the run and the slot it held, if any.
   */
  async run(target: CheckRunTarget, sink: CheckLineSink, log: CheckRunLog): Promise<void> {
    const run = this.#open(target, sink, log);
    try {
      await this.#run(run);
    } catch (error: unknown) {
      throw new CheckRunFailedError(this.#context(run), error);
    }
  }

  async #run(run: CheckRun): Promise<void> {
    if (this.#closed) {
      this.#finish(run, { end: "service-stop", reason: "shutdown" });
      return;
    }
    // Choosing the lowest free slot and recording the run in it is one synchronous step: with an await between
    // them, two runs of one tick would read the same free slot and run under one uid. A refused run returns here,
    // before the `try`, so it never reaches `#releaseSlot` and cannot free a slot another run holds.
    run.slot = this.#takeSlot(run);
    if (run.slot === null) {
      this.#finish(run, { end: "not-started", stage: "exec-create", reason: "no-free-slot" });
      return;
    }
    let isUntrusted = false;
    try {
      await this.#steps(run, run.slot);
    } catch (error: unknown) {
      this.#failed(run, error);
    } finally {
      // The one release point: after the terminate of the exec that ran last resolved, or with no process once the
      // awaited read, lock task or startCheck settled, so the next check of this slot never runs beside this one's
      // grader. The mark is set in the same synchronous step, before the release, so no run can take this slot while
      // a start this run found untrusted still reads as trusted.
      const cleanup = run.terminating === null ? null : await settle(run.terminating);
      isUntrusted = this.#markAndRelease(run, cleanup);
    }
    if (!isUntrusted || this.#closed || run.start === null) return;
    // Decided before waiting on the lock, so `stopIfStill` re-reads after taking it. Not asked for once `stopAll` ran:
    // a shutdown waits for no stop, and the next service process has no record of this start.
    const reason = run.process === null ? "exec-start" : "cleanup";
    await this.#options.trust.stopIfStill(run.target.key, run.start, reason);
  }

  /** Rethrows a rejected terminate after the mark and keeps the slot busy then, as nobody knows what it left. */
  #markAndRelease(run: CheckRun, cleanup: Settled<CleanupResult> | null): boolean {
    const isClean = cleanup !== null && cleanup.ok && cleanup.value.kind === "clean";
    const isUntrusted = run.isExecStartSent && !isClean;
    if (isUntrusted && run.start !== null) {
      this.#options.trust.markUntrusted(run.target.key, run.start);
    }
    if (cleanup !== null && !cleanup.ok) throw cleanup.error;
    this.#releaseSlot(run);
    return isUntrusted;
  }

  /** `StopHooks`; synchronous, because it runs inside the stop's lock hold, where nothing may wait for the runner. */
  onStopping(id: string): void {
    for (const run of this.#slots.get(id) ?? []) {
      if (run !== null) this.#finish(run, { end: "service-stop", reason: "workspace-stop" });
    }
  }

  /** `StopHooks`: a `service-stop` line already sent cannot be withdrawn. */
  onStopRejected(_id: string): void {}

  /**
   * Service shutdown, before `closeAll` and `app.close()`. Never throws, as `#finish`, its only call, never does, so a
   * throw cannot skip `closeAll` and `app.close()`.
   */
  stopAll(): void {
    this.#closed = true;
    for (const table of this.#slots.values()) {
      for (const run of table) {
        if (run !== null) this.#finish(run, { end: "service-stop", reason: "shutdown" });
      }
    }
  }

  /** Read-only sorted copy for tests, as `KeyedMutex.size` is. */
  busySlots(id: string): CheckSlot[] {
    const table = this.#slots.get(id);
    return table === undefined ? [] : SLOTS.filter((slot) => table[slot] !== null);
  }

  #open(target: CheckRunTarget, sink: CheckLineSink, log: CheckRunLog): CheckRun {
    let signalEnd = (): void => undefined;
    const endSignal = new Promise<void>((resolve) => {
      signalEnd = resolve;
    });
    return {
      target,
      sink,
      log,
      workspaceId: workspaceId(this.#options.instance, target.key),
      slot: null,
      phase: "slot",
      isExecStartSent: false,
      isStartedSent: false,
      start: null,
      process: null,
      end: null,
      timers: new Map(),
      startTimer: null,
      endSignal,
      signalEnd,
      terminating: null,
    };
  }

  #takeSlot(run: CheckRun): CheckSlot | null {
    let table = this.#slots.get(run.workspaceId);
    if (table === undefined) {
      table = SLOTS.map(() => null);
      this.#slots.set(run.workspaceId, table);
    }
    for (const slot of SLOTS) {
      if (table[slot] !== null) continue;
      table[slot] = run;
      return slot;
    }
    return null;
  }

  #releaseSlot(run: CheckRun): void {
    const table = this.#slots.get(run.workspaceId);
    if (table === undefined || run.slot === null || table[run.slot] !== run) return;
    table[run.slot] = null;
    if (table.every((entry) => entry === null)) this.#slots.delete(run.workspaceId);
  }

  async #steps(run: CheckRun, slot: CheckSlot): Promise<void> {
    const { readChecksTar } = this.#options;
    const { lessonDir, check, followUp } = run.target;
    // All arms come before the first await, so no end can precede them and `#finish` clears each one.
    this.#touch(run);
    run.sink.write({ t: "keepalive" });
    run.startTimer = this.#after(run, CHECK_START_BOUND_MS, () =>
      this.#finish(run, {
        end: "not-started",
        stage: this.#boundStage(run),
        reason: "start-bound",
      }),
    );
    this.#every(run, CHECK_KEEPALIVE_MS, () => run.sink.write({ t: "keepalive" }));
    this.#every(run, CHECK_ACTIVITY_MS, () => this.#touch(run));
    run.sink.onClose(() => this.#finish(run, { end: "aborted", reason: "caller-close" }));

    // Not raced against the end: the slot stays held until the read settles. A hidden-task run reads its verify
    // exec's tar here too, before its agent exec starts, so nothing the agent exec does can change what verify gets.
    run.phase = "reading";
    const firstTar = await settle(readChecksTar(lessonDir, check, run.target.checksOnly, null));
    if (!firstTar.ok) {
      this.#finish(run, checksMissing(firstTar.error));
      return;
    }
    let secondTar: Buffer | null = null;
    if (followUp !== null) {
      const read = await settle(readChecksTar(lessonDir, check, null, followUp.secondChecksExcept));
      if (!read.ok) {
        this.#finish(run, checksMissing(read.error));
        return;
      }
      secondTar = read.value;
    }
    if (run.end !== null) return;

    const first = await this.#startExec(run, slot, {
      run: check.run,
      checksTar: firstTar.value,
      withAgentKey: run.target.withAgentKey,
    });
    if (first === null) return;

    this.#clear(run, run.startTimer);
    run.sink.write({ t: "started" });
    run.isStartedSent = true;
    this.#touch(run);
    run.phase = "running";
    // The one check timer: for a hidden-task run it covers the agent exec, the switch and the verify exec.
    this.#after(run, check.timeoutSec * MS_PER_SECOND, () =>
      this.#finish(run, { end: "timeout-kill" }),
    );
    const outcome = await this.#execEnd(run, first);
    if (outcome === ENDED) return;
    if (followUp === null || secondTar === null || outcome.end !== "exit") {
      this.#finish(run, outcome);
      return;
    }

    // Read now, before any terminate destroys the attach socket.
    const { text, truncated } = first.stdout();
    const step = followUp.afterFirst({ exitCode: outcome.exit, stdout: text, truncated });
    run.log.info(secondExecLogLine(this.#context(run), outcome.exit, step.agent, truncated));
    const detail = { reason: outcome.reason ?? null, cause: outcome.cause ?? null };
    if (step.kind === "end") {
      this.#finish(run, { end: "exit", exit: outcome.exit, output: step.output, ...detail });
      return;
    }

    // The switch: the agent exec's own cleanup, through `#terminateOnce` as at any end, so its cleanup line is
    // logged and `finally` reads its result if the run ends here.
    run.phase = "between";
    const terminating = this.#terminateOnce(run);
    const cleanup = terminating === null ? null : await this.#untilEnd(run, settle(terminating));
    if (cleanup === ENDED) return;
    if (cleanup === null || !cleanup.ok || cleanup.value.kind !== "clean") {
      // `finally` marks the start untrusted: `isExecStartSent` is still the agent exec's.
      this.#finish(run, { end: "no-result", reason: "between-cleanup" });
      return;
    }
    // One synchronous step: from here an end before the verify exec is adopted terminates nothing, as the agent
    // exec is cleaned up, and an end after it terminates the verify exec through `#adoptProcess`.
    run.terminating = null;
    run.process = null;
    run.isExecStartSent = false;

    // No start bound, no second `started` and no new timer: the check timer armed at `started` still runs.
    const second = await this.#startExec(run, slot, {
      run: step.run,
      checksTar: secondTar,
      withAgentKey: false,
    });
    if (second === null) return;
    run.phase = "running";
    const secondOutcome = await this.#execEnd(run, second);
    if (secondOutcome === ENDED) return;
    if (secondOutcome.end !== "exit") {
      this.#finish(run, secondOutcome);
      return;
    }
    const secondOut = second.stdout();
    this.#finish(run, {
      end: "exit",
      exit: secondOutcome.exit,
      output: step.compose({
        exitCode: secondOutcome.exit,
        stdout: secondOut.text,
        truncated: secondOut.truncated,
      }),
      reason: secondOutcome.reason ?? null,
      cause: secondOutcome.cause ?? null,
    });
  }

  /**
   * Takes the lock, starts one exec and awaits its setup. Resolves with the process once its setup printed the
   * marker, or `null` when the run ended on the way.
   */
  async #startExec(
    run: CheckRun,
    slot: CheckSlot,
    exec: { run: string; checksTar: Buffer; withAgentKey: boolean },
  ): Promise<CheckProcess | null> {
    const { startCheck, mutex, lockKey, trust } = this.#options;
    const { key } = run.target;
    // Not raced either: the run must see the process or the rejection before `finally` may release the slot. The
    // lock task waits only for startCheck and, after a refused start, for a stop that calls Docker directly; setup,
    // terminate and the stop after the release come after the task returned, because no task holding a workspace's
    // lock may wait for work that needs the same lock.
    run.phase = "lock-wait";
    let refusal: TrustStopReason | null = null;
    const started = await settle(
      mutex.run(lockKey(key), async () => {
        if (run.end !== null) return null;
        run.phase = "starting";
        const starting = await settle(
          startCheck({
            key,
            checksTar: exec.checksTar,
            run: exec.run,
            withAgentKey: exec.withAgentKey,
            slot,
            admit: (start) => {
              run.start = start;
              refusal = refusalOf(trust.judgeStart(key, start));
              return refusal === null;
            },
            beforeExecStart: () => {
              run.isExecStartSent = true;
            },
          }),
        );
        if (refusal === null) {
          if (starting.ok) return starting.value;
          throw starting.error;
        }
        // The end comes before the stop: the stop's hooks end every run of the workspace that has not ended with
        // `service-stop`.
        this.#finish(run, { end: "not-started", stage: "container-not-running", reason: refusal });
        if (!this.#closed) await trust.stopUntrustedInHold(key, refusal);
        return null;
      }),
    );
    if (!started.ok) {
      this.#startRejected(run, started.error);
      return null;
    }
    if (started.value === null) return null;
    const process = started.value;
    this.#adoptProcess(run, process);
    if (run.end !== null) return null;

    run.phase = "setup";
    const setup = await this.#untilEnd(run, process.setup);
    if (setup === ENDED) return null;
    if (setup.kind === "not-started") {
      run.phase = "setup-exit";
      const status = await this.#untilEnd(run, settle(process.exitStatus()));
      if (status === ENDED) return null;
      const { reason, exit } = setupExitReason(status.ok ? status.value : "rejected");
      const cause = status.ok ? null : causeOf(status.error);
      this.#finish(run, { end: "not-started", stage: "exec-start", exit, reason, cause });
      return null;
    }
    return process;
  }

  /**
   * Awaits a started exec's output end, then decides how it ended under its own decide cap. Resolves with that
   * outcome for the caller to end with or act on, or `ENDED` when the run ended on the way.
   */
  async #execEnd(run: CheckRun, process: CheckProcess): Promise<EndOutcome | typeof ENDED> {
    const ended = await this.#untilEnd(run, process.ended);
    if (ended === ENDED) return ENDED;
    if (ended !== "eof") {
      const reason = ended === "framing" ? "stream-framing" : "stream-socket-error";
      this.#finish(run, { end: "no-result", reason });
      return ENDED;
    }

    // The check timer stays armed: a grader that closed its output and runs past timeoutSec has run past its
    // limit, so whichever timer fires first ends the check.
    run.phase = "deciding";
    const cap = this.#after(run, CHECK_DECIDE_CAP_MS, () =>
      this.#finish(run, { end: "no-result", reason: "decide-cap" }),
    );
    const outcome = await this.#decide(run, process);
    if (outcome === ENDED) return ENDED;
    // An end that landed while the decision was handed back wins.
    if (run.end !== null) return ENDED;
    // Cleared before anything else: a hidden-task run's verify exec runs long after this exec's decision.
    this.#clear(run, cap);
    return outcome;
  }

  /**
   * How the exec ended, once its status and the container's state are known; `ENDED` when the run ended while it
   * asked. No retry after a rejection: one Docker call may take 30 s, longer than the cap.
   */
  async #decide(run: CheckRun, process: CheckProcess): Promise<EndOutcome | typeof ENDED> {
    for (;;) {
      const status = await this.#untilEnd(run, settle(process.exitStatus()));
      if (status === ENDED) return ENDED;
      if (!status.ok) {
        return { end: "no-result", reason: "exit-status-error", cause: causeOf(status.error) };
      }
      if (status.value === "running") {
        const waited = await this.#untilEnd(run, this.#sleep(run, CHECK_DECIDE_POLL_MS));
        if (waited === ENDED) return ENDED;
        continue;
      }
      const isRunning = await this.#untilEnd(run, settle(process.isContainerRunning()));
      if (isRunning === ENDED) return ENDED;
      return decision(status.value, isRunning, process);
    }
  }

  #startRejected(run: CheckRun, error: unknown): void {
    const isNotStarted = error instanceof CheckNotStartedError;
    if (run.end !== null) {
      // Docker may have started an exec that no CheckProcess will clean up.
      if (isNotStarted && error.stage === "exec-start") {
        run.log.warn(lateStartLogLine(this.#context(run), error));
      }
      return;
    }
    if (isNotStarted) {
      this.#finish(run, {
        end: "not-started",
        stage: error.stage,
        reason: error.reason,
        cause: causeOf(error.cause),
      });
      return;
    }
    // The port allows no other rejection; `exec-start` is the stage that does not rule out a started exec.
    this.#finish(run, {
      end: "not-started",
      stage: "exec-start",
      reason: "internal",
      cause: causeOf(error),
    });
  }

  /**
   * An unexpected throw inside `run()`: a runner defect. It ends `no-result` once `started` was written, whatever the
   * phase, and `not-started` before.
   */
  #failed(run: CheckRun, error: unknown): void {
    if (run.end !== null) {
      run.log.error(failureLogLine(this.#context(run), "run", error));
      return;
    }
    this.#finish(
      run,
      run.isStartedSent
        ? { end: "no-result", reason: "internal", cause: causeOf(error) }
        : { end: "not-started", stage: "exec-start", reason: "internal", cause: causeOf(error) },
    );
  }

  #adoptProcess(run: CheckRun, process: CheckProcess): void {
    run.process = process;
    if (run.end !== null) this.#terminateOnce(run);
  }

  /**
   * The wait mode is read here, at the call, because `#adoptProcess` calls this for a run that ended while its start
   * was in flight, possibly after `stopAll` returned, and a shutdown waits for no cleanup. Returns `run.terminating`
   * as it stands after the call: `null` when the run has no process.
   */
  #terminateOnce(run: CheckRun): Promise<CleanupResult> | null {
    if (run.terminating !== null || run.process === null) return run.terminating;
    const context = this.#context(run);
    run.terminating = run.process.terminate({ wait: !this.#closed });
    void run.terminating.then(
      (result) => {
        try {
          const line = cleanupLogLine(context, result);
          if (result.kind === "clean") run.log.info(line);
          else run.log.warn(line);
        } catch (error: unknown) {
          this.#reportFailure(run, "finish", error);
        }
      },
      (error: unknown) => {
        // The port never rejects. If it does, nobody knows whether the cleanup ran: `#markAndRelease` rethrows it
        // before `#releaseSlot`, so the slot stays busy.
        this.#reportFailure(run, "cleanup", error);
      },
    );
    return run.terminating;
  }

  /**
   * The only end of a check. The guard makes every later end a no-op; the timers are cleared before
   * anything is written, so no timer of the check outlives its end. It never throws, because it also runs from
   * timer and `close` callbacks, where a throw ends the process: each of the write, the sink's end, the log, the
   * touch and the terminate runs even when an earlier one threw, and the first throw is logged once.
   */
  #finish(run: CheckRun, given: EndOutcome): void {
    if (run.end !== null) return;
    const outcome = guardedOutcome(run, given);
    const fields: EndLogFields = {
      end: outcome.end,
      stage: outcome.end === "not-started" ? outcome.stage : null,
      exit: outcome.exit ?? null,
      reason: outcome.reason ?? null,
      cause: outcome.cause ?? null,
      refusal: outcome.refusal ?? null,
      phase: run.phase,
    };
    run.end = fields;
    for (const [handle, kind] of run.timers) {
      if (kind === "timeout") clearTimeout(handle);
      else clearInterval(handle);
    }
    run.timers.clear();
    run.signalEnd();

    const failures: unknown[] = [];
    const attempt = (call: () => void): void => {
      try {
        call();
      } catch (error: unknown) {
        failures.push(error);
      }
    };
    if (outcome.end !== "aborted") {
      // `stdout()` is read here, before terminate destroys the attach socket.
      attempt(() => {
        const line = endLineOf(outcome);
        if (line !== null) run.sink.write(line);
      });
      attempt(() => run.sink.end());
    }
    attempt(() => run.log[endLogLevel(fields)](endLogLine(this.#context(run), fields)));
    attempt(() => this.#touch(run));
    attempt(() => this.#terminateOnce(run));
    if (failures.length > 0) this.#reportFailure(run, "finish", failures[0]);
  }

  #reportFailure(run: CheckRun, where: "finish" | "cleanup", error: unknown): void {
    try {
      run.log.error(failureLogLine(this.#context(run), where, error));
    } catch {
      // The log itself threw and nothing is left to report through; a rethrow would end the process.
      return;
    }
  }

  /** Races an await against the end; an answer that comes after the end is dropped. */
  async #untilEnd<T>(run: CheckRun, promise: Promise<T>): Promise<T | typeof ENDED> {
    const value = await Promise.race([promise, run.endSignal.then((): typeof ENDED => ENDED)]);
    return run.end === null ? value : ENDED;
  }

  /** A start bound during startCheck reports `exec-start` once Docker may have started the exec. */
  #boundStage(run: CheckRun): CheckStage {
    return run.isExecStartSent || run.process !== null ? "exec-start" : "exec-create";
  }

  #touch(run: CheckRun): void {
    this.#options.touch(run.target.key);
  }

  #context(run: CheckRun): CheckLogContext {
    return { workspaceId: run.workspaceId, slot: run.slot, checkId: run.target.check.id };
  }

  #after(run: CheckRun, ms: number, callback: () => void): NodeJS.Timeout {
    const handle = setTimeout(() => {
      run.timers.delete(handle);
      callback();
    }, ms);
    run.timers.set(handle, "timeout");
    return handle;
  }

  /** A throw from the tick would escape a timer callback and end the process, so it ends the check instead. */
  #every(run: CheckRun, ms: number, tick: () => void): void {
    const handle = setInterval(() => {
      try {
        tick();
      } catch (error: unknown) {
        this.#failed(run, error);
      }
    }, ms);
    run.timers.set(handle, "interval");
  }

  #sleep(run: CheckRun, ms: number): Promise<void> {
    return new Promise((resolve) => {
      this.#after(run, ms, resolve);
    });
  }

  #clear(run: CheckRun, handle: NodeJS.Timeout | null): void {
    if (handle === null) return;
    clearTimeout(handle);
    run.timers.delete(handle);
  }
}

/**
 * The two end rules a run with a second exec adds (#39), applied before anything of the end is written. An exit read
 * from a process is never the end of a run with a follow-up: the line would carry an exec's raw stdout, where only
 * the follow-up's output may stand; `#steps` never passes one, so this keeps that true against a later change. And
 * once `started` was written, an exec start that failed ends the run as `container-ended` or `no-result`, never
 * `not-started`.
 */
function guardedOutcome(run: CheckRun, outcome: EndOutcome): EndOutcome {
  if (outcome.end === "exit" && "process" in outcome && run.target.followUp !== null) {
    return { end: "no-result", reason: "internal" };
  }
  if (!run.isStartedSent || outcome.end !== "not-started") return outcome;
  if (outcome.stage === "container-not-running") {
    return { end: "container-ended", reason: outcome.reason ?? null };
  }
  return {
    end: "no-result",
    reason: outcome.reason ?? "second-start",
    cause: outcome.cause ?? null,
  };
}

function refusalOf(trust: StartTrust): TrustStopReason | null {
  if (trust === "trusted") return null;
  return trust === "untrusted" ? "start-untrusted" : "start-unrecorded";
}

function checksMissing(error: unknown): EndOutcome {
  if (error instanceof ChecksRefusedError) {
    return {
      end: "not-started",
      stage: "checks-missing",
      reason: "checks-refused",
      refusal: error.reason,
    };
  }
  return {
    end: "not-started",
    stage: "checks-missing",
    reason: "checks-read",
    cause: causeOf(error),
  };
}

/**
 * The tar the setup unpacks into the slot's checks dir. A bug-hunt check gets the platform grader and its key. Any
 * other check gets the lesson's `checks/`: the one file `only` names (lesson-relative, as `rubricChecks` and
 * `hiddenTaskChecks` give it) with its parent directories when `only` is not `null`; else all of it but the one file
 * `except` names, whose parent directories stay. The whole directory is still walked and checked, so a refusal
 * anywhere in it refuses this read too. The route sets `only` only for a rubric check and a hidden-task run's agent
 * exec, and the runner sets `except` only for a hidden-task run's verify exec, never for a bug-hunt check.
 */
export function checksTarReader(
  courseRoot: string,
): (
  lessonDir: string,
  check: CommandCheck,
  only: string | null,
  except: string | null,
) => Promise<Buffer> {
  return async (lessonDir, check, only, except) => {
    if (check.bugHunt !== undefined) {
      return buildChecksTar(
        await bugHuntChecksItems(courseRoot, lessonDir, check.bugHunt),
        new Date(),
      );
    }
    const items = await loadChecks(courseRoot, lessonDir);
    if (only !== null) return buildChecksTar(onlyItem(items, lessonDir, only), new Date());
    return buildChecksTar(
      except === null ? items : exceptItem(items, lessonDir, except),
      new Date(),
    );
  };
}

const CHECKS_PREFIX = `${HIDDEN_DIR}/`;

/** The file item a lesson-relative path names, or `ChecksRefusedError` `missing` when it names no file of `checks/`. */
function fileItem(items: readonly ChecksItem[], lessonDir: string, path: string): ChecksItem {
  // `ChecksItem.rel` is relative to the checks directory, the path to the lesson directory.
  const rel = path.startsWith(CHECKS_PREFIX) ? path.slice(CHECKS_PREFIX.length) : null;
  const file = items.find((item) => item.kind === "file" && item.rel === rel);
  if (file === undefined) throw new ChecksRefusedError(`${lessonDir}/${path}`, MISSING);
  return file;
}

/**
 * Refuses `missing` when `only` names no file of `checks/`: an empty tar would start a mentor with no rubric, which
 * would then grade from the prompt alone.
 */
function onlyItem(items: readonly ChecksItem[], lessonDir: string, only: string): ChecksItem[] {
  const file = fileItem(items, lessonDir, only);
  const parents = items.filter(
    (item) => item.kind === "directory" && file.rel.startsWith(`${item.rel}/`),
  );
  return [...parents, file];
}

/**
 * Refuses `missing` when `except` names no file of `checks/`: a path that left nothing out would hand the verify exec
 * the task file it must not get.
 */
function exceptItem(items: readonly ChecksItem[], lessonDir: string, except: string): ChecksItem[] {
  const file = fileItem(items, lessonDir, except);
  return items.filter((item) => item !== file);
}
