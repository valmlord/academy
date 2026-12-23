import type {
  AgentKeyResult,
  EnvironmentResult,
  LessonStartedResult,
  MaintenanceResult,
  OpenTerminalResult,
} from "../workspace/environment";
import { chunkInput } from "./chunk";
import {
  ACK_MAX,
  ackFrame,
  CLOSE_CODE,
  inputFrame,
  type OpenSocket,
  parseServerFrame,
  resizeFrame,
  type TerminalSize,
  type TerminalSocket,
} from "./protocol";
import {
  type EnvironmentNote,
  isEnvironmentRunning,
  type TerminalFailure,
  type TerminalStatus,
} from "./state";

// The browser terminal state machine of #32 design 3.6.1 (rows 1-38, rules G1-G6) with Delta 2's page-open rows
// 0a-0h and rule G7, the agent API key read of #170, the press window of #486 (ia.md R2 B37, B38), and the kept
// connection of #570 (rows KP0-KP9, KA1-KA5, KE1-KE4 and rule G8 below; written here because the 3.6.1 table
// exists only in these comments). Row numbers in the comments are the design's. It holds no React state: the
// region feeds it events and renders the status it reports.
//
// KP: a restart or reset call is pending (`#maintenance !== null`). KA: the call's answer. KE: the kept-connection
// session-expired overlay (`#isExpiredWithKeptConnection`).
// KP0 restart()/reset(), no overlay: refused unless mounted, not `#isMaintenanceUnauthenticated`, no overlay set,
//     and `isEnvironmentRunning(status)`. Else: `#pressWindow = null`; `#pressRequestStates = null`; `#note = null`;
//     `seq += 1`; overlay `{ seq, isReset, held: null }`; `#startCopy`, `#startedAt = now`, `#isSlow = false`; slow
//     timer armed for this `seq`; emit; call. `#attempt`, `current`, `renewal` and every connection timer are left as
//     they are.
// KP1 attached, snapshot, output, ack, resize, input, userInput, the renewal timer and its ticket (ticket or
//     non-401 answer, practice-locked included), backoff timer, a try's ticket answered ticket or practice-locked,
//     a try rejected: rows 1-31 and the two practice-locked branches unchanged (a reconnect under way goes on).
// KP2 close with any code but 4000/4001/4002, attach timeout: rows 9, 17, 27, 29, 29a unchanged.
// KP3 close 4001, close 4000: rows 7-8, 14-16, 23, 23a, 26, 28 unchanged (TO, SX at once).
// KP4 ES entry (4002 on current or on the renewal socket, 4002 at a new socket's join, a try's ticket
//     stopped/limits): held `{ stopped, isMemoryLimit, shouldPeek }` (shouldPeek for a close code only); freeze.
// KP5 SE entry (a try's or the renewal's ticket answered 401): held `{ unauthenticated }`; freeze.
// KP6 a try's ticket answered a failure (`failureOf`): held `{ failed, failure }`; freeze.
// KP7 slow timer of this `seq`: `#isSlow = true`; emit.
// KP8 act(), restart(), reset(): ignored (so no press window opens while pending).
// KP9 unmount(): row 38 unchanged; `#unmountedStatus` is the wrapped status at the unmount, and `#baseStatus()`
//     returns it first in state unmounted, so the getter returns it as it was taken. The answer is dropped by the
//     mounted check.
// KA1 answer running: end the overlay; ignore `held`; `#attempt = 0`; the reset note or `recreatedNote`; release
//     the connection; `gen += 1`; open the maintenance press window and its request states; `#openTerminal()`.
// KA2 answer unauthenticated (B37): end the overlay; `#isMaintenanceUnauthenticated = true`. If `held` is
//     unauthenticated, or the state is SE: `#enterSessionExpired(true)`. Else set `#isExpiredWithKeptConnection`,
//     call `onSessionExpired(true)`, then apply `held`: stopped -> `#enterStopped`; failed -> `#enterFailed`; none
//     -> emit. `true` on both branches: the call's own 401 answers the press (B37).
// KA3 answer check-running (R34-18): end the overlay. If the state is SE: `#attempt = 0`; `#openTerminal()`. Else
//     apply `held`: stopped -> `#enterStopped`; failed -> `#enterFailed`; unauthenticated ->
//     `#enterSessionExpired()` (no #486 flag); none -> emit. Then `onCheckRunning(id)` last.
// KA4 any other answer: end the overlay; ignore `held`; `#enterFailed(failureOf(result))`.
// KA5 call rejected: end the overlay; ignore `held`; `#enterFailed({ kind: "start-failed" })`.
// KE1 any connection event: rows unchanged; the status is SE whose `shown` is the live connection status.
// KE2 SE entry (a try's or the renewal's ticket 401): `#enterSessionExpired()` clears the overlay, state SE with
//     `shown` = the connection status, event again.
// KE3 act(), restart(), reset(): ignored (act here, the other two by #486's lock).
// KE4 unmount(): as KP9.
// Freeze (G8): keep the first held end; `gen += 1` (G1); drop `current` and `renewal` and set both null (G2);
//     clear the backoff, renew and renew-retry timers; `#isRenewalRequested = false`; `#awaitingSnapshot = false`.
//     The state and `#isCurrentLost` are left, so the status does not change and nothing is emitted.
// End the overlay: `#maintenance = null`; clear the slow timer; `#isSlow = false`.
// G8: while a restart or reset call is pending, ES and SE are never entered and a try's failure is never shown;
//     they are held and decided at the answer. Every other row runs.

/** 3.6.1 timers. */
const ATTACH_TIMEOUT_MS = 10_000;
const ACK_DELAY_MS = 100;
const BACKOFF_MS = [1000, 2000, 4000, 8000, 8000] as const;
const RENEW_RETRY_MS = 15_000;
/** `renewInMs` is the deadline minus this margin (lib/terminal/mint.ts), so `renewDeadlineAt` is the deadline. */
const RENEW_MARGIN_MS = 60_000;
const FIT_DEBOUNCE_MS = 100;
/** Design 3.4: a failed `recordLessonStarted` is retried on a later input, at most once per 30 s. */
const STARTED_RETRY_MS = 30_000;

