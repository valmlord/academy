import type { CheckStateResult } from "../check-run/reads";
import type { StartCheckResult } from "../check-run/start-entry";
import type {
  AttemptCheckState,
  AttemptCheckView,
  AttemptView,
  CheckStateView,
} from "../progress/check-state";
import type { MachineClock } from "../terminal/machine";
import type {
  CheckStreamConnection,
  CheckStreamEvent,
  OpenCheckStream,
  StreamClose,
} from "./protocol";

// The lesson check bar's run state machine (checks.md F13: B3-B5, B7, B12-B17, B19; ADR-0007 R34-7,
// R34-8, and of R34-10 the reads after a 409 that starts following a run, after every confirmed
// reconnect and after every end). It builds no copy: the caller maps each status to its text and
// paces the texts.

export interface CheckBarActions {
  readCheckState(): Promise<CheckStateResult>;
  startCheck(): Promise<StartCheckResult>;
}

export type StreamFailureCause = "unreachable" | "too-many-streams";

export type CheckBarStatus =
  | { kind: "running" }
  | { kind: "reconnecting" }
  | { kind: "stream-failed"; cause: StreamFailureCause }
  | { kind: "stream-not-found" }
  | { kind: "start-failed" }
  | { kind: "start-refused"; reason: "no-check-in-next-run" | "environment-maintenance" }
  | { kind: "ended"; attemptId: string; state: CheckStateView }
  | { kind: "end-unreadable"; attemptId: string };

export type CheckBarPhase =
  | "idle"
  | "starting"
  | "following"
  | "reconnecting"
  | "ending"
  | "stream-failed"
  | "stream-not-found"
  | "end-unreadable"
  | "session-expired";

export interface CheckBarView {
  phase: CheckBarPhase;
  attemptId: string | null;
  runStartedAt: Date | null;
  state: CheckStateView | null;
  attemptChecks: readonly AttemptCheckView[];
  isStateUnreadable: boolean;
}

export interface CheckBarOptions {
  actions: CheckBarActions;
  openStream: OpenCheckStream;
  clock: MachineClock;
  /** `CHECK_STREAM_RECONNECT_ATTEMPTS` (N). */
  reconnectAttempts: number;
  onStatus(status: CheckBarStatus): void;
  onView(view: CheckBarView): void;
  onSessionExpired(): void;
}

// The server's retry (`STREAM_RETRY_MS`, lib/check-run/stream.ts, a server module), so the cycle
// has the length the server announces. The machine reconnects by itself because the stream is a
// fetch response, which stays closed once it closes; an EventSource would have reconnected on its
// own but reports no status.
export const RECONNECT_DELAY_MS = 2000;
// A try counts as a reconnect only once open this long: the server closes a stream right after its
// catch-up when the run is not live in its process or was dropped, so such a 200 ends inside the
// window and counts as a failed try rather than moving the line between summaries 1 and 2 at every
// retry.
export const STREAM_CONFIRM_MS = 2000;
// checks.md "Result stream connections": a connection that has neither held nor failed 10 s after
// it started is failed, so a cycle always ends in one of its outcomes. Holding needs the stream
// open 2 s after its answer, so an answer later than 8 s cannot hold before the bound and keeps the
// timer.
export const STREAM_OUTCOME_MS = 10000;

// Both arms of the promise enter one continuation, so its first condition guards a rejection as it
// guards an answer.
type StartAnswer = StartCheckResult | { kind: "rejected" };
const START_REJECTED: StartAnswer = { kind: "rejected" };
type ReadAnswer = CheckStateResult | { kind: "rejected" };
const READ_REJECTED: ReadAnswer = { kind: "rejected" };

// checks.md offers the reconnect action after a failed cycle, after a 404 and after an end read
// that failed (B15, B34); after a 401 it does not (B35).
export const RECONNECT_PHASES: ReadonlySet<CheckBarPhase> = new Set<CheckBarPhase>([
  "stream-failed",
  "stream-not-found",
  "end-unreadable",
]);

