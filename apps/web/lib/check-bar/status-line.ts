import type { CheckStateResult } from "../check-run/reads";
import {
  checkMaintenanceStatus,
  checkResultPendingReason,
  checkRunnerErrorStatus,
  checkRunningStatus,
  checkStreamFailedStatus,
  checkStreamLostStatus,
  checksFinishedReason,
  checksPassedStatus,
  closedChecksNote,
  environmentNotRunningReason,
  environmentStartingReason,
  lastAttemptChecksNote,
  lastAttemptNote,
  lessonNotPassedStatus,
  lessonPassedCountStatus,
  lessonPassedStatus,
  quizLeftStatus,
  quizOpenChecksFinishedReason,
  runnerErrorChecksNote,
  signInAgainFirstReason,
  startEnvironmentFirstReason,
  waitForCheckReason,
} from "../copy";
import type { CheckStateView, CheckView } from "../progress/check-state";
import { isEnvironmentRunning, type TerminalStatus } from "../terminal/state";
import {
  type CheckBarPhase,
  type CheckBarStatus,
  type CheckBarView,
  RECONNECT_PHASES,
  type RefusalReread,
} from "./machine";

// The check bar's status line and controls as pure functions of what the page knows (checks.md
// "Check bar status line", "Live regions", B1-B35; ia.md R1). The page keeps the latest StatusLine
// it decided and hands its text to the status text gap; the controls read that line at once, so
// they follow the state while only the text waits for the gap (acceptance.md "Status line text").

/** The summary the line holds; the numbers are checks.md's. */
export type LineSummary =
  | "empty"
  | "running" // 1
  | "reconnecting" // 2
  | "result-unavailable" // 3
  | "runner-error" // 4
  | "lesson-passed" // 5, either form
  | "lesson-not-passed" // 6
  | "checks-count" // 7
  // In place of 7 once only the quiz is left (design/pages/lesson-practice, "quiz-left").
  | "quiz-left"
  | "environment-maintenance"; // 8

export interface StatusLine {
  summary: LineSummary;
  text: string;
}

export interface LineChange {
  line: StatusLine;
  /**
   * True for the answer to a press (B31-B33) and for an end a visibility read found (B9, B10): the
   * gap re-announces a text the line already shows.
   */
  isReannounce: boolean;
}

/** The environment as R1 reads it; `checkBarEnvironment` maps the terminal status to it. */
export type CheckBarEnvironment = "starting" | "running" | "not-running";

export interface CheckBarInput {
  view: CheckBarView;
  /** The latest line the page decided, not the text the gap has shown yet. */
  line: StatusLine;
  environment: CheckBarEnvironment;
}

export interface CheckBarDisplay {
  /** The first R1 reason of the run-checks button; null when it is enabled. */
  runChecksReason: string | null;
  isToEnvironmentShown: boolean;
  isReconnectShown: boolean;
  isOpenResultsShown: boolean;
  isSpinnerShown: boolean;
  isTimerShown: boolean;
}

const EMPTY_LINE: StatusLine = { summary: "empty", text: "" };
const RESULT_UNAVAILABLE_LINE: StatusLine = {
  summary: "result-unavailable",
  text: checkStreamFailedStatus,
};
const RUNNER_ERROR_LINE: StatusLine = { summary: "runner-error", text: checkRunnerErrorStatus };

// Phases in which the page shows the run as going: a stream is followed, reconnected, or has
// delivered the end whose read has not answered (the timer and the spinner go with that read's
// answer, B19 or B34).
const RUN_SHOWN_PHASES: ReadonlySet<CheckBarPhase> = new Set<CheckBarPhase>([
  "following",
  "reconnecting",
  "ending",
]);
// The summaries after which the open-results button is offered: the end texts 4-7, quiz-left and summary 8.
const RESULTS_SUMMARIES: ReadonlySet<LineSummary> = new Set<LineSummary>([
  "runner-error",
  "lesson-passed",
  "lesson-not-passed",
  "checks-count",
  "quiz-left",
  "environment-maintenance",
]);

