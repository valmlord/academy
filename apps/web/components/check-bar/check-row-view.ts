import {
  checkClosedNote,
  checkRunningTime,
  checkStatusWords,
  checkTimeoutLimit,
  failedAttemptsCounter,
  lastAttemptNote,
  openQuizLabel,
  passedThenFailedNote,
  passedThenRunnerErrorNote,
  quizNotSentWord,
  takeQuizLabel,
} from "@/lib/copy";
// Types only: check-state.ts is a server module, and a value import would bring the database
// package into the browser bundle.
import type { AttemptCheckView, CheckView, ResultView } from "@/lib/progress/check-state";
import type { StatusIconKind } from "../status-icon";

// What one row of the checks tab says (design/flows/checks.md "Status of one check" and "Check row
// fields"): the word, its icon, the meta items and the open panel's items. Kept apart from the
// component so those tables are tested without rendering.
// The attempt history's panels take the word and icon of one result from here too.

export interface CheckRowInput {
  /** A counted check of the last check-state read; the caller filters by `isCounted`. */
  check: CheckView;
  /**
   * The check's entry in the run; undefined when the run does not include it or there is no run.
   */
  attemptCheck: AttemptCheckView | undefined;
  /** Epoch milliseconds; read only for a running row, which shows no time while it is null. */
  now: number | null;
}

export interface RowMetaItem {
  kind: "running-time" | "timeout-limit" | "last-attempt";
  text: string;
}

export interface RowPanelItem {
  kind:
    | "closed-note"
    | "sticky-pass-note"
    | "grader-message"
    | "raw-error"
    | "attempt-counter"
    | "take-quiz";
  text: string;
}

/** Both lists are in display order, and a kind occurs at most once in each. */
export interface CheckRowView {
  icon: StatusIconKind;
  word: string;
  meta: readonly RowMetaItem[];
  panel: readonly RowPanelItem[];
}

type CheckStatus = keyof typeof checkStatusWords;

const STATUS_ICONS: Record<CheckStatus, StatusIconKind> = {
  notRun: "muted",
  queued: "queued",
  running: "running",
  passed: "success",
  failed: "destructive",
  timedOut: "warning",
  timedOutNotCounted: "warning",
  formatError: "warning",
  runnerError: "warning",
  closed: "closed",
};

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

export function checkRowView(input: CheckRowInput): CheckRowView {
  const { check, attemptCheck } = input;
  const result = latestKnownResult(check, attemptCheck);
  const hasPassed = hasCheckPassed(check, result);
  const status = checkStatus(check, attemptCheck, result, hasPassed);
  const isQuiz = check.kind === "quiz";
  return {
    icon: STATUS_ICONS[status],
    // quiz.md "Quiz check row in Проверки": a quiz is answered, never run.
    word: isQuiz && status === "notRun" ? quizNotSentWord : checkStatusWords[status],
    meta: metaItems(input, status, hasPassed),
    panel: isQuiz ? quizPanelItems(check, hasPassed) : panelItems(check, status, result),
  };
}

/**
 * The link to the quiz step in every state: it is the panel's only item, and a passed or closed quiz
 * has its result there. No counter: an ordinary quiz has no limit to count towards. No closed note: it
 * speaks of the working folder and the environment, which a quiz does not use.
 */
function quizPanelItems(check: CheckView, hasPassed: boolean): RowPanelItem[] {
  const isDone = hasPassed || check.isClosed;
  return [{ kind: "take-quiz", text: isDone ? openQuizLabel : takeQuizLabel }];
}

/**
 * The later of the run's result and the read's: a read can already hold a newer run's result while
 * the page still has the entries of the run it follows.
 */
export function latestKnownResult(
  check: CheckView,
  attemptCheck: AttemptCheckView | undefined,
): ResultView | null {
  const runResult = attemptCheck?.result ?? null;
  const readResult = check.latestResult;
  if (runResult === null) return readResult;
  if (readResult === null) return runResult;
  return runResult.finishedAt.getTime() >= readResult.finishedAt.getTime() ? runResult : readResult;
}

function hasCheckPassed(check: CheckView, result: ResultView | null): boolean {
  if (check.hasPassed || result?.status === "passed") return true;
  // A failure that did not count and is not a format error is taken as a sign of an earlier pass.
  // In the run's entry that is an inference with two possible causes: the check passed before this
  // result and the last read missed it (another tab, for example), or the check was renamed,
  // removed or changed in kind after the run started, and then it may never have passed. The
  // result does not say which.
  return result?.status === "failed" && !result.isCounted && !result.isFormatError;
}

