import type { CheckResultStatus } from "@academy/db";
import type { Lesson } from "@academy/lesson-schema/schema";
import {
  type AttemptFact,
  isRunAttempt,
  type LessonEvaluation,
  type ResultEvaluation,
} from "./rules";

// The attempt history of one learner's lesson, its runs, built from the same snapshot as the check state; a
// quiz send is not listed, the quiz step shows it. Pure: no I/O and no clock. Every field is copied by name, so no grader
// field, no cost and no quiz answer reaches a browser through a spread.

/**
 * progress.md A72-5 expects tens of attempts per lesson and names 100 as the point to revisit. The bound
 * keeps the page payload and each re-read finite, since one result message alone may hold 64 Ki UTF-16
 * units (MESSAGE_MAX_UTF16_UNITS). Numbers stay absolute because they come from the full order.
 */
export const HISTORY_LISTED_RECORDS_MAX = 100;

export interface HistoryResultView {
  checkId: string;
  /** Null: the check is no longer in the lesson. */
  title: string | null;
  status: CheckResultStatus;
  isCounted: boolean;
  isFormatError: boolean;
  message: string | null;
  rawError: string | null;
}

export interface HistoryAttemptView {
  attemptId: string;
  /** Its place among every run of the lesson, a running one included. */
  number: number;
  startedAt: Date;
  results: HistoryResultView[];
}

export interface AttemptHistoryView {
  /** Finished runs, the newest HISTORY_LISTED_RECORDS_MAX first. */
  attempts: HistoryAttemptView[];
}

function toHistoryResult(
  result: ResultEvaluation,
  titles: ReadonlyMap<string, string>,
): HistoryResultView {
  return {
    checkId: result.checkId,
    title: titles.get(result.checkId) ?? null,
    status: result.status,
    isCounted: result.isCounted,
    isFormatError: result.isFormatError,
    message: result.message,
    rawError: result.rawError,
  };
}

/** Lesson order first; a check the lesson no longer has goes after them, by id. */
function byLessonOrder(
  positions: ReadonlyMap<string, number>,
): (a: HistoryResultView, b: HistoryResultView) => number {
  return (a, b) => {
    const left = positions.get(a.checkId);
    const right = positions.get(b.checkId);
    if (left !== undefined && right !== undefined) return left - right;
    if (left !== undefined) return -1;
    if (right !== undefined) return 1;
    if (a.checkId === b.checkId) return 0;
    return a.checkId < b.checkId ? -1 : 1;
  };
}

/**
 * `attempts` in the order loadLessonFacts reads them (started_at, then id), so a run's number never
 * changes once it is shown. Quiz records are dropped before the numbering, so the numbers have no gap for
 * one. Every finished run is listed, up to HISTORY_LISTED_RECORDS_MAX newest; their results are the
 * evaluation's, the missing ones of a finished attempt included.
 */
export function toAttemptHistory(
  lesson: Pick<Lesson, "checks">,
  attempts: readonly AttemptFact[],
  evaluation: Pick<LessonEvaluation, "results">,
): AttemptHistoryView {
  const titles = new Map(lesson.checks.map((check) => [check.id, check.title]));
  const positions = new Map(lesson.checks.map((check, index) => [check.id, index]));
  const listed: HistoryAttemptView[] = [];
  attempts.filter(isRunAttempt).forEach((attempt, index) => {
    if (attempt.status === "running") return;
    const results = evaluation.results
      .filter((result) => result.attemptId === attempt.attemptId)
      .map((result) => toHistoryResult(result, titles))
      .sort(byLessonOrder(positions));
    listed.push({
      attemptId: attempt.attemptId,
      number: index + 1,
      startedAt: attempt.startedAt,
      results,
    });
  });
  return { attempts: listed.reverse().slice(0, HISTORY_LISTED_RECORDS_MAX) };
}