/** The lesson page's server actions. */
export interface EnvironmentActions {
  peekEnvironment(): Promise<EnvironmentResult>;
  startEnvironment(): Promise<EnvironmentResult>;
  openTerminal(): Promise<OpenTerminalResult>;
  recordLessonStarted(): Promise<LessonStartedResult>;
  restartEnvironment(): Promise<MaintenanceResult>;
  resetEnvironment(): Promise<MaintenanceResult>;
  readAgentKeyStatus(): Promise<AgentKeyResult>;
}

/**
 * The xterm calls the machine makes. There is deliberately no `reset()` or `clear()` (G6): both run at once,
 * ahead of writes still queued, and leave the parser mid-sequence; a new socket's screen starts with an in-band
 * RIS instead.
 */
export interface MachineTerminal {
  write(data: string | Uint8Array, callback?: () => void): void;
  dispose(): void;
}

/** `setTimer` returns the function that cancels the timer. */
export interface MachineClock {
  now(): number;
  setTimer(callback: () => void, ms: number): () => void;
}

export const browserClock: MachineClock = {
  now: () => performance.now(),
  setTimer: (callback, ms) => {
    const id = setTimeout(callback, ms);
    return () => clearTimeout(id);
  },
};

export interface MachineOptions {
  actions: EnvironmentActions;
  terminal: MachineTerminal;
  openSocket: OpenSocket;
  /** The fitted size of the visible frame, or null while it has none. */
  fitSize: () => TerminalSize | null;
  clock: MachineClock;
  /**
   * Dispatches `academy:session-expired` (state.ts `SESSION_EXPIRED_EVENT`). `isPressRequest`: the 401 answered a
   * request of the last press `act()`, `restart()` or `reset()` took (ia.md R2 B37, B38), so the host sends the
   * press report instead of the plain event.
   */
  onSessionExpired: (isPressRequest: boolean) => void;
  onStatus: (status: TerminalStatus) => void;
  /** The check run that made the server refuse a restart or a reset (F11, checks.md B7). */
  onCheckRunning: (attemptId: string) => void;
  /**
   * A ticket refused `practice-locked` (ADR-0015 item 3; open, reconnect or renewal): the page, not
   * the terminal, reacts to it, so the machine sets no status for it and arms no retry.
   */
  onPracticeLocked: () => void;
  /** `TERMINAL_RECONNECT_ATTEMPTS` (N). */
  reconnectAttempts: number;
  /** `ENVIRONMENT_START_SLOW_SECONDS` (Delta 2 section 2.1). */
  startSlowSeconds: number;
}

type StateId =
  | "idle"
  | "ST"
  | "CO"
  | "AP"
  | "RU"
  | "RN"
  | "RC"
  | "TO"
  | "SX"
  | "ES"
  | "SE"
  | "FA"
  | "unmounted";

/** G5: entering one of these drops `current` and clears `backoffTimer`. */
const TERMINAL_STATES: ReadonlySet<StateId> = new Set(["TO", "SX", "ES", "SE", "FA"]);

/**
 * The span in which a 401 answers a press (ia.md R2 B37, B38): it closes at the first state outside
 * `states`. A status action's 401 shows `pressedStatus`; a restart's or reset's 401 locks the actions items.
 */
type PressWindow =
  | { kind: "maintenance"; states: ReadonlySet<StateId> }
  | { kind: "status-action"; pressedStatus: TerminalStatus; states: ReadonlySet<StateId> };

/**
 * Retry, Start again: the state whose action was pressed shows for a 401 while the start is
 * pending. The ticket after a start that answered running is still this press's request (B38),
 * but the environment runs by then, so a 401 there shows the status at the answer (the running
 * text, B38 last sentence); `START_REQUEST_STATES` still reports it as the press's.
 */
const START_WINDOW_STATES: ReadonlySet<StateId> = new Set(["ST"]);
/**
 * Retry, Start again: the states whose requests are the press's own for its expiry report (ia.md R2, B38): the
 * start, and the ticket after a start that answered running.
 */
const START_REQUEST_STATES: ReadonlySet<StateId> = new Set(["ST", "CO"]);
/** Open here, Open a new session: the ticket, their only request. */
const TICKET_WINDOW_STATES: ReadonlySet<StateId> = new Set(["CO"]);
/** Reconnect: the ticket and the tries of the cycle it starts; RU or any terminal state ends it. */
const RECONNECT_WINDOW_STATES: ReadonlySet<StateId> = new Set(["CO", "AP", "RC"]);
/** Restart, reset: the ticket after a call that answered running (B37); the call itself is the KP overlay. */
const MAINTENANCE_WINDOW_STATES: ReadonlySet<StateId> = new Set(["CO"]);

/** G8: an end held back while a restart or reset call is pending, decided at its answer. */
type HeldEnd =
  | { kind: "stopped"; isMemoryLimit: boolean; shouldPeek: boolean }
  | { kind: "unauthenticated" }
  | { kind: "failed"; failure: TerminalFailure };

interface PendingMaintenance {
  seq: number;
  isReset: boolean;
  held: HeldEnd | null;
}

class TimerSlot {
  #cancel: (() => void) | null = null;
  readonly #clock: MachineClock;

  constructor(clock: MachineClock) {
    this.#clock = clock;
  }

  get isArmed(): boolean {
    return this.#cancel !== null;
  }

  arm(ms: number, callback: () => void): void {
    this.clear();
    this.#cancel = this.#clock.setTimer(() => {
      this.#cancel = null;
      callback();
    }, ms);
  }

  clear(): void {
    this.#cancel?.();
    this.#cancel = null;
  }
}

interface TicketTiming {
  renewInMs: number | null;
  receivedAt: number;
}

/** One socket and its record (3.6.1 "Data"); a dropped entry's later events are ignored (G2). */
interface SocketEntry {
  socket: TerminalSocket | null;
  isClosed: boolean;
  isDropped: boolean;
  /** Binary bytes written to the terminal and not yet acknowledged (G3). */
  processed: number;
  ackTimer: TimerSlot;
  attachTimer: TimerSlot;
  timing: TicketTiming;
}

