import type { QuizReviewEntry, QuizView } from "@/lib/quiz/view";

// Numbers and rules the exam screen derives from the quiz view and the learner's answers (#521 design 3).
// Indexes are 0-based: question I of the copy is index I - 1.

export type QuizAnswers = Readonly<Record<string, readonly string[]>>;

function isAnswered(answers: QuizAnswers, questionId: string): boolean {
  return (answers[questionId] ?? []).length > 0;
}

export function answeredCount(view: QuizView, answers: QuizAnswers): number {
  return view.questions.filter((question) => isAnswered(answers, question.id)).length;
}

export function unansweredIndexes(view: QuizView, answers: QuizAnswers): number[] {
  return view.questions.flatMap((question, index) =>
    isAnswered(answers, question.id) ? [] : [index],
  );
}

export function flaggedIndexes(view: QuizView, flags: ReadonlySet<string>): number[] {
  return view.questions.flatMap((question, index) => (flags.has(question.id) ? [index] : []));
}

/**
 * The exam's retry line, its secondary send and its "Пройти заново": after a failed attempt of an open
 * exam, never after a refusal.
 */
export function isRetryShown(view: QuizView, isRefused: boolean): boolean {
  return view.state === "open" && view.lastCorrectCount !== null && !isRefused;
}

/** The navigator: only while the quiz is open, never in the review or with the load error. */
export function isNavigatorShown(view: QuizView | null): boolean {
  return view?.state === "open";
}

/** One rule for the verdict and the wrong count: only the exact set of correct options is right. */
export function isExactAnswer(chosen: readonly string[], correct: readonly string[]): boolean {
  return chosen.length === correct.length && correct.every((id) => chosen.includes(id));
}

export function isWrongAnswer(answers: QuizAnswers, entry: QuizReviewEntry): boolean {
  return !isExactAnswer(answers[entry.questionId] ?? [], entry.correct);
}

/** W of "Неверные: W"; 0 before the review exists. */
export function wrongCount(view: Pick<QuizView, "review">, answers: QuizAnswers): number {
  return (view.review ?? []).filter((entry) => isWrongAnswer(answers, entry)).length;
}
