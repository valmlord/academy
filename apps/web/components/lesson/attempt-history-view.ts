import { resultWordAndIcon } from "@/components/check-bar/check-row-view";
import type { StatusIconKind } from "@/components/status-icon";
import type { HistoryResult } from "@/lib/check-run/reads";
import { attemptSummaryNotCountedNote, attemptSummaryPassed, checkStatusWords } from "@/lib/copy";
// Types only: the builder's module reaches the rule module, which a browser bundle does not need.
import type { AttemptHistoryView, HistoryResultView } from "@/lib/progress/attempt-history";

// What the attempt history says (design/pages/lesson/acceptance.md AC57-AC63, progress.md F19): an
// attempt's summary and date, and where an `attempt` deep link sends focus. Kept apart from the
// component so these tables are tested without rendering.

/** The history's h3, the same element in the loaded and the error state. */
export const HISTORY_HEADING_ID = "history-heading";

/** A listed attempt's element: its button, or the plain item of an attempt without a result. */
export function historyAttemptElementId(attemptId: string): string {
  return `history-attempt-${attemptId}`;
}

export type HistoryStatus =
  | { kind: "loaded"; history: AttemptHistoryView }
  | { kind: "error" }
  | { kind: "unread" };

/** A 401 reads nothing: the page's own session handling owns it, and the section stays away. */
export function historyStatusOf(result: HistoryResult | null): HistoryStatus {
  if (result === null) return { kind: "unread" };
  switch (result.kind) {
    case "history":
      return { kind: "loaded", history: result.history };
    case "failed":
      return { kind: "error" };
    case "unauthenticated":
      return { kind: "unread" };
  }
}

// The three status words that say the attempt was not counted; the Copy row "attempt summary"
// counts its note by these words.
const NOT_COUNTED_WORDS: ReadonlySet<string> = new Set([
  checkStatusWords.timedOutNotCounted,
  checkStatusWords.formatError,
  checkStatusWords.runnerError,
]);

/**
 * AC59: the first match of the Copy row "attempt summary". N counts the results whose word is the
 * pass word, K those whose word is a not-counted one; any other word (a failure, a counted timeout)
 * makes the icon destructive.
 */
export function attemptSummary(results: readonly HistoryResultView[]): {
  text: string;
  icon: StatusIconKind;
} {
  const words = results.map((result) => resultWordAndIcon(result).word);
  if (words.every((word) => word === checkStatusWords.runnerError)) {
    return { text: checkStatusWords.runnerError, icon: "warning" };
  }
  const passedCount = words.filter((word) => word === checkStatusWords.passed).length;
  const notCountedCount = words.filter((word) => NOT_COUNTED_WORDS.has(word)).length;
  const passed = attemptSummaryPassed(passedCount, words.length);
  const text =
    notCountedCount === 0 ? passed : `${passed}. ${attemptSummaryNotCountedNote(notCountedCount)}`;
  if (passedCount === words.length) return { text, icon: "success" };
  const hasFailure = passedCount + notCountedCount < words.length;
  return { text, icon: hasFailure ? "destructive" : "warning" };
}

const DATE_PARTS = ["day", "month", "year", "hour", "minute"] as const;
type DatePart = (typeof DATE_PARTS)[number];

function isDatePart(type: string): type is DatePart {
  return DATE_PARTS.some((part) => part === type);
}

function dateParts(date: Date, format: Intl.DateTimeFormat): Record<DatePart, string> {
  const parts: Record<DatePart, string> = { day: "", month: "", year: "", hour: "", minute: "" };
  for (const { type, value } of format.formatToParts(date)) {
    if (isDatePart(type)) parts[type] = value;
  }
  return parts;
}

/**
 * The Copy row "attempt date and time": day, genitive month, then hours and minutes, with the year
 * after the month only when it is not `now`'s year in the same zone. Built from the value parts
 * alone: ICU's `ru` pattern puts a word between the date and the time and an abbreviation after a
 * year, which the row does not have. `timeZone` is for tests; the page passes none, so the
 * browser's zone applies.
 */
export function formatAttemptDate(startedAt: Date, now: Date, timeZone?: string): string {
  const format = new Intl.DateTimeFormat("ru-RU", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const started = dateParts(startedAt, format);
  const year = started.year === dateParts(now, format).year ? "" : ` ${started.year}`;
  return `${started.day} ${started.month}${year}, ${started.hour}:${started.minute}`;
}

export type AttemptDeepLinkTarget =
  | { kind: "none" }
  | { kind: "history-heading" }
  | { kind: "attempt-button"; attemptId: string }
  | { kind: "plain-item"; attemptId: string };

export interface AttemptDeepLinkInput {
  /** The URL's `attempt`, given once; null otherwise. */
  attempt: string | null;
  /** The checks tab is the tab shown on mount. */
  isChecksTabOnMount: boolean;
  history: HistoryStatus;
  /** The first check view's running attempt. */
  runningAttemptId: string | null;
}

/**
 * Attempt deep link rows 1-5 (design/pages/lesson/acceptance.md "Attempt deep link", whose order is
 * 7 and 6, then 4, then the disjoint 1, 2, 3, 5). `attempt` is read only with the checks tab shown
 * on mount (ia.md Navigation model); an unread history is row 6 or no state, which LessonTabs
 * handles apart. The id returned is the listed attempt's, never the URL value.
 */
export function attemptDeepLinkTarget(input: AttemptDeepLinkInput): AttemptDeepLinkTarget {
  const { attempt, history } = input;
  if (attempt === null || !input.isChecksTabOnMount || history.kind === "unread") {
    return { kind: "none" };
  }
  if (history.kind === "error") return { kind: "history-heading" };
  if (attempt === input.runningAttemptId) return { kind: "history-heading" };
  const listed = history.history.attempts.find((candidate) => candidate.attemptId === attempt);
  if (listed === undefined) return { kind: "none" };
  return listed.results.length === 0
    ? { kind: "plain-item", attemptId: listed.attemptId }
    : { kind: "attempt-button", attemptId: listed.attemptId };
}