/**
 * checks.md "Run composition": S3 (finished, not passed) or S12 (passed, a run would include no
 * check), only on a lesson with a counted check. Since #36 also a started lesson whose run would
 * include no check while it is not finished: every run check is passed or closed and only the quiz,
 * which never joins a run, is open. A refused press there would otherwise read as a runner error.
 */
export function isNothingToRun(state: CheckStateView): boolean {
  if (state.countedCount === 0) return false;
  return state.outcome === "not-passed" || (state.outcome !== "not-started" && !state.hasNextRun);
}

/**
 * Called only where `isNothingToRun` holds, so an open counted quiz is the one open check (ia.md
 * R1). Not on S3: a deploy can add a quiz to a lesson finished not passed, and S3 keeps
 * `checksFinishedReason` (ia.md:227-228 tie the quiz reason to in-progress and passed only).
 */
function isQuizLeftOpen(state: CheckStateView): boolean {
  if (state.outcome === "not-passed") return false;
  return state.checks.some(
    (check) => check.kind === "quiz" && check.isCounted && !check.hasPassed && !check.isClosed,
  );
}

/**
 * Every run check is green and only the quiz keeps the lesson from being passed. Not `isQuizLeftOpen`:
 * that one is asked where nothing is left to run, and a passed command check stays in the next run.
 * Neither holds the other's line back, because a closed run check is not a green one.
 */
export function isQuizLeft(state: CheckStateView): boolean {
  if (state.outcome !== "in-progress") return false;
  const listed = listedChecks(state);
  return (
    listed.length > 0 &&
    listed.every((check) => check.hasPassed) &&
    state.checks.some(
      (check) => check.kind === "quiz" && check.isCounted && !check.hasPassed && !check.isClosed,
    )
  );
}

function nothingToRunReason(state: CheckStateView): string {
  return isQuizLeftOpen(state) ? quizOpenChecksFinishedReason : checksFinishedReason;
}

/**
 * The checks the page lists and counts: the counted ones without the quiz, which has its own step. Every number of
 * the status line is about these rows, while the words follow the outcome, which the quiz takes part in.
 */
export function listedChecks(state: CheckStateView): CheckView[] {
  return state.checks.filter((check) => check.isCounted && check.kind !== "quiz");
}

/** The notes of summary 7, of quiz-left and of summary 5's second form, in checks.md's order. */
function countNotes(state: CheckStateView): string[] {
  const notes: string[] = [];
  const closedCount = listedChecks(state).filter((check) => check.isClosed).length;
  if (closedCount > 0) notes.push(closedChecksNote(closedCount));
  if (state.lastAttemptCount === 1) notes.push(lastAttemptNote);
  else if (state.lastAttemptCount > 1) notes.push(lastAttemptChecksNote(state.lastAttemptCount));
  const errorCheckCount = state.latestFinishedAttempt?.errorCheckCount ?? 0;
  if (errorCheckCount > 0) notes.push(runnerErrorChecksNote(errorCheckCount));
  return notes;
}

function withNotes(summary: string, state: CheckStateView): string {
  return [summary, ...countNotes(state)].join(". ");
}

/** Summaries 5-7 and quiz-left, from the lesson status the server reports. */
function outcomeLine(state: CheckStateView): StatusLine {
  const listed = listedChecks(state);
  const countedCount = listed.length;
  const passedCount = listed.filter((check) => check.hasPassed).length;
  if (state.outcome === "passed") {
    const text =
      passedCount === countedCount
        ? lessonPassedStatus
        : withNotes(lessonPassedCountStatus(passedCount, countedCount), state);
    return { summary: "lesson-passed", text };
  }
  if (state.outcome === "not-passed") {
    return { summary: "lesson-not-passed", text: lessonNotPassedStatus(passedCount, countedCount) };
  }
  if (isQuizLeft(state)) {
    return { summary: "quiz-left", text: withNotes(quizLeftStatus, state) };
  }
  return {
    summary: "checks-count",
    text: withNotes(checksPassedStatus(passedCount, countedCount), state),
  };
}

/**
 * The end text of the latest finished run the read reports (summaries 4-7 and quiz-left). A finished run always
 * included a check (`composeRun` never plans an empty run), so equal counts mean every
 * check errored.
 */