/** The order of checks.md "Status of one check": the first that holds is the row's one word. */
function checkStatus(
  check: CheckView,
  attemptCheck: AttemptCheckView | undefined,
  result: ResultView | null,
  hasPassed: boolean,
): CheckStatus {
  if (attemptCheck?.state === "queued") return "queued";
  if (attemptCheck?.state === "running") return "running";
  if (check.isClosed) return "closed";
  if (hasPassed) return "passed";
  if (result === null) return "notRun";
  return resultStatus(result);
}

type ResultStatusInput = Pick<ResultView, "status" | "isFormatError" | "isCounted">;

/**
 * What one stored result says on its own, without the row's sticky pass: an attempt panel shows
 * each result as it was (design/pages/lesson/acceptance.md AC61).
 */
export function resultWordAndIcon(result: ResultStatusInput): {
  word: string;
  icon: StatusIconKind;
} {
  const status = resultStatus(result);
  return { word: checkStatusWords[status], icon: STATUS_ICONS[status] };
}

function resultStatus(result: ResultStatusInput): CheckStatus {
  switch (result.status) {
    case "passed":
      return "passed";
    case "failed":
      return result.isFormatError ? "formatError" : "failed";
    case "timeout":
      return result.isCounted ? "timedOut" : "timedOutNotCounted";
    case "error":
      return "runnerError";
  }
}

function metaItems(
  { check, attemptCheck, now }: CheckRowInput,
  status: CheckStatus,
  hasPassed: boolean,
): RowMetaItem[] {
  const items: RowMetaItem[] = [];
  if (check.timeoutSec !== null) {
    const limit = minutesAndSeconds(check.timeoutSec);
    const startedAt = attemptCheck?.runningStartedAt ?? null;
    if (status === "running" && startedAt !== null && now !== null) {
      const elapsed = minutesAndSeconds(elapsedSeconds(startedAt, now));
      items.push({ kind: "running-time", text: checkRunningTime(elapsed, limit) });
    }
    if (status === "timedOut" || status === "timedOutNotCounted") {
      items.push({ kind: "timeout-limit", text: checkTimeoutLimit(limit) });
    }
  }
  if (isOnLastAttempt(check, hasPassed)) {
    items.push({ kind: "last-attempt", text: lastAttemptNote });
  }
  return items;
}

/**
 * Asks about the check, not the row's word: "В очереди" and "Идёт" hide that a check has passed or
 * is closed, and such a check has no last attempt to warn about.
 */
function isOnLastAttempt(check: CheckView, hasPassed: boolean): boolean {
  if (hasPassed || check.isClosed || check.attemptLimit === null) return false;
  return check.attemptLimit - check.failedCount === 1;
}

function panelItems(
  check: CheckView,
  status: CheckStatus,
  result: ResultView | null,
): RowPanelItem[] {
  const counter: RowPanelItem = {
    kind: "attempt-counter",
    text: failedAttemptsCounter(check.failedCount, check.attemptLimit),
  };
  // The last result is about files that are being graded again.
  if (status === "queued" || status === "running") return [counter];

  const items: RowPanelItem[] = [];
  if (status === "closed") items.push({ kind: "closed-note", text: checkClosedNote });
  if (result !== null) {
    const isRunnerError = result.status === "error";
    if (status === "passed" && result.status !== "passed") {
      const text = isRunnerError ? passedThenRunnerErrorNote : passedThenFailedNote;
      items.push({ kind: "sticky-pass-note", text });
    }
    // A grader that prints an empty line leaves "\n", which would draw an empty box. The trim only
    // tests: the message is shown as the grader wrote it.
    if (result.details !== null && result.details.trim() !== "") {
      items.push({ kind: "grader-message", text: result.details });
    }
    if (isRunnerError && status !== "closed" && result.rawError !== null) {
      items.push({ kind: "raw-error", text: result.rawError });
    }
  }
  items.push(counter);
  return items;
}

/** Never negative: the start is the server's time, and this browser's clock may be behind it. */
function elapsedSeconds(startedAt: Date, now: number): number {
  return Math.max(0, (now - startedAt.getTime()) / MS_PER_SECOND);
}

/** M:SS in whole seconds, rounded down; the minutes grow past 59, so 75 minutes are "75:00". */
function minutesAndSeconds(totalSeconds: number): string {
  const wholeSeconds = Math.floor(totalSeconds);
  const minutes = Math.floor(wholeSeconds / SECONDS_PER_MINUTE);
  const seconds = String(wholeSeconds % SECONDS_PER_MINUTE).padStart(2, "0");
  return `${minutes}:${seconds}`;
}