type RowEvent = Exclude<CheckStreamEvent, { type: "end" }>;

const RANK_OF_STATE: Record<AttemptCheckState, number> = { queued: 0, running: 1, done: 2 };

interface ConnectionToken {
  readonly attemptId: string;
  connection: CheckStreamConnection | null;
  isLive: boolean;
  readonly openedAt: number;
}

type ReadPurpose = { kind: "attach" } | { kind: "end"; endedAttemptId: string };

interface IssuedRead {
  readonly seq: number;
  readonly purpose: ReadPurpose;
}

interface ReconnectCycle {
  failedTries: number;
}

/**
 * A read's row as the stream event of its rank; a row whose fields contradict its state is
 * queued.
 */
function rowEvent(row: AttemptCheckView): RowEvent {
  if (row.state === "running" && row.runningStartedAt !== null) {
    return { type: "running", checkId: row.checkId, startedAt: row.runningStartedAt };
  }
  if (row.state === "done" && row.result !== null) {
    return { type: "result", checkId: row.checkId, result: row.result };
  }
  return { type: "queued", checkId: row.checkId };
}

function rowOf(event: RowEvent, held: AttemptCheckView | undefined): AttemptCheckView {
  switch (event.type) {
    case "queued":
      return { checkId: event.checkId, state: "queued", runningStartedAt: null, result: null };
    case "running":
      return {
        checkId: event.checkId,
        state: "running",
        runningStartedAt: event.startedAt,
        result: null,
      };
    case "result":
      return {
        checkId: event.checkId,
        state: "done",
        runningStartedAt: held?.runningStartedAt ?? null,
        result: event.result,
      };
  }
}

export class CheckBarMachine {
  readonly #options: CheckBarOptions;
  #phase: CheckBarPhase = "idle";
  #attemptId: string | null = null;
  #runStartedAt: Date | null = null;
  #state: CheckStateView | null = null;
  #isStateUnreadable = false;
  readonly #rows = new Map<string, AttemptCheckView>();
  #view: CheckBarView;
  #isDisposed = false;
  #cycle: ReconnectCycle | null = null;
  #current: ConnectionToken | null = null;
  #cancelConfirm: (() => void) | null = null;
  #cancelRetry: (() => void) | null = null;
  #cancelOutcome: (() => void) | null = null;
  #readSeq = 0;

  constructor(options: CheckBarOptions) {
    this.#options = options;
    this.#view = this.#buildView();
  }

  get view(): CheckBarView {
    return this.#view;
  }

  mount(initial: CheckStateResult): void {
    switch (initial.kind) {
      case "state": {
        this.#state = initial.state;
        const runningAttemptId = initial.state.runningAttemptId;
        if (runningAttemptId !== null) {
          this.#follow(runningAttemptId, initial.state);
          return;
        }
        this.#publish(null);
        return;
      }
      case "failed":
        this.#isStateUnreadable = true;
        this.#publish(null);
        return;
      case "unauthenticated":
        this.#expire();
        return;
    }
  }

  start(): void {
    if (this.#isDisposed || this.#phase !== "idle") return;
    this.#phase = "starting";
    this.#options.actions.startCheck().then(
      (answer) => this.#onStartAnswer(answer),
      () => this.#onStartAnswer(START_REJECTED),
    );
    this.#publish(null);
  }

