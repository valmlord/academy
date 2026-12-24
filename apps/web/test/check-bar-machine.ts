import { vi } from "vitest";
import {
  CheckBarMachine,
  type CheckBarPhase,
  type CheckBarStatus,
  type CheckBarView,
  RECONNECT_DELAY_MS,
  type RetryReadOutcome,
  STREAM_CONFIRM_MS,
} from "@/lib/check-bar/machine";
import type {
  CheckStreamConnection,
  CheckStreamEvent,
  CheckStreamHandlers,
} from "@/lib/check-bar/protocol";
import type { CheckStateResult } from "@/lib/check-run/reads";
import type { StartCheckResult } from "@/lib/check-run/start-entry";
import type {
  AttemptCheckView,
  CheckStateView,
  CheckView,
  ResultView,
} from "@/lib/progress/check-state";
import { Deferred, settle } from "@/test/terminal-machine";

// U-cb support: a fake stream opener whose handlers the test fires by hand, server actions whose
// answers the test gives one call at a time, and check-state fixtures. Timers are vitest's fake
// timers; the clock reads the faked `Date`.

export { settle } from "@/test/terminal-machine";

export const T1 = new Date("2026-12-07T10:00:00Z");
export const T2 = new Date("2026-12-07T10:00:05Z");

/** A stream connection; its handlers fire only when the test calls them, also after `close()`. */
export class FakeStream implements CheckStreamConnection {
  closeCalls = 0;
  readonly attemptId: string;
  readonly #handlers: CheckStreamHandlers;

  constructor(attemptId: string, handlers: CheckStreamHandlers) {
    this.attemptId = attemptId;
    this.#handlers = handlers;
  }

  close(): void {
    this.closeCalls += 1;
  }

  open(): void {
    this.#handlers.onOpen();
  }

  event(event: CheckStreamEvent): void {
    this.#handlers.onEvent(event);
  }

  serverClose(): void {
    this.#handlers.onClose({ kind: "ended" });
  }

  fail(): void {
    this.#handlers.onClose({ kind: "network" });
  }

  refuse(status: number): void {
    this.#handlers.onClose({ kind: "refused", status });
  }
}

/**
 * Set by a test to act inside the machine's callbacks; `onStatus` and `isNothingToRun` run after
 * the harness records, and `isNothingToRun` answers false while null.
 */
export interface CallbackHooks {
  onStatus: ((status: CheckBarStatus) => void) | null;
  onView: ((view: CheckBarView) => void) | null;
  isNothingToRun: ((state: CheckStateView) => boolean) | null;
}

export interface Harness {
  machine: CheckBarMachine;
  reconnectAttempts: number;
  streams: FakeStream[];
  reads: Deferred<CheckStateResult>[];
  starts: Deferred<StartCheckResult>[];
  statuses: CheckBarStatus[];
  /** The machine's `view.phase` read inside each `onStatus` call. */
  statusPhases: CheckBarPhase[];
  sessionExpired: ReturnType<typeof vi.fn>;
  startUnauthenticated: ReturnType<typeof vi.fn>;
  /** The states the machine passed to `isNothingToRun`, in order. */
  nothingToRunCalls: CheckStateView[];
  retryOutcomes: RetryReadOutcome[];
  hooks: CallbackHooks;
  view(): CheckBarView;
  lastStream(): FakeStream;
}

/** 3, not the page's default 5, so a hard-coded 5 goes red. */
export function harness({ reconnectAttempts = 3 }: { reconnectAttempts?: number } = {}): Harness {
  const streams: FakeStream[] = [];
  const reads: Deferred<CheckStateResult>[] = [];
  const starts: Deferred<StartCheckResult>[] = [];
  const statuses: CheckBarStatus[] = [];
  const statusPhases: CheckBarPhase[] = [];
  const sessionExpired = vi.fn();
  const startUnauthenticated = vi.fn();
  const nothingToRunCalls: CheckStateView[] = [];
  const retryOutcomes: RetryReadOutcome[] = [];
  const hooks: CallbackHooks = { onStatus: null, onView: null, isNothingToRun: null };
  const next = <T>(queue: Deferred<T>[]): Promise<T> => {
    const deferred = new Deferred<T>();
    queue.push(deferred);
    return deferred.promise;
  };
  const machine: CheckBarMachine = new CheckBarMachine({
    actions: { readCheckState: () => next(reads), startCheck: () => next(starts) },
    openStream: (attemptId, handlers) => {
      const stream = new FakeStream(attemptId, handlers);
      streams.push(stream);
      return stream;
    },
    clock: {
      now: () => Date.now(),
      setTimer: (callback, ms) => {
        const id = setTimeout(callback, ms);
        return () => clearTimeout(id);
      },
    },
    reconnectAttempts,
    onStatus: (status) => {
      statuses.push(status);
      statusPhases.push(machine.view.phase);
      hooks.onStatus?.(status);
    },
    onView: (view) => hooks.onView?.(view),
    onSessionExpired: sessionExpired,
    onStartUnauthenticated: startUnauthenticated,
    isNothingToRun: (state) => {
      nothingToRunCalls.push(state);
      return hooks.isNothingToRun?.(state) ?? false;
    },
    onRetryOutcome: (outcome) => retryOutcomes.push(outcome),
  });
  return {
    machine,
    reconnectAttempts,
    streams,
    reads,
    starts,
    statuses,
    statusPhases,
    sessionExpired,
    startUnauthenticated,
    nothingToRunCalls,
    retryOutcomes,
    hooks,
    view: () => machine.view,
    lastStream: () => {
      const stream = streams.at(-1);
      if (stream === undefined) throw new Error("no stream opened yet");
      return stream;
    },
  };
}