export function endLine(state: CheckStateView): StatusLine {
  const latest = state.latestFinishedAttempt;
  if (latest !== null && latest.errorCheckCount === latest.includedCheckIds.length) {
    return RUNNER_ERROR_LINE;
  }
  return outcomeLine(state);
}

/**
 * The line the page is rendered with (B1, B2, B3, B28): the nothing-to-run text or quiz-left, else empty. A run
 * going on load is announced when the machine follows it, so the line starts empty then.
 */
export function initialStatusLine(initial: CheckStateResult): StatusLine {
  return initial.kind === "state" ? loadLine(initial.state) : EMPTY_LINE;
}

function loadLine(state: CheckStateView): StatusLine {
  if (state.runningAttemptId !== null || !hasLineWithoutRun(state)) return EMPTY_LINE;
  return outcomeLine(state);
}

/** Whether the line says something although no run of this page has just ended. */
function hasLineWithoutRun(state: CheckStateView): boolean {
  return isNothingToRun(state) || isQuizLeft(state);
}

/**
 * B31: summary 6, 5 or 7 (7 in the third case of checks.md "Nothing to run") when the refusal read
 * shows nothing to run, else summary 4: a read that shows something to run or that the
 * nothing-to-run rule could not judge (`state`), a failed read, or no read at all (the type allows
 * it).
 */
function refusalLine(reread: RefusalReread | undefined): StatusLine {
  return reread?.kind === "nothing-to-run" ? outcomeLine(reread.state) : RUNNER_ERROR_LINE;
}

/** The line a machine status decides. */
export function statusLineChange(status: CheckBarStatus): LineChange {
  switch (status.kind) {
    case "running":
      return { line: { summary: "running", text: checkRunningStatus }, isReannounce: false };
    case "reconnecting":
      return {
        line: { summary: "reconnecting", text: checkStreamLostStatus },
        isReannounce: false,
      };
    case "stream-failed":
    case "stream-not-found":
    case "end-unreadable":
      return { line: RESULT_UNAVAILABLE_LINE, isReannounce: false };
    case "ended":
      return { line: endLine(status.state), isReannounce: status.isReannounce === true };
    case "restored":
      return { line: loadLine(status.state), isReannounce: false };
    case "start-failed":
      return { line: RUNNER_ERROR_LINE, isReannounce: true };
    case "start-refused":
      if (status.reason === "no-check-in-next-run") {
        return { line: refusalLine(status.reread), isReannounce: true };
      }
      return {
        line: { summary: "environment-maintenance", text: checkMaintenanceStatus },
        isReannounce: true,
      };
  }
}

/**
 * Whether a status may carry a progress change that the rail, the dashboard or a catalog shows,
 * so the page is rendered again from the server (#735, NV3): an end with summary 5, 6, 7 or quiz-left, and a
 * restored page's newer end. Summary 4 counts nothing (no check of the run is countable), and a
 * run that every check errored is the likeliest case of a failing infrastructure, where a page
 * render would fail too and replace a working bar. A running run, a refusal and a failed start,
 * stream or end read bring no read of a newly finished run. No `default`: a new status kind is a
 * type error here until someone decides it.
 */
export function shouldRefreshPage(status: CheckBarStatus): boolean {
  switch (status.kind) {
    case "ended":
      return endLine(status.state).summary !== "runner-error";
    case "restored":
      return true;
    case "running":
    case "reconnecting":
    case "stream-failed":
    case "stream-not-found":
    case "end-unreadable":
    case "start-failed":
    case "start-refused":
      return false;
  }
}

/**
 * B29 after B28: the first read that succeeds sets summary 6, 5 or 7 (7 in the third case of
 * checks.md "Nothing to run") when it shows nothing to run, or quiz-left, and nothing else decides the line: a
 * visibility, restore or retry read that finds no run going, published from idle to idle. On every
 * other path of a first read the line is already decided:
 * - the refusal read (from starting) and the end read (from ending) report a status;
 * - a refusal, end, visibility or restore read that finds a run going reports `running`, and so
 *   does a retry read in idle;
 * - an attach read (after a start answer, an attach or a confirmed reconnect) answered in following
 *   or reconnecting publishes the view only, while the line holds the `running` status that came
 *   with it or a later status;
 * - a retry read in starting, following, reconnecting or ending publishes the view only: the line
 *   holds summary 1 or 2, or the pending start answer or end read sets it;
 * - a visibility, retry or attach read in a reconnect phase (summary 3) reports `running` or
 *   `ended`, or, when no run has finished, publishes the view only and summary 3 stays.
 */
