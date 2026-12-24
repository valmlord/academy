import { isRetryShown } from "@/components/quiz/quiz-derive";
import { quizPassedTitle, quizRestartAfterSendReason, quizRestartClosedReason } from "@/lib/copy";
import type { LessonQuizView } from "./view";

export interface ExamSendState {
  isRefused: boolean;
  isSending: boolean;
}

/** What a page load shows: nothing sent from this page yet. */
const NOTHING_SENT: ExamSendState = { isRefused: false, isSending: false };

/**
 * Why "Пройти заново" does nothing now, or null when it acts. An ordinary quiz starts again at any
 * moment; an exam only where its failed send may be repeated.
 */
export function restartDisabledReason(
  quiz: LessonQuizView,
  send: ExamSendState = NOTHING_SENT,
): string | null {
  if (quiz.mode === "ordinary") return null;
  if (quiz.view.state === "passed") return quizPassedTitle;
  if (quiz.view.state === "closed") return quizRestartClosedReason;
  const isRetryOpen = isRetryShown(quiz.view, send.isRefused) && !send.isSending;
  return isRetryOpen ? null : quizRestartAfterSendReason;
}
