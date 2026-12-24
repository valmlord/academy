import { quizRulesLessonSentence } from "@/lib/copy";
import type { LessonOutcome } from "@/lib/progress/rules";
import type { QuizViewData } from "./view-data";

export interface QuizRulesNoteInput {
  /** The exam as shown. */
  quiz: Pick<QuizViewData, "state" | "attemptNumber" | "attemptLimit">;
  /**
   * The lesson outcome the page read; null when the check state was not read. "passed" is what a
   * stored `completed` reads as (rules.ts `storedOutcome`).
   */
  lessonOutcome: LessonOutcome | null;
}

/**
 * The exam's rules note before its first send (design/flows/quiz.md "Quiz rules note", rows V2 and
 * V3), or null. The caller decides which view shows it (question 1's only).
 */
export function quizRulesNote({ quiz, lessonOutcome }: QuizRulesNoteInput): string | null {
  if (quiz.state !== "open" || quiz.attemptNumber > 1 || quiz.attemptLimit === null) return null;
  // `completed` is sticky, so the sentence is false for a passed lesson; it is left out when the
  // outcome was not read too, because the page cannot tell the lesson is not completed.
  const isLessonOpen = lessonOutcome !== null && lessonOutcome !== "passed";
  return isLessonOpen ? quizRulesLessonSentence : null;
}
