import type { CheckStateResult } from "../check-run/reads";
import type { StartCheckResult } from "../check-run/start-entry";
import type {
  AttemptCheckState,
  AttemptCheckView,
  AttemptView,
  CheckStateView,
  LatestFinishedAttemptView,
} from "../progress/check-state";
import type { MachineClock } from "../terminal/machine";
import type {
  CheckStreamConnection,
  CheckStreamEvent,
  OpenCheckStream,
  StreamClose,
} from "./protocol";

// The lesson check bar's run state machine (checks.md F13: B3-B5, B7-B17, B19, B34, B35, and
// B29-B31 for the reads it issues; ADR-0007 R34-7, R34-8, R34-10, R34-11). It builds no copy: the
// caller maps each status to its text and paces the texts.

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
  | { kind: "start-refused"; reason: "environment-maintenance" }
  // The machine always sets `reread`; it is optional only so that a literal without it still
  // type-checks.
  | { kind: "start-refused"; reason: "no-check-in-next-run"; reread?: RefusalReread }
  // `isReannounce` only on an end found by a visibility, retry or attach read answered in a
  // `VISIBILITY_READ_PHASES` phase: such an end is B9 or B10, or one that B29 shows "as B9", and
  // checks.md Live regions sets the text of B9 or B10 again even when the line already holds it.
  | { kind: "ended"; attemptId: string; state: CheckStateView; isReannounce?: true }
  // An end the restore read found (a page restored from the client router cache, #419): not
  // re-announced. The line becomes what a load with that read renders, so a new non-empty text is
  // still announced.
  | { kind: "restored"; state: CheckStateView }
  | { kind: "end-unreadable"; attemptId: string };

/**
 * The check-state read that answers a press refused with nothing left to run (checks.md B31).
 * `state` is a read that shows neither a run going nor nothing to run, or one the nothing-to-run
 * rule could not judge.
 */
export type RefusalReread =
  | { kind: "nothing-to-run"; state: CheckStateView }
  | { kind: "state"; state: CheckStateView }
  | { kind: "failed" };

/**
 * What the answer to `retryRead()` did: `loaded` left B28 (B29), `failed` left the page in it
 * (B30), `unauthenticated` was a 401 (B35), which expires the session unless an earlier 401 did,
 * and `dropped` changed nothing, because the session had expired or another read had left B28
 * before it answered.
 */
export type RetryReadOutcome = "loaded" | "failed" | "unauthenticated" | "dropped";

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
  /**
   * The pending start press was answered 401 by its own request: the start answer, or the read
   * after its refusal (B31), also after an attach overtook it or another request expired the
   * session first (ia.md R2 "A press answered 401"). After `onSessionExpired` when this 401 expired
   * it; at most once per taken press.
   */
  onStartUnauthenticated(): void;
  /**
   * The builder's nothing-to-run rule (checks.md "Nothing to run"), consulted only by the refusal
   * read (B31). A pure function of the state: it calls no machine method.
   */
  isNothingToRun(state: CheckStateView): boolean;
  /**
   * Once per read `retryRead()` issued that settles (answers or rejects), unless the machine is
   * disposed before or while its answer is taken; called after the view and status it caused.
   */
  onRetryOutcome(outcome: RetryReadOutcome): void;
  /**
   * A start refused `practice-locked` (ADR-0015 item 3): the page, not the bar, reacts to it, so it
   * gets no status. Called after the idle view, unless the machine is disposed by then.
   */
  onPracticeLocked(): void;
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

// checks.md "Which tabs re-read": a tab that holds no live stream re-reads when it becomes visible.
// Not while starting: the start reads the state itself under the lesson lock and its answer sets
// the line (B4, B5, B31-B33). Not while ending: the end read reports the run. Not after the session
// expired (B35), where the machine ignores every later input. A retry or attach read answered in
// one of these phases reports the lesson as this read does, because no stream is held there to
// report the run. checks.md "Baseline of a re-read": on a tab in summary 3 a re-read re-attaches
// to the followed run if it is still going (B8) and otherwise shows the end text (B9). B30 calls
// the reads after a 409 attach and after a held reconnect check-state re-reads. After B28, B29
// gives the same outcomes to the retry read and to the read after a start answer.
const VISIBILITY_READ_PHASES: ReadonlySet<CheckBarPhase> = new Set<CheckBarPhase>([
  "idle",
  "stream-failed",
  "stream-not-found",
  "end-unreadable",
]);