export function firstReadLine(previous: CheckBarView, next: CheckBarView): StatusLine | null {
  if (previous.state !== null || next.state === null) return null;
  if (previous.phase !== "idle" || next.phase !== "idle") return null;
  return hasLineWithoutRun(next.state) ? outcomeLine(next.state) : null;
}

/**
 * B35: the machine emits no status on expiry. A followed run keeps its id in the view, and its
 * result can no longer be received (summary 3); an expiry with no run followed leaves the line
 * as it is.
 */
export function sessionExpiredLine(view: CheckBarView): StatusLine | null {
  return view.attemptId === null ? null : RESULT_UNAVAILABLE_LINE;
}

/** Null (before the environment machine reports) reads as starting, its first status. */
export function checkBarEnvironment(status: TerminalStatus | null): CheckBarEnvironment {
  if (status === null) return "starting";
  if (isEnvironmentRunning(status)) return "running";
  const shown = status.kind === "session-expired" ? status.shown : status;
  return shown.kind === "starting" ? "starting" : "not-running";
}

/** ia.md R1, one reason at a time in its order. */
function runChecksReason(input: CheckBarInput): string | null {
  const { view } = input;
  // start() acts only in idle, so a pending start answer also disables the button.
  if (view.phase === "starting" || RUN_SHOWN_PHASES.has(view.phase)) return waitForCheckReason;
  const isResultLost =
    RECONNECT_PHASES.has(view.phase) ||
    (view.phase === "session-expired" && view.attemptId !== null);
  if (isResultLost) return checkResultPendingReason;
  if (view.state !== null && isNothingToRun(view.state)) return nothingToRunReason(view.state);
  // R1 order: after the two nothing-to-run reasons (signing in would not enable the button there
  // either), before the environment reasons: before signing in nothing else enables it, so no
  // environment button.
  if (view.phase === "session-expired") return signInAgainFirstReason;
  if (input.environment === "starting") return environmentStartingReason;
  if (input.environment === "not-running") return startEnvironmentFirstReason;
  return null;
}

/**
 * ia.md R1, the restart and reset items of the actions menu. `view` is null on a page without a
 * check bar. `isMaintenanceUnauthenticated`: a restart's or reset's own request was answered 401.
 */
export function actionsDisabledReason(
  view: CheckBarView | null,
  environment: CheckBarEnvironment,
  isMaintenanceUnauthenticated: boolean,
): string | null {
  if (view !== null && RUN_SHOWN_PHASES.has(view.phase)) return waitForCheckReason;
  // R1 order: after the wait-for-check reason, before the environment reasons: before signing in
  // nothing else enables the items.
  if (isMaintenanceUnauthenticated) return signInAgainFirstReason;
  return environment === "running" ? null : environmentNotRunningReason;
}

/**
 * The page shows the run as going: the spinner, the timer and the checks tab's running name (AC6).
 * In these phases the line holds summary 1 or 2: `following` is entered with `running`,
 * `reconnecting` with `reconnecting`, and `ending` keeps the line the stream left until the end
 * read answers.
 */
export function isRunShown(view: CheckBarView): boolean {
  return RUN_SHOWN_PHASES.has(view.phase);
}

export function checkBarDisplay(input: CheckBarInput): CheckBarDisplay {
  const reason = runChecksReason(input);
  const isShown = isRunShown(input.view);
  return {
    runChecksReason: reason,
    isToEnvironmentShown: reason === startEnvironmentFirstReason,
    isReconnectShown: RECONNECT_PHASES.has(input.view.phase),
    isOpenResultsShown: RESULTS_SUMMARIES.has(input.line.summary),
    isSpinnerShown: isShown,
    isTimerShown: isShown && input.view.runStartedAt !== null,
  };
}
