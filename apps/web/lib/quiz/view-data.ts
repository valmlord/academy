import { type QuizFile, requiredCorrect } from "@academy/lesson-schema/schema";
import type { QuizAnswers, QuizCheck } from "./grade";

// What the browser receives about a quiz answered in one send (ADR-0009 as amended by #36): prompts and
// options always, the correct ids and explanations only once the quiz is passed or closed. Plain data, so
// the differential key guard (decide.leak.test.ts) can compare its output byte for byte.

/** The quiz check's state as the rules evaluate it (lib/progress/rules.ts). */
export interface QuizProgress {
  failedCount: number;
  hasPassed: boolean;
  isClosed: boolean;
}

/** The stored details of one answered send (check_results.details). */
export interface QuizRecord {
  attemptNumber: number;
  answers: QuizAnswers;
  correctCount: number;
  questionCount: number;
}

export type QuizState = "open" | "passed" | "closed";

export interface QuizViewOption {
  id: string;
  text: string;
}

export interface QuizViewQuestion {
  id: string;
  type: "single" | "multiple";
  prompt: string;
  options: QuizViewOption[];
}

export interface QuizReviewItem {
  questionId: string;
  correct: string[];
  explanation: string;
}

export interface QuizViewData {
  state: QuizState;
  questions: QuizViewQuestion[];
  requiredCorrect: number;
  /** The number the next send carries: the failed count plus one. */
  attemptNumber: number;
  attemptLimit: number | null;
  /** The answers of the newest record, so a reload shows them selected. */
  lastAnswers: QuizAnswers | null;
  lastCorrectCount: number | null;
  /** Null until the quiz is passed or closed. */
  review: QuizReviewItem[] | null;
}

function stateOf(progress: QuizProgress): QuizState {
  if (progress.hasPassed) return "passed";
  return progress.isClosed ? "closed" : "open";
}

/** What the browser gets about the questions in every state: no correct ids and no explanation. */
export function questionsView(quiz: QuizFile): QuizViewQuestion[] {
  return quiz.questions.map((question) => ({
    id: question.id,
    type: question.type,
    prompt: question.prompt,
    options: question.options.map((option) => ({ id: option.id, text: option.text })),
  }));
}

/** Every key and explanation; only for a state that reveals them. */
export function reviewOf(quiz: QuizFile): QuizReviewItem[] {
  return quiz.questions.map((question) => ({
    questionId: question.id,
    correct: [...question.correct],
    explanation: question.explanation,
  }));
}

export function quizViewData(
  quiz: QuizFile,
  check: QuizCheck,
  progress: QuizProgress,
  record: QuizRecord | null,
): QuizViewData {
  const state = stateOf(progress);
  return {
    state,
    questions: questionsView(quiz),
    requiredCorrect: requiredCorrect(check.passScore, quiz.questions.length),
    attemptNumber: progress.failedCount + 1,
    attemptLimit: check.attempts?.limit ?? null,
    lastAnswers: record?.answers ?? null,
    lastCorrectCount: record?.correctCount ?? null,
    review: state === "open" ? null : reviewOf(quiz),
  };
}