export class TerminalMachine {
  readonly #options: MachineOptions;
  #state: StateId = "idle";
  #gen = 0;
  #isMounted = false;
  #attempt = 0;
  #current: SocketEntry | null = null;
  #renewal: SocketEntry | null = null;
  #isRenewalRequested = false;
  #oldTakenOver = false;
  #awaitingSnapshot = false;
  /** Row 29: `current` dropped by a lost connection while a renewal is in flight. */
  #isCurrentLost = false;
  #startCopy: "creating" | "starting" = "starting";
  #startedAt = 0;
  #isSlow = false;
  #isMemoryLimit = false;
  #failure: TerminalFailure = { kind: "start-failed" };
  #expiredShown: TerminalStatus = { kind: "connecting" };
  #pressWindow: PressWindow | null = null;
  /**
   * The states in which a 401 answers the last press (ia.md R2 B37, B38), so `onSessionExpired` reports it as the
   * press's. Opened and closed with `#pressWindow`; wider only for Retry and Start again (START_REQUEST_STATES).
   */
  #pressRequestStates: ReadonlySet<StateId> | null = null;
  /** Never cleared: a reload makes a new machine, which is what ends the lock (ia.md R2). */
  #isMaintenanceUnauthenticated = false;
  /** KP rows: the pending restart or reset; `held` is the end G8 held back. */
  #maintenance: PendingMaintenance | null = null;
  #maintenanceSeq = 0;
  /**
   * KE rows. SE itself is not entered for B37 because G5 drops `current`; cleared only by the next SE entry, a
   * reload makes a new machine.
   */
  #isExpiredWithKeptConnection = false;
  #isStartedRecorded = false;
  #isStartedInFlight = false;
  #startedFailedAt: number | null = null;
  #lastStatus = "";
  /**
   * Set by a start, restart or reset that returned running; emptied by the first status that is not connecting or
   * running, and at the start of the next restart or reset.
   */
  #note: EnvironmentNote | null = null;
  #unmountedStatus: TerminalStatus = { kind: "connecting" };
  /** The last applied agent key answer; null while unknown (none applied, or the last one was not `known`). */
  #hasAgentApiKey: boolean | null = null;
  #agentKeyReadSeq = 0;
  #agentKeyAppliedSeq = 0;
  readonly #backoffTimer: TimerSlot;
  readonly #renewTimer: TimerSlot;
  readonly #renewRetryTimer: TimerSlot;
  readonly #slowTimer: TimerSlot;
  readonly #fitTimer: TimerSlot;

  constructor(options: MachineOptions) {
    this.#options = options;
    this.#backoffTimer = new TimerSlot(options.clock);
    this.#renewTimer = new TimerSlot(options.clock);
    this.#renewRetryTimer = new TimerSlot(options.clock);
    this.#slowTimer = new TimerSlot(options.clock);
    this.#fitTimer = new TimerSlot(options.clock);
  }