  attach(attemptId: string): void {
    // An attach that arrives while the end read is pending comes from an action answered before
    // that read, so dispatched and computed before it (actions are answered in dispatch order); the
    // read reports the run it names as running, or as finished (it or a run that finished after
    // it).
    if (this.#isDisposed || this.#phase === "session-expired" || this.#phase === "ending") return;
    const isFollowing = this.#phase === "following" || this.#phase === "reconnecting";
    if (isFollowing && this.#attemptId === attemptId) return;
    this.#follow(attemptId, null);
  }

  reconnect(): void {
    if (this.#isDisposed || !RECONNECT_PHASES.has(this.#phase) || this.#attemptId === null) return;
    const attemptId = this.#attemptId;
    this.#cycle = { failedTries: 0 };
    this.#phase = "reconnecting";
    this.#publish({ kind: "reconnecting" });
    this.#open(attemptId);
  }

  dispose(): void {
    this.#endConnection();
    this.#isDisposed = true;
  }

  #onStartAnswer(answer: StartAnswer): void {
    // The session can expire while a start is pending (attach, then a stream 401), so an
    // unauthenticated answer arriving after that must not report the expiry a second time.
    if (this.#isDisposed || this.#phase === "session-expired") return;
    if (answer.kind === "unauthenticated") {
      this.#expire();
      return;
    }
    if (this.#phase === "starting") {
      switch (answer.kind) {
        case "started":
          this.#follow(answer.attemptId, null);
          return;
        case "check-running":
          this.#follow(answer.runningAttemptId, null);
          return;
        case "refused":
          this.#phase = "idle";
          this.#publish({ kind: "start-refused", reason: answer.reason });
          return;
        case "start-failed":
          this.#phase = "idle";
          this.#publish(
            answer.reason === "environment-maintenance"
              ? { kind: "start-refused", reason: answer.reason }
              : { kind: "start-failed" },
          );
          return;
        case "failed":
        case "rejected":
          this.#phase = "idle";
          this.#publish({ kind: "start-failed" });
          return;
      }
    }
    // Only attach moves the phase out of starting while a start is pending (F11 passthrough), so
    // this answer is about a start no longer waited for: a named run goes through attach, a lost
    // session still expires, and any other answer is dropped, since its start-table action would
    // set idle over the attached run's connection, reconnect cycle, pending end read or give-up.
    if (answer.kind === "started") this.attach(answer.attemptId);
    else if (answer.kind === "check-running") this.attach(answer.runningAttemptId);
  }

  #follow(attemptId: string, state: CheckStateView | null): void {
    this.#endConnection();
    this.#cycle = null;
    if (this.#attemptId !== attemptId) {
      this.#rows.clear();
      this.#runStartedAt = null;
    }
    this.#attemptId = attemptId;
    this.#phase = "following";
    const runningAttempt = state?.runningAttempt ?? null;
    const isNamed = runningAttempt !== null && runningAttempt.attemptId === attemptId;
    if (runningAttempt !== null && isNamed) this.#takeRun(runningAttempt);
    this.#open(attemptId);
    if (!isNamed) this.#read({ kind: "attach" });
    this.#publish({ kind: "running" });
  }

  #takeRun(runningAttempt: AttemptView): void {
    this.#runStartedAt = runningAttempt.startedAt;
    this.#merge(runningAttempt.checks.map(rowEvent));
  }

