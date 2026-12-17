import type { QuizFile } from "@academy/lesson-schema/schema";
import { gradeAnswers, type QuizAnswers, type QuizCheck, sameAnswers } from "./grade";
import { type QuizProgress, type QuizRecord, type QuizViewData, quizViewData } from "./view-data";

// The decision of one quiz send under the lesson lock (#36 design 5.3 step 6d), pure so the differential
// key guard runs on the code the send runs. Every path that writes nothing comes before the write.

export interface SentAnswers {
  attemptNumber: number;
  /** Canonical, from canonicalAnswers. */
  answers: QuizAnswers;
}

export interface QuizWrite {
  status: "passed" | "failed";
  score: number;
  details: QuizRecord;
}

export type SendDecision =
  /** A new answered send: the caller writes `write`, then returns `view`. */
  | { kind: "write"; write: QuizWrite; view: QuizViewData }
  /** The same send again (a double click, a retry after a lost response): nothing is written. */
  | { kind: "replay"; view: QuizViewData }
  /** Stale (another tab answered first) or after a pass or close: nothing is written. */
  | { kind: "refused"; view: QuizViewData };

export function decideSend(
  quiz: QuizFile,
  check: QuizCheck,
  progress: QuizProgress,
  last: QuizRecord | null,
  sent: SentAnswers,
): SendDecision {
  if (
    last !== null &&
    last.attemptNumber === sent.attemptNumber &&
    sameAnswers(last.answers, sent.answers)
  ) {
    return { kind: "replay", view: quizViewData(quiz, check, progress, last) };
  }
  if (progress.hasPassed || progress.isClosed || sent.attemptNumber !== progress.failedCount + 1) {
    return { kind: "refused", view: quizViewData(quiz, check, progress, last) };
  }
  const grade = gradeAnswers(quiz, check, sent.answers);
  const failedCount = progress.failedCount + (grade.hasPassed ? 0 : 1);
  const limit = check.attempts?.limit ?? null;
  const next: QuizProgress = {
    failedCount,
    hasPassed: grade.hasPassed,
    isClosed: !grade.hasPassed && limit !== null && failedCount >= limit,
  };
  const details: QuizRecord = {
    attemptNumber: sent.attemptNumber,
    answers: sent.answers,
    correctCount: grade.correctCount,
    questionCount: grade.questionCount,
  };
  return {
    kind: "write",
    write: { status: grade.hasPassed ? "passed" : "failed", score: grade.score, details },
    view: quizViewData(quiz, check, next, details),
  };
}