// checks.md "Baseline of a re-read": the id of the latest finished run the page has read (null when
// none has finished), unknown after a load that could not read the check state (B28) until a read
// succeeds while no followed run's end is owed (B29).
type Baseline = { kind: "unknown" } | { kind: "known"; attemptId: string | null };

type RowEvent = Exclude<CheckStreamEvent, { type: "end" }>;

const RANK_OF_STATE: Record<AttemptCheckState, number> = { queued: 0, running: 1, done: 2 };

interface ConnectionToken {
  readonly attemptId: string;
  connection: CheckStreamConnection | null;
  isLive: boolean;
  readonly openedAt: number;
}

type ReadPurpose =
  | { kind: "attach" }
  | { kind: "end"; endedAttemptId: string }
  | { kind: "visibility"; isRestore: boolean }
  | { kind: "refusal" };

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

function knownBaseline(state: CheckStateView): Baseline {
  return { kind: "known", attemptId: state.latestFinishedAttempt?.attemptId ?? null };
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
  #baseline: Baseline = { kind: "unknown" };
  #isVisibilityReadPending = false;
  #isRetryReadPending = false;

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
        this.#baseline = knownBaseline(initial.state);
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

  /**
   * True when this press was taken: only in idle. A press in any other phase (a start pending, a
   * run followed, after the expiry) or after dispose does nothing.
   */
  start(): boolean {
    if (this.#isDisposed || this.#phase !== "idle") return false;
    this.#phase = "starting";
    this.#options.actions.startCheck().then(
      (answer) => this.#onStartAnswer(answer),
      () => this.#onStartAnswer(START_REJECTED),
    );
    this.#publish(null);
    return true;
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

  /** The page became visible (`visibilitychange` with `document.hidden` false). */
  becameVisible(): void {
    this.#readAgain(false);
  }

  /**
   * The page mounted the machine with a read it had shown before (Back or Forward served from the
   * client router cache): it re-reads as a tab that becomes visible does, and reports a newer end
   * as `restored`.
   */
  restore(): void {
    this.#readAgain(true);
  }

  /**
   * The retry of the check-state error (checks.md B28): reads the state in any phase but
   * session-expired, until a read succeeds, one read at a time. True when it issued the read; a
   * press while one is pending, after a read succeeded, after the expiry or after dispose does
   * nothing.
   */
  retryRead(): boolean {
    if (
      this.#isDisposed ||
      this.#phase === "session-expired" ||
      this.#state !== null ||
      this.#isRetryReadPending
    ) {
      return false;
    }
    this.#isRetryReadPending = true;
    // Not through #read, so `#readSeq` stays: a newer one would drop a pending end or refusal read,
    // and only that answer moves its phase on.
    this.#options.actions.readCheckState().then(
      (answer) => this.#onRetryAnswer(answer),
      () => this.#onRetryAnswer(READ_REJECTED),
    );
    return true;
  }

  dispose(): void {
    this.#endConnection();
    this.#isDisposed = true;
  }

  #readAgain(isRestore: boolean): void {
    // One read at a time: Next runs a client's server actions one at a time, so every queued read
    // delays the learner's next press by its own duration.
    if (
      this.#isDisposed ||
      !VISIBILITY_READ_PHASES.has(this.#phase) ||
      this.#isVisibilityReadPending
    ) {
      return;
    }
    this.#isVisibilityReadPending = true;
    this.#read({ kind: "visibility", isRestore });
  }

  #onStartAnswer(answer: StartAnswer): void {
    if (this.#isDisposed) return;
    // A 401 answers this press also when an attach overtook it or another request expired the
    // session first (ia.md R2 "A press answered 401"); the expiry is reported once.
    if (answer.kind === "unauthenticated") {
      if (this.#phase !== "session-expired") this.#expire();
      if (!this.#isDisposed) this.#options.onStartUnauthenticated();
      return;
    }
    if (this.#phase === "session-expired") return;
    if (this.#phase === "starting") {
      switch (answer.kind) {
        case "started":
          this.#follow(answer.attemptId, null);
          return;
        case "check-running":
          this.#follow(answer.runningAttemptId, null);
          return;
        case "refused":
          // ADR-0015 item 3: a locked practice is no empty run, so no refusal read follows, and
          // no status is set. The idle view is still published, so the button leaves `starting`.
          if (answer.reason === "practice-locked") {
            this.#phase = "idle";
            this.#publish(null);
            if (this.#isDisposed) return;
            this.#options.onPracticeLocked();
            return;
          }
          // checks.md B31 answers the press with the check-state read after the refusal, so the
          // phase stays starting until that read answers: no press, visibility read or reconnect
          // action comes in between.
          this.#read({ kind: "refusal" });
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
    if (this.#isDisposed) return;
    // An unauthenticated answer carries no state for a newer read to replace; it reports the
    // session. If the session was renewed in between (sign-in in another tab), the cost is a
    // needless expiry: the machine ends its stream and timers, ignores every later input and
    // reports the expiry once.
    if (answer.kind === "unauthenticated") {
      if (this.#phase !== "session-expired") this.#expire();
      // The read after a refused start is that press's own request (B31), whatever read overtook
      // it.
      if (read.purpose.kind === "refusal" && !this.#isDisposed) {
        this.#options.onStartUnauthenticated();
      }
      return;
    }
    if (this.#phase === "session-expired") return;
    if (read.purpose.kind === "visibility") this.#isVisibilityReadPending = false;
    // Reads are answered in dispatch order, so an older answer arrives while a newer read is
    // pending. That read was issued at the latest change or renewal of purpose (follow, confirmed
    // reconnect, end, a refused press, the page becoming visible) and computed later: if it answers
    // a state, that state is at least as new.
    if (read.seq !== this.#readSeq) return;
    // A start or the reconnect action pressed while the visibility read was pending is newer, and
    // its answer or its cycle reports the run.
    if (read.purpose.kind === "visibility" && !VISIBILITY_READ_PHASES.has(this.#phase)) return;
    const baseline = this.#baseline;
    const wasUnreadable = this.#isStateUnreadable;
    if (answer.kind === "state") {
      this.#state = answer.state;
      this.#isStateUnreadable = false;
      this.#setBaselineIfUnknown(answer.state);
    } else {
      this.#isStateUnreadable = true;
    }
    if (read.purpose.kind === "end") {
      this.#onEndRead(read.purpose.endedAttemptId, answer);
      return;
    }
    if (read.purpose.kind === "refusal") {
      this.#onRefusalRead(answer);
      return;
    }
    // A give-up or a 404 (B15) moves to a reconnect phase, and a retry read that shows the end
    // (B29) moves to idle, without issuing a read, so the current attach read can be answered in
    // one of these phases. It then takes the visibility read's rules (VISIBILITY_READ_PHASES says
    // why); an attach read never reports `restored`.
    if (answer.kind === "state" && VISIBILITY_READ_PHASES.has(this.#phase)) {
      const isRestore = read.purpose.kind === "visibility" && read.purpose.isRestore;
      this.#onVisibilityState(answer.state, baseline, isRestore);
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

  #onRetryAnswer(answer: ReadAnswer): void {
    this.#isRetryReadPending = false;
    if (this.#isDisposed) return;
    const outcome = this.#takeRetryAnswer(answer);
    if (this.#isDisposed) return;
    this.#options.onRetryOutcome(outcome);
  }

  #takeRetryAnswer(answer: ReadAnswer): RetryReadOutcome {
    // Before the next checks: a 401 answers this press also when another read left B28 or another
    // request expired the session first (B35, ia.md R2); the expiry is reported once.
    if (answer.kind === "unauthenticated") {
      if (this.#phase !== "session-expired") this.#expire();
      return "unauthenticated";
    }
    if (this.#phase === "session-expired") return "dropped";
    // Reads are answered in dispatch order, so the read that left B28 was issued before this one,
    // and its purpose's rules have reported the lesson.
    if (this.#state !== null) return "dropped";
    if (answer.kind !== "state") return "failed";
    const baseline = this.#baseline;
    this.#state = answer.state;
    this.#isStateUnreadable = false;
    this.#setBaselineIfUnknown(answer.state);
    if (VISIBILITY_READ_PHASES.has(this.#phase)) {
      this.#onVisibilityState(answer.state, baseline, false);
      return "loaded";
    }
    // Starting, following, reconnecting or ending: the pending start answer, the stream or its
    // reconnect cycle, or the end read reports the run, so this read only adds the followed run's
    // rows, as an attach read answered in starting, following or reconnecting does.
    const runningAttempt = answer.state.runningAttempt;
    if (runningAttempt !== null && runningAttempt.attemptId === this.#attemptId) {
      this.#takeRun(runningAttempt);
    }
    this.#publish(null);
    return "loaded";
  }

  // B29: `#attemptId` is cleared only when a run's end is shown. A read that does not find that run
  // going may hold its end, or a later one, so it leaves the baseline unknown: the end the page
  // owes is then news to a later read in summary 3 (B34, B15), not the same id (B11).
  #setBaselineIfUnknown(state: CheckStateView): void {
    if (this.#baseline.kind !== "unknown") return;
    if (this.#attemptId !== null && state.runningAttemptId !== this.#attemptId) return;
    this.#baseline = knownBaseline(state);
  }

  #onEndRead(
    endedAttemptId: string,
    answer: Exclude<ReadAnswer, { kind: "unauthenticated" }>,
  ): void {
    if (answer.kind === "state" && answer.state.latestFinishedAttempt !== null) {
      const state = answer.state;
      this.#endRun(answer.state.latestFinishedAttempt);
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

  #onVisibilityState(state: CheckStateView, baseline: Baseline, isRestore: boolean): void {
    if (state.runningAttemptId !== null) {
      this.#follow(state.runningAttemptId, state);
      return;
    }
    const latest = state.latestFinishedAttempt;
    // With no baseline (B28) a finished run is news only while the page holds a followed run whose
    // end it has not shown (summary 3), and the end shown is the latest finished run, which need
    // not be the followed one (B29).
    const isUnseenEnd =
      latest !== null &&
      (baseline.kind === "unknown"
        ? this.#attemptId !== null
        : latest.attemptId !== baseline.attemptId);
    if (!isUnseenEnd) {
      this.#publish(null);
      return;
    }
    this.#endRun(latest);
    this.#publish(
      isRestore
        ? { kind: "restored", state }
        : { kind: "ended", attemptId: latest.attemptId, state, isReannounce: true },
    );
  }

  #onRefusalRead(answer: Exclude<ReadAnswer, { kind: "unauthenticated" }>): void {
    if (answer.kind === "state" && answer.state.runningAttemptId !== null) {
      this.#follow(answer.state.runningAttemptId, answer.state);
      return;
    }
    if (answer.kind !== "state") {
      this.#phase = "idle";
      this.#publish({
        kind: "start-refused",
        reason: "no-check-in-next-run",
        reread: { kind: "failed" },
      });
      return;
    }
    const readSeqBeforeRule = this.#readSeq;
    const isNothingToRun = this.#judgeNothingToRun(answer.state);
    // The rule is page code: a dispose, or an attach (it issues a read), that it made anyway has
    // acted, and this answer is then about a press no longer waited for.
    if (this.#isDisposed || this.#readSeq !== readSeqBeforeRule) return;
    this.#phase = "idle";
    if (!isNothingToRun) {
      this.#publish({
        kind: "start-refused",
        reason: "no-check-in-next-run",
        reread: { kind: "state", state: answer.state },
      });
      return;
    }
    // checks.md B31 sets the baseline as B10 does only when the read shows nothing to run; any
    // other refused press leaves it as it is (unless B29 has just set it from this read).
    this.#baseline = knownBaseline(answer.state);
    this.#publish({
      kind: "start-refused",
      reason: "no-check-in-next-run",
      reread: { kind: "nothing-to-run", state: answer.state },
    });
  }

  #judgeNothingToRun(state: CheckStateView): boolean {
    try {
      return this.#options.isNothingToRun(state);
    } catch (error) {
      // A throw must not leave the press pending in starting: the read counts as one that does not
      // show nothing to run (summary 4, the baseline kept, so at worst a later end is announced
      // twice), and the error is thrown again from a timer so the page's error reporting sees it.
      this.#options.clock.setTimer(() => {
        throw error;
      }, 0);
      return false;
    }
  }

  // The baseline is the latest finished run of the read whose end is shown, which can be a run that
  // finished after the ended one (another tab): the page shows that read's state, so a later read
  // that finds the same id is no news.
  #endRun(latest: LatestFinishedAttemptView): void {
    this.#attemptId = null;
    this.#rows.clear();
    this.#runStartedAt = null;
    this.#phase = "idle";
    this.#baseline = { kind: "known", attemptId: latest.attemptId };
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
