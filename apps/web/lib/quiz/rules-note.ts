import {
  quizRulesAnswersNoLimitSentence,
  quizRulesAnswersSentence,
  quizRulesClosesLessonSentence,
  quizRulesClosesSentence,
  quizRulesLessonSentence,
  quizRulesScoreOnlySentence,
} from "@/lib/copy";
import type { LessonOutcome } from "@/lib/progress/rules";
import type { QuizViewData } from "./view-data";

export interface QuizRulesNoteInput {
  /** The quiz as shown; null while it failed to load. */
  quiz: Pick<QuizViewData, "state" | "attemptNumber" | "attemptLimit"> | null;
  hasPractice: boolean;
  /**
   * The lesson outcome the page read; null when the check state was not read. "passed" is what a
   * stored `completed` reads as (rules.ts `storedOutcome`).
   */
  lessonOutcome: LessonOutcome | null;
}

/**
 * The quiz rules note's text by lesson shape (design/flows/quiz.md "Quiz rules note", rows V0-V6,
 * the first that matches), or null for the rows that show none. The caller decides which view
 * shows it (question 1's only).
 */
export function quizRulesNote({
  quiz,
  hasPractice,
  lessonOutcome,
}: QuizRulesNoteInput): string | null {
  if (quiz === null || quiz.state !== "open" || quiz.attemptNumber > 1) return null;
  if (quiz.attemptLimit === null) {
    return hasPractice
      ? joined([quizRulesScoreOnlySentence, quizRulesAnswersNoLimitSentence])
      : null;
  }
  // `completed` is sticky, so the lesson clause is false for a passed lesson; it is left out when
  // the outcome was not read too, because the page cannot tell the lesson is not completed.
  const isLessonClauseTrue = lessonOutcome !== null && lessonOutcome !== "passed";
  if (!hasPractice) return isLessonClauseTrue ? quizRulesLessonSentence : null;
  return joined([
    quizRulesScoreOnlySentence,
    quizRulesAnswersSentence,
    isLessonClauseTrue ? quizRulesClosesLessonSentence : quizRulesClosesSentence,
  ]);
}

function joined(sentences: readonly string[]): string {
  return sentences.join(" ");
}