  #open(attemptId: string): void {
    if (this.#isDisposed) return;
    const token: ConnectionToken = {
      attemptId,
      connection: null,
      isLive: true,
      openedAt: this.#options.clock.now(),
    };
    this.#current = token;
    this.#cancelOutcome = this.#options.clock.setTimer(
      () => this.#onNoOutcome(token),
      STREAM_OUTCOME_MS,
    );
    token.connection = this.#options.openStream(attemptId, {
      onOpen: () => this.#onOpen(token),
      onEvent: (event) => this.#onEvent(token, event),
      onClose: (close) => this.#onClose(token, close),
    });
  }

  #armRetry(attemptId: string): void {
    if (this.#isDisposed) return;
    this.#cancelRetry = this.#options.clock.setTimer(() => {
      this.#cancelRetry = null;
      this.#open(attemptId);
    }, RECONNECT_DELAY_MS);
  }

  #onOpen(token: ConnectionToken): void {
    if (token !== this.#current) return;
    const elapsed = this.#options.clock.now() - token.openedAt;
    if (elapsed <= STREAM_OUTCOME_MS - STREAM_CONFIRM_MS) {
      this.#cancelOutcome?.();
      this.#cancelOutcome = null;
    }
    // Only a try inside a reconnect cycle needs the window: outside a cycle the running status was
    // already emitted (by the follow or a confirmed try), so no confirm timer is armed there.
    if (this.#cycle === null) return;
    this.#cancelConfirm = this.#options.clock.setTimer(() => this.#onConfirm(), STREAM_CONFIRM_MS);
  }

  #onConfirm(): void {
    this.#cancelConfirm = null;
    this.#cycle = null;
    this.#phase = "following";
    this.#read({ kind: "attach" });
    this.#publish({ kind: "running" });
  }

  #onEvent(token: ConnectionToken, event: CheckStreamEvent): void {
    if (token !== this.#current) return;
    if (event.type !== "end") {
      if (this.#merge([event])) this.#publish(null);
      return;
    }
    this.#endConnection();
    this.#cycle = null;
    this.#phase = "ending";
    this.#read({ kind: "end", endedAttemptId: token.attemptId });
    this.#publish(null);
  }

  #onClose(token: ConnectionToken, close: StreamClose): void {
    if (token !== this.#current) return;
    token.isLive = false;
    if (close.kind === "refused" && close.status === 401) {
      this.#expire();
      return;
    }
    if (close.kind === "refused" && close.status === 404) {
      // The route answers 404 alike for an unknown, foreign or other-lesson attempt (R34-16), so an
      // automatic retry within the seconds of a cycle cannot succeed; the learner's reconnect can,
      // once the course is readable again (checks.md B15).
      this.#endConnection();
      this.#cycle = null;
      this.#phase = "stream-not-found";
      this.#publish({ kind: "stream-not-found" });
      return;
    }
    const isTooMany = close.kind === "refused" && close.status === 429;
    this.#onFailedConnection(token, isTooMany ? "too-many-streams" : "unreachable");
  }

  #onNoOutcome(token: ConnectionToken): void {
    this.#cancelOutcome = null;
    this.#onFailedConnection(token, "unreachable");
  }

  #onFailedConnection(token: ConnectionToken, cause: StreamFailureCause): void {
    this.#endConnection();
    const cycle = this.#cycle;
    if (cycle === null) {
      this.#cycle = { failedTries: 0 };
      this.#phase = "reconnecting";
      this.#publish({ kind: "reconnecting" });
      this.#armRetry(token.attemptId);
      return;
    }
    if (cycle.failedTries + 1 < this.#options.reconnectAttempts) {
      cycle.failedTries += 1;
      this.#armRetry(token.attemptId);
      return;
    }
    this.#cycle = null;
    this.#phase = "stream-failed";
    this.#publish({ kind: "stream-failed", cause });
  }

  // Every row that ends a connection comes here, so no timer outlives the connection it was armed
  // for; the one row that ends a cycle without ending a connection (a confirmed try) runs from its
  // own timer, with no retry timer armed.
  #endConnection(): void {
    const token = this.#current;
    if (token !== null && token.isLive) {
      token.isLive = false;
      token.connection?.close();
    }
    this.#current = null;
    this.#cancelConfirm?.();
    this.#cancelConfirm = null;
    this.#cancelRetry?.();
    this.#cancelRetry = null;
    this.#cancelOutcome?.();
    this.#cancelOutcome = null;
  }

  /** Applies each event above the held rank of its check; true when a row changed. */
  #merge(events: readonly RowEvent[]): boolean {
    let isChanged = false;
    for (const event of events) {
      const held = this.#rows.get(event.checkId);
      const row = rowOf(event, held);
      // Every connection resends the run's whole projection from its start, and a read can be
      // computed before events already received, so a state at or below the one held is repeated or
      // old and changes nothing.
      const heldRank = held === undefined ? -1 : RANK_OF_STATE[held.state];
      if (RANK_OF_STATE[row.state] <= heldRank) continue;
      this.#rows.set(event.checkId, row);
      isChanged = true;
    }
    return isChanged;
  }

  #read(purpose: ReadPurpose): void {
    this.#readSeq += 1;
    const read: IssuedRead = { seq: this.#readSeq, purpose };
    this.#options.actions.readCheckState().then(
      (answer) => this.#onReadAnswer(read, answer),
      () => this.#onReadAnswer(read, READ_REJECTED),
    );
  }

  #onReadAnswer(read: IssuedRead, answer: ReadAnswer): void {
    if (this.#isDisposed || this.#phase === "session-expired") return;
    // An unauthenticated answer carries no state for a newer read to replace; it reports the
    // session. If the session was renewed in between (sign-in in another tab), the cost is a
    // needless expiry: the machine ends its stream and timers, ignores every later input and
    // reports the expiry once.
    if (answer.kind === "unauthenticated") {
      this.#expire();
      return;
    }
    // Reads are answered in dispatch order, so an older answer arrives while a newer read is
    // pending. That read was issued at the latest change or renewal of purpose (follow, confirmed
    // reconnect, end) and computed later: if it answers a state, that state is at least as new.
    if (read.seq !== this.#readSeq) return;
    const wasUnreadable = this.#isStateUnreadable;
    if (answer.kind === "state") {
      this.#state = answer.state;
      this.#isStateUnreadable = false;
    } else {
      this.#isStateUnreadable = true;
    }
    if (read.purpose.kind === "end") {
      this.#onEndRead(read.purpose.endedAttemptId, answer);
      return;
    }
    if (answer.kind === "state") {
      const runningAttempt = answer.state.runningAttempt;
      if (runningAttempt !== null && runningAttempt.attemptId === this.#attemptId) {
        this.#takeRun(runningAttempt);
      }
    } else if (wasUnreadable) {
      return;
    }
    this.#publish(null);
  }

  #onEndRead(
    endedAttemptId: string,
    answer: Exclude<ReadAnswer, { kind: "unauthenticated" }>,
  ): void {
    if (answer.kind === "state" && answer.state.latestFinishedAttempt !== null) {
      const state = answer.state;
      this.#attemptId = null;
      this.#rows.clear();
      this.#runStartedAt = null;
      this.#phase = "idle";
      this.#publish({ kind: "ended", attemptId: endedAttemptId, state });
      if (this.#isDisposed) return;
      if (state.runningAttemptId !== null) this.#follow(state.runningAttemptId, state);
      return;
    }
    // The run stays the followed run: checks.md B34 keeps the rows as the stream left them, and the
    // reconnect action needs its id to open its stream again.
    this.#phase = "end-unreadable";
    this.#publish({ kind: "end-unreadable", attemptId: endedAttemptId });
  }

  #expire(): void {
    this.#endConnection();
    this.#cycle = null;
    this.#phase = "session-expired";
    const view = this.#buildView();
    this.#view = view;
    this.#options.onView(view);
    if (this.#isDisposed) return;
    this.#options.onSessionExpired();
  }

  #publish(status: CheckBarStatus | null): void {
    const view = this.#buildView();
    this.#view = view;
    this.#options.onView(view);
    // A callback can dispose the machine synchronously (a page that unmounts inside it), so every
    // step that still acts after a callback checks dispose first. The caller defers every method
    // call made from a callback; the re-checks cover an unmount flushed synchronously.
    if (status === null || this.#isDisposed) return;
    this.#options.onStatus(status);
  }

  #buildView(): CheckBarView {
    return {
      phase: this.#phase,
      attemptId: this.#attemptId,
      runStartedAt: this.#runStartedAt,
      state: this.#state,
      attemptChecks: [...this.#rows.values()],
      isStateUnreadable: this.#isStateUnreadable,
    };
  }
}
