/**
 * The largest quiz still shown one question per screen; a longer one gets the exam screen. A
 * heuristic of design/flows/frame-and-steps.md A525-6, not contract data: ordinary quizzes have
 * 5-10 questions and the mock exams 35. Revisit when a quiz of 11-20 questions appears
 * (design/flows/ia.md FU42).
 */
export const QUIZ_EXAM_SCREEN_ABOVE = 12;

export type QuizMode = "ordinary" | "exam";

export function quizModeOf(questionCount: number): QuizMode {
  return questionCount > QUIZ_EXAM_SCREEN_ABOVE ? "exam" : "ordinary";
}