export function nth<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`no item ${index}, only ${items.length}`);
  return item;
}

export function stateResult(state: CheckStateView): CheckStateResult {
  return { kind: "state", state };
}

/** The one counted check of `idleState`, never run. */
const OPEN_CHECK: CheckView = {
  checkId: "check",
  kind: "command",
  title: "Check",
  timeoutSec: null,
  isCounted: true,
  spendsTokens: false,
  maxSpendUsd: null,
  failedCount: 0,
  attemptLimit: null,
  mentorAfter: null,
  hasPassed: false,
  isClosed: false,
  isInNextRun: true,
  latestResult: null,
};

export function idleState(): CheckStateView {
  return {
    checks: [OPEN_CHECK],
    outcome: "in-progress",
    passedCount: 0,
    countedCount: 1,
    closedCount: 0,
    lastAttemptCount: 0,
    hasNextRun: true,
    runningAttemptId: null,
    latestFinishedAttempt: null,
    runningAttempt: null,
    latestAttemptRecordId: null,
  };
}

export function runningState(
  attemptId: string,
  { startedAt = T1, checks = [] }: { startedAt?: Date; checks?: AttemptCheckView[] } = {},
): CheckStateView {
  return {
    ...idleState(),
    runningAttemptId: attemptId,
    runningAttempt: {
      attemptId,
      status: "running",
      startedAt,
      finishedAt: null,
      includedCheckIds: checks.map((check) => check.checkId),
      checks,
    },
  };
}

/** `attemptId` finished; with `runningAttemptId`, that run is going, as an end read may see it. */
export function finishedState(
  attemptId: string,
  { runningAttemptId }: { runningAttemptId?: string } = {},
): CheckStateView {
  const finished = {
    attemptId,
    finishedAt: T2,
    includedCheckIds: [],
    errorCheckCount: 0,
  };
  const base = runningAttemptId === undefined ? idleState() : runningState(runningAttemptId);
  // The finished run is the newest record, as a real read gives.
  return { ...base, latestFinishedAttempt: finished, latestAttemptRecordId: attemptId };
}

export function queuedRow(checkId: string): AttemptCheckView {
  return { checkId, state: "queued", runningStartedAt: null, result: null };
}

export function passedResult(attemptId: string): ResultView {
  return {
    attemptId,
    status: "passed",
    isCounted: true,
    isFormatError: false,
    isBudgetExhausted: false,
    details: null,
    rawError: null,
    costUsd: null,
    finishedAt: T2,
  };
}

/** Mounts a load that finds `attemptId` going; opens nothing on its stream. */
export function toFollowing(h: Harness, attemptId = "a1"): void {
  h.machine.mount(stateResult(runningState(attemptId)));
}

/** The last stream answers, then stays open for the confirm window. */
export function confirm(h: Harness): void {
  h.lastStream().open();
  vi.advanceTimersByTime(STREAM_CONFIRM_MS);
}

export function drop(h: Harness): void {
  h.lastStream().serverClose();
}

/** The retry delay passes, then the try it opened fails without an answer. */
export function failTry(h: Harness): void {
  vi.advanceTimersByTime(RECONNECT_DELAY_MS);
  h.lastStream().fail();
}

/** Following, a held stream drops, then N tries fail: phase `stream-failed`. */
export function toGaveUp(h: Harness): void {
  toFollowing(h);
  confirm(h);
  drop(h);
  for (let attempt = 0; attempt < h.reconnectAttempts; attempt += 1) failTry(h);
}

/** Following, the first connection is answered 404: phase `stream-not-found`. */
export function toNotFound(h: Harness): void {
  toFollowing(h);
  h.lastStream().refuse(404);
}

/** Following, the run's end arrives and the end read fails: phase `end-unreadable`. */
export async function toEndUnreadable(h: Harness): Promise<void> {
  toFollowing(h);
  h.lastStream().open();
  h.lastStream().event({ type: "end", status: "passed", finishedAt: T2 });
  lastRead(h).resolve({ kind: "failed" });
  await settle();
}

export function lastRead(h: Harness): Deferred<CheckStateResult> {
  return nth(h.reads, h.reads.length - 1);
}