  /** The base status, with the agent API key flag composed on while the last applied answer says no key. */
  get status(): TerminalStatus {
    return withAgentKeyNote(this.#baseStatus(), this.#hasAgentApiKey === false);
  }

  #baseStatus(): TerminalStatus {
    // The snapshot taken at unmount() already carries the overlays; neither is cleared by unmount, so wrapping
    // again would nest it.
    if (this.#state === "unmounted") return this.#unmountedStatus;
    if (this.#maintenance !== null)
      return {
        kind: "starting",
        copy: this.#startCopy,
        startedAt: this.#startedAt,
        isSlow: this.#isSlow,
        connection: this.#connectionStatus(),
      };
    if (this.#isExpiredWithKeptConnection)
      return {
        kind: "session-expired",
        shown: this.#connectionStatus(),
        isMaintenanceUnauthenticated: true,
        isConnectionKept: true,
      };
    return this.#connectionStatus();
  }

  /** The status of the terminal connection itself, without the KP and KE overlays. */
  #connectionStatus(): TerminalStatus {
    switch (this.#state) {
      case "idle":
      case "ST":
        return {
          kind: "starting",
          copy: this.#startCopy,
          startedAt: this.#startedAt,
          isSlow: this.#isSlow,
        };
      case "CO":
      case "AP":
        return this.#note === null
          ? { kind: "connecting" }
          : { kind: "connecting", note: this.#note };
      case "RU":
        return this.#runningStatus();
      case "RN":
        return this.#isCurrentLost ? { kind: "reconnecting" } : this.#runningStatus();
      case "RC":
        return { kind: "reconnecting" };
      case "TO":
        return { kind: "taken-over" };
      case "SX":
        return { kind: "shell-exited" };
      case "ES":
        return { kind: "stopped", isMemoryLimit: this.#isMemoryLimit };
      case "FA":
        return { kind: "failed", failure: this.#failure };
      case "SE":
        return this.#isMaintenanceUnauthenticated
          ? {
              kind: "session-expired",
              shown: this.#expiredShown,
              isMaintenanceUnauthenticated: true,
            }
          : { kind: "session-expired", shown: this.#expiredShown };
      case "unmounted":
        return this.#unmountedStatus;
    }
  }

  #runningStatus(): TerminalStatus {
    return this.#note === null ? { kind: "running" } : { kind: "running", note: this.#note };
  }

  /** Row 0a. */
  mount(): void {
    if (this.#state !== "idle") return;
    this.#isMounted = true;
    this.#enterStarting();
    this.#peek();
  }

  /** Row 38. */
  unmount(): void {
    if (!this.#isMounted) return;
    this.#unmountedStatus = this.#baseStatus();
    this.#isMounted = false;
    this.#gen += 1;
    this.#drop(this.#current);
    this.#drop(this.#renewal);
    this.#current = null;
    this.#renewal = null;
    for (const timer of [
      this.#backoffTimer,
      this.#renewTimer,
      this.#renewRetryTimer,
      this.#slowTimer,
      this.#fitTimer,
    ])
      timer.clear();
    this.#state = "unmounted";
    this.#options.terminal.dispose();
  }

  /** Rows 12, 30, 32: terminal data (xterm's `onData`) goes out only while the shell can take it. */
  input(data: string): void {
    const current = this.#current;
    if (current === null || !this.#canSendInput()) return;
    for (const chunk of chunkInput(data)) this.#send(current, inputFrame(chunk));
  }

  /**
   * A key the terminal passes to the shell, or a paste (design 3.4): the first one on this page that is sent
   * records the lesson as started. xterm's automatic replies arrive through `input` only and never count.
   */
  userInput(): void {
    if (!this.#canSendInput()) return;
    this.#recordStarted();
  }

  /** Row 13: the fitted size changed; the resize goes out 100 ms after the last change. */
  fitChanged(): void {
    if (!this.#isMounted) return;
    this.#fitTimer.arm(FIT_DEBOUNCE_MS, () => {
      const current = this.#current;
      const isRunning = this.#state === "RU" || this.#state === "RN";
      if (!isRunning || current === null || current.isClosed || this.#awaitingSnapshot) return;
      this.#sendResize(current);
    });
  }

  /**
   * Rows 33-36: the status action of TO, SX, ES and FA (open here, open a new session, start again, retry). True
   * when the press sent a request; false when it was ignored (no action in this state, a call pending, after the
   * call's 401, after unmount) or the action is the rejected state's link.
   */
  act(): boolean {
    // No status action while a call is pending or after its 401: neither status shows one (starting and
    // session-expired views have no action), and one would send a request beside the pending call or after the
    // session ended (B37).
    if (!this.#isMounted || this.#maintenance !== null || this.#isExpiredWithKeptConnection)
      return false;
    const state = this.#state;
    // The base status: the agent key note is composed on live, also inside SE.
    const pressedStatus = this.#baseStatus();
    const openWindow = (
      states: ReadonlySet<StateId>,
      requestStates: ReadonlySet<StateId> = states,
    ): void => {
      this.#pressWindow = { kind: "status-action", pressedStatus, states };
      this.#pressRequestStates = requestStates;
    };
    if (state === "TO" || state === "SX") {
      this.#attempt = 0;
      openWindow(TICKET_WINDOW_STATES);
      this.#openTerminal();
      return true;
    }
    if (state === "ES") {
      openWindow(START_WINDOW_STATES, START_REQUEST_STATES);
      this.#restart();
      return true;
    }
    if (state === "FA") {
      const failure = this.#failure.kind;
      if (failure === "reconnect-failed") {
        this.#attempt = 0;
        openWindow(RECONNECT_WINDOW_STATES);
        this.#openTerminal();
        return true;
      }
      if (failure !== "rejected") {
        openWindow(START_WINDOW_STATES, START_REQUEST_STATES);
        this.#restart();
        return true;
      }
    }
    // The rejected state's action is a link that leaves the machine; no other state shows one.
    return false;
  }

  /** The menu's restart: stop and start the container; the files stay. True when the call was sent. */
  restart(): boolean {
    return this.#maintain("starting", () => this.#options.actions.restartEnvironment(), false);
  }

  /** The menu's reset: create the workspace again from the lesson's starter. True when the call was sent. */
  reset(): boolean {
    return this.#maintain("creating", () => this.#options.actions.resetEnvironment(), true);
  }

  // --- state changes -------------------------------------------------------------------------------------

  /**
   * Every state change bumps `gen` (G1). G1 lists the rows that must; the remaining changes (rows 0a, 1, 6, 6a,
   * 18, 21 and 27 to RU, 22, 24, 31, and a renewal refused `practice-locked` back to RU) leave no call in flight,
   * so bumping them too drops nothing, and a call is always issued after its row's change, so it captures the new
   * `gen`.
   */
  #setState(next: StateId): void {
    const previous = this.#state;
    if (previous === next) return;
    this.#gen += 1;
    // A press window and its request states close at the first state outside them, whichever branch enters that
    // state. SE is left to #enterSessionExpired, which reads both: what the expired status shows, and whether the 401
    // answered the press.
    const isLeft = (states: ReadonlySet<StateId>): boolean => next !== "SE" && !states.has(next);
    const pressWindow = this.#pressWindow;
    if (pressWindow !== null && isLeft(pressWindow.states)) this.#pressWindow = null;
    const requestStates = this.#pressRequestStates;
    if (requestStates !== null && isLeft(requestStates)) this.#pressRequestStates = null;
    if (previous === "ST") {
      // G7.
      this.#slowTimer.clear();
      this.#isSlow = false;
    }
    const isRunning = (state: StateId): boolean => state === "RU" || state === "RN";
    if (isRunning(previous) && !isRunning(next)) {
      // G4.
      this.#renewTimer.clear();
      this.#renewRetryTimer.clear();
      this.#drop(this.#renewal);
      this.#renewal = null;
      this.#isRenewalRequested = false;
    }
    if (previous === "RN") this.#isCurrentLost = false;
    if (TERMINAL_STATES.has(next)) {
      // G5; A5-N3 clears `awaitingSnapshot` here too.
      this.#backoffTimer.clear();
      this.#drop(this.#current);
      this.#current = null;
      this.#awaitingSnapshot = false;
    }
    this.#state = next;
  }

  #emit(): void {
    const status = this.status;
    if (status.kind !== "connecting" && status.kind !== "running") this.#note = null;
    const serialized = JSON.stringify(status);
    if (serialized === this.#lastStatus) return;
    this.#lastStatus = serialized;
    this.#options.onStatus(status);
  }

  #enterStarting(copy: "creating" | "starting" = "starting"): void {
    this.#setState("ST");
    this.#startCopy = copy;
    this.#startedAt = this.#options.clock.now();
    this.#isSlow = false;
    // Row 0h.
    this.#slowTimer.arm(this.#options.startSlowSeconds * 1000, () => {
      if (this.#state !== "ST") return;
      this.#isSlow = true;
      this.#emit();
    });
    this.#emit();
  }

  /** `isMaintenanceCall`: the restart's or reset's own call answered 401 (KA2), a press request with no window. */
  #enterSessionExpired(isMaintenanceCall = false): void {
    // G8.
    if (this.#maintenance !== null) {
      this.#hold({ kind: "unauthenticated" });
      return;
    }
    // KE2: cleared first, so when no status-action window is open `shown` is the live connection status, not the
    // KE status.
    this.#isExpiredWithKeptConnection = false;
    const pressWindow = this.#pressWindow;
    const isPressRequest = isMaintenanceCall || this.#pressRequestStates !== null;
    const shown = this.#baseStatus();
    if (pressWindow?.kind === "status-action") this.#expiredShown = pressWindow.pressedStatus;
    else this.#expiredShown = shown.kind === "session-expired" ? shown.shown : shown;
    if (pressWindow?.kind === "maintenance") this.#isMaintenanceUnauthenticated = true;
    this.#setState("SE");
    this.#pressWindow = null;
    this.#pressRequestStates = null;
    this.#options.onSessionExpired(isPressRequest);
    this.#emit();
  }

  /** ES; a stop seen as a close code is refined by a peek for the memory-limit copy (rows 7, 15). */
  #enterStopped(isMemoryLimit: boolean, shouldPeek: boolean): void {
    // G8.
    if (this.#maintenance !== null) {
      this.#hold({ kind: "stopped", isMemoryLimit, shouldPeek });
      return;
    }
    this.#setState("ES");
    this.#isMemoryLimit = isMemoryLimit;
    this.#emit();
    if (!shouldPeek) return;
    this.#call(
      () => this.#options.actions.peekEnvironment(),
      (result) => {
        if (result.kind !== "limits") return;
        this.#isMemoryLimit = true;
        this.#emit();
      },
      () => undefined,
    );
  }

  #enterFailed(failure: TerminalFailure): void {
    this.#setState("FA");
    this.#failure = failure;
    this.#emit();
  }

  #enterReconnecting(): void {
    this.#setState("RC");
    const delay = BACKOFF_MS[Math.min(this.#attempt, BACKOFF_MS.length) - 1] ?? BACKOFF_MS[0];
    // Row 31.
    this.#backoffTimer.arm(delay, () => {
      if (this.#state === "RC") this.#openTerminal();
    });
    this.#emit();
  }

  /** Rows 5 and 9: retry while attempts remain, else "reconnect failed". */
  #retryOrFail(): void {
    if (this.#attempt < this.#options.reconnectAttempts) {
      this.#attempt += 1;
      this.#enterReconnecting();
    } else {
      this.#enterFailed({ kind: "reconnect-failed" });
    }
  }

  /** The close codes that end the connection for good: rows 7-8, 14-16, 26, 28. */
  #endByCode(code: number): boolean {
    if (code === CLOSE_CODE.shellExited) {
      this.#setState("SX");
      this.#emit();
      return true;
    }
    if (code === CLOSE_CODE.environmentStopped) {
      this.#enterStopped(false, true);
      return true;
    }
    if (code === CLOSE_CODE.takenOver) {
      this.#setState("TO");
      this.#emit();
      return true;
    }
    return false;
  }

  // --- calls (G1) ----------------------------------------------------------------------------------------

  /** G1: a result is applied only while `gen` is the one captured at the call and the machine is mounted. */
  #call<T>(start: () => Promise<T>, onResult: (result: T) => void, onReject: () => void): void {
    const gen = this.#gen;
    const isCurrent = (): boolean => this.#isMounted && gen === this.#gen;
    start().then(
      (result) => {
        if (isCurrent()) onResult(result);
      },
      () => {
        if (isCurrent()) onReject();
      },
    );
  }

