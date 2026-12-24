import type { CheckResultStatus } from "@academy/db";
import type { Lesson } from "@academy/lesson-schema/schema";
import type { AttemptFact, LessonEvaluation, ResultEvaluation } from "./rules";

// The attempt history of one learner's lesson, runs and quiz sends, built from the same snapshot as the
// check state. Pure: type imports only, no I/O and no clock. Every field is copied by name, so no grader
// field, no cost and no quiz answer reaches a browser through a spread.

/**
 * progress.md A72-5 expects tens of attempts per lesson and names 100 as the point to revisit. The bound
 * keeps the page payload and each re-read finite, since one result message alone may hold 64 Ki UTF-16
 * units (MESSAGE_MAX_UTF16_UNITS). Numbers stay absolute because they come from the full order.
 */
export const HISTORY_LISTED_RECORDS_MAX = 100;

export interface QuizCountsView {
  correctCount: number;
  questionCount: number;
}

/** The key of a result's quiz counts, the attempt and check pair the rule module keys results by. */
export function quizCountsKey(attemptId: string, checkId: string): string {
  return `${attemptId}\n${checkId}`;
}

export interface HistoryResultView {
  checkId: string;
  /** Null: the check is no longer in the lesson. */
  title: string | null;
  status: CheckResultStatus;
  isCounted: boolean;
  isFormatError: boolean;
  message: string | null;
  rawError: string | null;
  /** A quiz result's C and Q of that send; null for any other kind and for stored details that do not parse. */
  quizCounts: QuizCountsView | null;
}

export interface HistoryAttemptView {
  attemptId: string;
  /** Its place among every record of the lesson, quiz records and a running run included. */
  number: number;
  startedAt: Date;
  results: HistoryResultView[];
}

export interface AttemptHistoryView {
  /**
   * Finished attempt records, runs and quiz sends, the newest HISTORY_LISTED_RECORDS_MAX first.
   */
  attempts: HistoryAttemptView[];
}

function toHistoryResult(
  result: ResultEvaluation,
  titles: ReadonlyMap<string, string>,
  quizCounts: ReadonlyMap<string, QuizCountsView>,
): HistoryResultView {
  return {
    checkId: result.checkId,
    title: titles.get(result.checkId) ?? null,
    status: result.status,
    isCounted: result.isCounted,
    isFormatError: result.isFormatError,
    message: result.message,
    rawError: result.rawError,
    quizCounts:
      result.checkKind === "quiz"
        ? (quizCounts.get(quizCountsKey(result.attemptId, result.checkId)) ?? null)
        : null,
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
 * `attempts` in the order loadLessonFacts reads them (started_at, then id), so a record's number
 * never changes once it is shown. Every finished attempt record is listed, runs and quiz sends, up to
 * HISTORY_LISTED_RECORDS_MAX newest; their results are the evaluation's, the missing ones of a finished
 * attempt included. `quizCounts` is keyed by quizCountsKey.
 */
export function toAttemptHistory(
  lesson: Pick<Lesson, "checks">,
  attempts: readonly AttemptFact[],
  evaluation: Pick<LessonEvaluation, "results">,
  quizCounts: ReadonlyMap<string, QuizCountsView>,
): AttemptHistoryView {
  const titles = new Map(lesson.checks.map((check) => [check.id, check.title]));
  const positions = new Map(lesson.checks.map((check, index) => [check.id, index]));
  const listed: HistoryAttemptView[] = [];
  attempts.forEach((attempt, index) => {
    if (attempt.status === "running") return;
    const results = evaluation.results
      .filter((result) => result.attemptId === attempt.attemptId)
      .map((result) => toHistoryResult(result, titles, quizCounts))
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