  /** Rows 0a-0f: the peek on page open. */
  #peek(): void {
    this.#call(
      () => this.#options.actions.peekEnvironment(),
      // The agent key read goes last in every outcome, so it is never issued before the row's own call.
      (result) => {
        switch (result.kind) {
          case "running":
            this.#openTerminal();
            this.#readAgentKey();
            return;
          case "absent":
            this.#startCopy = "creating";
            this.#startInPlace();
            this.#readAgentKey();
            return;
          case "stopped":
          case "limits":
            this.#startCopy = "starting";
            this.#startInPlace();
            this.#readAgentKey();
            return;
          default:
            this.#onStartFailure(result);
            this.#readAgentKey();
        }
      },
      () => {
        this.#enterFailed({ kind: "start-failed" });
        this.#readAgentKey();
      },
    );
  }

  /**
   * Reads whether the platform has an agent API key. Not through `#call`: its `gen` check would drop the answer at
   * the next state change. An answer applies while mounted and when it is newer than the last applied one, so an
   * older answer never overwrites a newer one; issuing a read leaves the value as it is.
   */
  #readAgentKey(): void {
    this.#agentKeyReadSeq += 1;
    const seq = this.#agentKeyReadSeq;
    const apply = (hasAgentApiKey: boolean | null): void => {
      if (!this.#isMounted || seq <= this.#agentKeyAppliedSeq) return;
      this.#agentKeyAppliedSeq = seq;
      this.#hasAgentApiKey = hasAgentApiKey;
      this.#emit();
    };
    this.#options.actions.readAgentKeyStatus().then(
      // `unauthenticated` is unknown too: this advisory read never enters SE.
      (result) => apply(result.kind === "known" ? result.hasAgentApiKey : null),
      () => apply(null),
    );
  }

  /** Rows 0c and 0d stay in ST: the timer and the slow note keep counting from the page open. */
  #startInPlace(): void {
    this.#gen += 1;
    this.#emit();
    this.#start();
  }

  /** Rows 35 and 36: start again, or retry after an environment failure. */
  #restart(): void {
    this.#attempt = 0;
    this.#enterStarting();
    this.#start();
  }

  /**
   * Restart and reset. The connection open at the press is kept until the answer (A456-3, FU39 item 2). The
   * service's own stop closes it with 4002 while the call is pending, and the same code comes from a real stop
   * (idle stop, another tab's restart, a container that died), so G8 holds it and the answer decides: a call
   * answered 401 or 409 stopped nothing (restartEnvironment and resetEnvironment in lib/workspace/environment.ts
   * check the session and the check lock before any stop), so a held stop was real; a call answered running did
   * stop, so it was this call's. After `unmount()` the status getter returns the last mounted status, which can
   * read running, so the mount is checked first. After a restart's or reset's own 401 both refuse until a reload
   * (ia.md B37).
   */
  #maintain(
    copy: "creating" | "starting",
    call: () => Promise<MaintenanceResult>,
    isReset: boolean,
  ): boolean {
    if (
      !this.#isMounted ||
      this.#isMaintenanceUnauthenticated ||
      // Kept although a pending status reads starting, so a second call can never orphan the first one's answer.
      this.#maintenance !== null ||
      !isEnvironmentRunning(this.status)
    )
      return false;
    // A status action's records still open (Open here, Reconnect, ...) would make a later 401 show the state that
    // action was pressed from (B38) and report it as that press's; after this press the restart's answer decides both
    // (B37).
    this.#pressWindow = null;
    this.#pressRequestStates = null;
    this.#note = null;
    this.#maintenanceSeq += 1;
    const seq = this.#maintenanceSeq;
    this.#maintenance = { seq, isReset, held: null };
    this.#startCopy = copy;
    this.#startedAt = this.#options.clock.now();
    this.#isSlow = false;
    this.#slowTimer.arm(this.#options.startSlowSeconds * 1000, () => {
      if (this.#maintenance?.seq !== seq) return;
      this.#isSlow = true;
      this.#emit();
    });
    this.#emit();
    // Not through `#call`: its `gen` check would drop the answer at the first change of the kept connection (G1).
    // The answer applies while mounted and while this call is the pending one, as `#readAgentKey` does.
    const isCurrent = (): boolean => this.#isMounted && this.#maintenance?.seq === seq;
    call().then(
      (result) => {
        if (!isCurrent()) return;
        if (result.kind === "running") this.#maintenanceRan(result, isReset);
        else if (result.kind === "unauthenticated") this.#maintenanceUnauthenticated();
        else if (result.kind === "check-running") this.#maintenanceRefused(result.runningAttemptId);
        else this.#maintenanceFailed(failureOf(result));
      },
      () => {
        if (isCurrent()) this.#maintenanceFailed({ kind: "start-failed" });
      },
    );
    return true;
  }

  /** Ends the KP overlay and returns the end G8 held back, if any. */
  #endMaintenance(): HeldEnd | null {
    const held = this.#maintenance?.held ?? null;
    this.#maintenance = null;
    this.#slowTimer.clear();
    this.#isSlow = false;
    return held;
  }

  /**
   * KP4-KP6, the freeze. G8: frozen rather than shown as lost, because AC119 wants the panel neither busy nor
   * marked lost by the call from the press to the answer, and in a successful restart the call's own stop sends
   * exactly this 4002. The `gen` bump drops a try's or the renewal's ticket in flight, so nothing reopens a socket
   * to a container that is stopping.
   */
  #hold(end: HeldEnd): void {
    const maintenance = this.#maintenance;
    if (maintenance === null) return;
    maintenance.held ??= end;
    this.#gen += 1;
    this.#drop(this.#current);
    this.#drop(this.#renewal);
    this.#current = null;
    this.#renewal = null;
    this.#backoffTimer.clear();
    this.#renewTimer.clear();
    this.#renewRetryTimer.clear();
    this.#isRenewalRequested = false;
    this.#awaitingSnapshot = false;
  }

  /**
   * KA1. The held end, if any, was this call's stop. The kept socket is dropped here, as it was at the press
   * before #570, so its late 4002 is ignored (G2). `gen` is bumped because CO to CO is no state change, and a
   * try's ticket in flight must not open a second socket (G1).
   */
  #maintenanceRan(result: Extract<EnvironmentResult, { kind: "running" }>, isReset: boolean): void {
    this.#endMaintenance();
    this.#attempt = 0;
    this.#note = isReset ? "workspace-reset" : recreatedNote(result);
    this.#releaseConnection();
    this.#gen += 1;
    this.#pressWindow = { kind: "maintenance", states: MAINTENANCE_WINDOW_STATES };
    this.#pressRequestStates = MAINTENANCE_WINDOW_STATES;
    this.#openTerminal();
  }

  /**
   * KA2. B37: nothing was restarted or reset. A held end was real and shows now. Without one the
   * session-expired status follows the live connection (KE rows); SE is not entered because G5 would drop it. A
   * held 401, or a press from SE, already ended the connection: that is today's SE.
   */
  #maintenanceUnauthenticated(): void {
    const held = this.#endMaintenance();
    this.#isMaintenanceUnauthenticated = true;
    if (held?.kind === "unauthenticated" || this.#state === "SE") {
      this.#enterSessionExpired(true);
      return;
    }
    this.#isExpiredWithKeptConnection = true;
    this.#options.onSessionExpired(true);
    this.#applyHeld(held);
  }

  /**
   * KA3. R34-18: nothing was restarted. A press from SE had no connection to keep, and the 409 shows the session
   * is valid, so the terminal opens again as before #570. Otherwise the kept connection stays as it is (A456-3)
   * and a held end was real and shows now. The callback goes last: no step of the machine runs after it.
   */
  #maintenanceRefused(runningAttemptId: string): void {
    const held = this.#endMaintenance();
    if (this.#state === "SE") {
      this.#attempt = 0;
      this.#openTerminal();
    } else if (held?.kind === "unauthenticated") {
      // A 401 of the connection, not of the call: no #486 mark.
      this.#enterSessionExpired();
    } else {
      this.#applyHeld(held);
    }
    this.#options.onCheckRunning(runningAttemptId);
  }

  /** KA4, KA5: F8 as before #570; G5 drops current, G4 the renewal. */
  #maintenanceFailed(failure: TerminalFailure): void {
    this.#endMaintenance();
    this.#enterFailed(failure);
  }

  /** KA2, KA3: a held stop or failure was real and shows now; with none the status is emitted as it is. */
  #applyHeld(held: HeldEnd | null): void {
    if (held?.kind === "stopped") this.#enterStopped(held.isMemoryLimit, held.shouldPeek);
    else if (held?.kind === "failed") this.#enterFailed(held.failure);
    else this.#emit();
  }

  #releaseConnection(): void {
    this.#drop(this.#current);
    this.#current = null;
    this.#backoffTimer.clear();
    this.#awaitingSnapshot = false;
    this.#isCurrentLost = false;
  }

  /** Rows 0e-0g. */
  #start(): void {
    this.#call(
      () => this.#options.actions.startEnvironment(),
      (result) => {
        if (result.kind === "running") {
          this.#attempt = 0;
          this.#note = recreatedNote(result);
          this.#openTerminal();
          return;
        }
        this.#onStartFailure(result);
      },
      () => this.#enterFailed({ kind: "start-failed" }),
    );
  }

  /** Rows 0e and 0f. A start that answers anything but running is a failed start. */
  #onStartFailure(result: EnvironmentResult): void {
    if (result.kind === "unauthenticated") {
      this.#enterSessionExpired();
      return;
    }
    this.#enterFailed(failureOf(result));
  }

  /** Rows 1-5 (and 31, 33, 34, 36). */
  #openTerminal(): void {
    this.#setState("CO");
    this.#emit();
    this.#call(
      () => this.#options.actions.openTerminal(),
      (result) => {
        if (result.kind === "ticket") {
          // Row 1.
          this.#drop(this.#current);
          this.#awaitingSnapshot = false;
          const entry = this.#openEntry(result.ticket, result.renewInMs);
          this.#current = entry;
          entry.attachTimer.arm(ATTACH_TIMEOUT_MS, () => this.#onAttachTimeout(entry));
          this.#setState("AP");
          this.#emit();
          return;
        }
        // The state stays CO with the connecting status emitted above, and no timer is armed.
        if (result.kind === "practice-locked") {
          this.#options.onPracticeLocked();
          return;
        }
        if (result.kind === "unauthenticated") this.#enterSessionExpired();
        else if (result.kind === "stopped" || result.kind === "limits")
          this.#enterStopped(result.kind === "limits", false);
        // G8: during the call a try may meet the service busy stopping, so its failure is decided at the answer.
        else if (this.#maintenance !== null)
          this.#hold({ kind: "failed", failure: failureOf(result) });
        else this.#enterFailed(failureOf(result));
      },
      () => this.#retryOrFail(),
    );
  }

  /** Rows 18 and 22. */
  #renew(): void {
    if (this.#state !== "RU" || this.#awaitingSnapshot) return;
    this.#setState("RN");
    this.#isRenewalRequested = true;
    this.#emit();
    this.#call(
      () => this.#options.actions.openTerminal(),
      (result) => {
        this.#isRenewalRequested = false;
        if (result.kind === "ticket") {
          // Row 19.
          const entry = this.#openEntry(result.ticket, result.renewInMs);
          this.#renewal = entry;
          entry.attachTimer.arm(ATTACH_TIMEOUT_MS, () => this.#onAttachTimeout(entry));
          return;
        }
        // The current socket keeps working until it closes. Back to RU with no emit and no retry
        // timer; the callback goes last, since it may dispose the machine.
        if (result.kind === "practice-locked") {
          this.#setState("RU");
          this.#options.onPracticeLocked();
          return;
        }
        // Row 20, else row 21.
        if (result.kind === "unauthenticated") this.#enterSessionExpired();
        else this.#renewalFailed(false);
      },
      () => {
        this.#isRenewalRequested = false;
        this.#renewalFailed(false);
      },
    );
  }

  /** Rows 21 and 27 after the renewal is gone. */
  #renewalFailed(isOldTakenOver: boolean): void {
    const current = this.#current;
    if (isOldTakenOver || current === null || current.isClosed) {
      this.#drop(current);
      this.#current = null;
      this.#attempt = 1;
      this.#enterReconnecting();
      return;
    }
    this.#setState("RU");
    if (this.#options.clock.now() + RENEW_RETRY_MS < renewDeadlineAt(current.timing))
      this.#renewRetryTimer.arm(RENEW_RETRY_MS, () => this.#renew());
    this.#emit();
  }

  #armRenewTimer(timing: TicketTiming): void {
    if (timing.renewInMs === null) return;
    const elapsed = this.#options.clock.now() - timing.receivedAt;
    this.#renewTimer.arm(Math.max(timing.renewInMs - elapsed, 0), () => this.#renew());
  }

  // --- sockets -------------------------------------------------------------------------------------------

  #openEntry(ticket: string, renewInMs: number | null): SocketEntry {
    const entry: SocketEntry = {
      socket: null,
      isClosed: false,
      isDropped: false,
      processed: 0,
      ackTimer: new TimerSlot(this.#options.clock),
      attachTimer: new TimerSlot(this.#options.clock),
      timing: { renewInMs, receivedAt: this.#options.clock.now() },
    };
    entry.socket = this.#options.openSocket(ticket, {
      onText: (text) => {
        if (!entry.isDropped) this.#onText(entry, text);
      },
      onBinary: (bytes) => {
        if (!entry.isDropped) this.#onBinary(entry, bytes);
      },
      onClose: (code) => {
        if (entry.isDropped) return;
        entry.isClosed = true;
        this.#onClose(entry, code);
      },
    });
    return entry;
  }

  /** G2: closes the socket if open, clears its timers and discards its record; later events are ignored. */
  #drop(entry: SocketEntry | null): void {
    if (entry === null || entry.isDropped) return;
    entry.isDropped = true;
    entry.attachTimer.clear();
    entry.ackTimer.clear();
    entry.processed = 0;
    if (!entry.isClosed) {
      entry.isClosed = true;
      entry.socket?.close();
    }
  }

  #send(entry: SocketEntry, text: string): void {
    if (entry.isClosed) return;
    entry.socket?.send(text);
  }

  #sendResize(entry: SocketEntry): void {
    const size = this.#options.fitSize();
    if (size !== null) this.#send(entry, resizeFrame(size));
  }

  /** G6: RIS as bytes, so a UTF-8 sequence cut in the previous socket's output is discarded with it (A5-N2). */
  #writeReset(): void {
    this.#options.terminal.write(Uint8Array.of(0x1b, 0x63));
  }

  #onText(entry: SocketEntry, text: string): void {
    const frame = parseServerFrame(text);
    if (frame === null) return;
    if (frame.t === "attached") {
      if (entry === this.#current && this.#state === "AP") this.#attached(entry, frame.resumed);
      else if (entry === this.#renewal && this.#state === "RN")
        this.#renewalAttached(entry, frame.resumed);
      return;
    }
    // Row 6b; a snapshot on another socket or while none is awaited is ignored (A5-N6).
    if (entry !== this.#current || this.#state !== "RU" || !this.#awaitingSnapshot) return;
    this.#options.terminal.write(frame.d);
    this.#awaitingSnapshot = false;
    entry.attachTimer.clear();
    this.#sendResize(entry);
  }

  /** Rows 6 and 6a. */
  #attached(entry: SocketEntry, isResumed: boolean): void {
    this.#writeReset();
    if (isResumed) {
      this.#awaitingSnapshot = true;
    } else {
      entry.attachTimer.clear();
      this.#sendResize(entry);
    }
    this.#attempt = 0;
    this.#armRenewTimer(entry.timing);
    this.#setState("RU");
    this.#emit();
    // A new shell (`resumed: false`): the agent key is read again.
    if (!isResumed) this.#readAgentKey();
  }

  /** Rows 24 and 24a. */
  #renewalAttached(entry: SocketEntry, isResumed: boolean): void {
    this.#drop(this.#current);
    this.#current = entry;
    this.#renewal = null;
    this.#oldTakenOver = false;
    this.#isCurrentLost = false;
    this.#writeReset();
    if (isResumed) {
      this.#awaitingSnapshot = true;
    } else {
      entry.attachTimer.clear();
      this.#sendResize(entry);
    }
    this.#armRenewTimer(entry.timing);
    this.#setState("RU");
    this.#emit();
    if (!isResumed) this.#readAgentKey();
  }

  /** Row 10 and G3. */
  #onBinary(entry: SocketEntry, bytes: Uint8Array): void {
    const isRunning = this.#state === "RU" || this.#state === "RN";
    if (entry !== this.#current || !isRunning || entry.isClosed) return;
    this.#options.terminal.write(bytes, () => {
      if (entry !== this.#current || entry.isClosed || entry.isDropped) return;
      entry.processed += bytes.length;
      if (!entry.ackTimer.isArmed) entry.ackTimer.arm(ACK_DELAY_MS, () => this.#sendAck(entry));
    });
  }

  /** Row 11. */
  #sendAck(entry: SocketEntry): void {
    if (entry !== this.#current || entry.isClosed) return;
    while (entry.processed > 0) {
      const n = Math.min(entry.processed, ACK_MAX);
      this.#send(entry, ackFrame(n));
      entry.processed -= n;
    }
  }

  #onAttachTimeout(entry: SocketEntry): void {
    if (entry === this.#renewal && this.#state === "RN") {
      this.#renewalClosedOrFailed(entry);
      return;
    }
    if (entry !== this.#current) return;
    if (this.#state === "AP") this.#currentFailedInAttach(entry);
    else if (this.#state === "RU" && this.#awaitingSnapshot) this.#currentLostInRunning(entry);
  }

  #onClose(entry: SocketEntry, code: number): void {
    if (entry === this.#renewal && this.#state === "RN") {
      // Rows 25 and 26, else 27.
      if (!this.#endByCode(code)) this.#renewalClosedOrFailed(entry);
      return;
    }
    if (entry !== this.#current) return;
    switch (this.#state) {
      case "AP":
        // Rows 7 and 8, else 9.
        if (!this.#endByCode(code)) this.#currentFailedInAttach(entry);
        return;
      case "RU":
        // Rows 14-16, else 17.
        if (!this.#endByCode(code)) this.#currentLostInRunning(entry);
        return;
      case "RN":
        this.#currentClosedInRenewal(entry, code);
        return;
      default:
        return;
    }
  }

  /** Row 9. */
  #currentFailedInAttach(entry: SocketEntry): void {
    this.#drop(entry);
    this.#current = null;
    this.#retryOrFail();
  }

  /** Row 17. */
  #currentLostInRunning(entry: SocketEntry): void {
    this.#drop(entry);
    this.#current = null;
    this.#awaitingSnapshot = false;
    this.#attempt = 1;
    this.#enterReconnecting();
  }

  /** Row 27. */
  #renewalClosedOrFailed(entry: SocketEntry): void {
    this.#drop(entry);
    this.#renewal = null;
    this.#renewalFailed(this.#oldTakenOver);
  }

  /** Rows 23, 23a, 28, 29 and 29a. */
  #currentClosedInRenewal(entry: SocketEntry, code: number): void {
    const hasRenewalSocket = this.#renewal !== null;
    const isRenewalInFlight = hasRenewalSocket || this.#isRenewalRequested;
    if (code === CLOSE_CODE.shellExited || code === CLOSE_CODE.environmentStopped) {
      this.#endByCode(code);
      return;
    }
    if (code === CLOSE_CODE.takenOver && hasRenewalSocket) {
      // Row 23: our own renewal (or race R-race) replaced it; the switch happens at the renewal's `attached`.
      this.#oldTakenOver = true;
      this.#drop(entry);
      return;
    }
    if (code === CLOSE_CODE.takenOver) {
      // Row 23a, and row 29a's row 16: a real takeover; the renewal result is dropped by G1.
      this.#endByCode(code);
      return;
    }
    if (isRenewalInFlight) {
      // Row 29: keep `current` as closed; the renewal's `attached` switches, its failure goes to RC.
      this.#drop(entry);
      this.#isCurrentLost = true;
      this.#emit();
      return;
    }
    // Row 29a, as row 17. Unreachable today: RN without a renewal request or socket is left by rows 19-21 before
    // any close can arrive. Kept so that a future change to those rows cannot leave the terminal stuck in RN
    // with no timer and no action.
    this.#currentLostInRunning(entry);
  }

  // --- input bookkeeping ---------------------------------------------------------------------------------

  /** Row 12 (RU, not awaiting the snapshot) and row 30 (RN with `current` open); row 32 otherwise. */
  #canSendInput(): boolean {
    const current = this.#current;
    if (current === null || current.isClosed) return false;
    if (this.#state === "RU") return !this.#awaitingSnapshot;
    return this.#state === "RN";
  }

  /** Design 3.4; guarded by `mounted` only (G1), since its result touches only this bookkeeping. */
  #recordStarted(): void {
    if (this.#isStartedRecorded || this.#isStartedInFlight) return;
    const now = this.#options.clock.now();
    if (this.#startedFailedAt !== null && now - this.#startedFailedAt < STARTED_RETRY_MS) return;
    this.#isStartedInFlight = true;
    const settle = (isRecorded: boolean): void => {
      if (!this.#isMounted) return;
      this.#isStartedInFlight = false;
      if (isRecorded) this.#isStartedRecorded = true;
      else this.#startedFailedAt = this.#options.clock.now();
    };
    this.#options.actions.recordLessonStarted().then(
      (result) => settle(result.kind === "recorded"),
      () => settle(false),
    );
  }
}

function recreatedNote(
  result: Extract<EnvironmentResult, { kind: "running" }>,
): EnvironmentNote | null {
  return result.isVolumeRecreated ? "volume-recreated" : null;
}

/**
 * When `isAgentKeyMissing`: connecting and running carry the flag, session-expired through its `shown`; every
 * other status is as is.
 */
function withAgentKeyNote(status: TerminalStatus, isAgentKeyMissing: boolean): TerminalStatus {
  if (!isAgentKeyMissing) return status;
  switch (status.kind) {
    case "connecting":
    case "running":
      return { ...status, isAgentKeyMissing: true };
    case "session-expired":
      // Spread, so the restart's or reset's 401 mark stays on.
      return { ...status, shown: withAgentKeyNote(status.shown, true) };
    default:
      return status;
  }
}

function renewDeadlineAt(timing: TicketTiming): number {
  if (timing.renewInMs === null) return Number.NEGATIVE_INFINITY;
  return timing.receivedAt + timing.renewInMs + RENEW_MARGIN_MS;
}

/** Row 4 and 0f: each service failure keeps its copy; anything else is a failed start. */
function failureOf(result: EnvironmentResult | OpenTerminalResult): TerminalFailure {
  switch (result.kind) {
    case "docker-down":
      return { kind: "docker-down" };
    case "image-missing":
      return { kind: "image-missing", image: result.image };
    case "rejected":
      return { kind: "rejected" };
    default:
      return { kind: "start-failed" };
  }
}
