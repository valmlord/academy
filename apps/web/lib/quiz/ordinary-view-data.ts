import { type QuizFile, requiredCorrect } from "@academy/lesson-schema/schema";
import {
  answerTo,
  canonicalOptions,
  isRightAnswer,
  type QuizAnswers,
  type QuizCheck,
  type QuizQuestion,
  quizHashOf,
} from "./grade";
import {
  type QuizRecord,
  type QuizReviewItem,
  type QuizViewQuestion,
  questionsView,
  reviewOf,
} from "./view-data";

// The one builder of what the browser receives about an ordinary quiz (ADR-0009 as amended by #782), for
// the page, both actions and every refusal, so one guard (ordinary-view.leak.test.ts) covers them all. An
// explanation leaves only for a question answered right, every key only with the result of a passed attempt.

/** The learner's open attempt, as stored. */
export interface OpenQuizAttempt {
  attemptId: string;
  answers: QuizAnswers;
  quizHash: string;
}

export interface StoredQuizRecord extends QuizRecord {
  /** The stored check_results.status, which the lesson status rests on; never recomputed from the score. */
  isPassed: boolean;
}

export interface OrdinaryQuizState {
  hasPassed: boolean;
  open: OpenQuizAttempt | null;
  newest: StoredQuizRecord | null;
}

/**
 * `isCorrect` is the verdict of the question, never of one option: after a wrong answer to a `multiple`
 * question the page cannot say which chosen option is in the key.
 */
export type CheckedQuestion =
  | { questionId: string; optionIds: string[]; isCorrect: true; explanation: string }
  | { questionId: string; optionIds: string[]; isCorrect: false };

interface ResultCounts {
  correctCount: number;
  questionCount: number;
  requiredCorrect: number;
}

export type OrdinaryQuizResult =
  | (ResultCounts & { isPassed: false })
  /** `answers` leaves out a question whose stored options no longer fit the file. */
  | (ResultCounts & { isPassed: true; answers: QuizAnswers; review: QuizReviewItem[] });

export interface OrdinaryQuizViewData {
  /** The open attempt's id, or a fresh one that is stored with the first check. */
  attemptId: string;
  hasPassed: boolean;
  questions: QuizViewQuestion[];
  /** The checked questions of the open attempt, in file order. */
  checked: CheckedQuestion[];
  /** The newest finished attempt; null while the open attempt holds an answer, also one to an older file. */
  result: OrdinaryQuizResult | null;
}

export interface AnsweredQuestion {
  question: QuizQuestion;
  optionIds: string[];
}

/**
 * The open attempt's answers against the current file, a prefix of its questions. None when the graded
 * shape changed: a mix of old and new questions has no correct grade.
 */
export function answeredQuestions(
  quiz: QuizFile,
  open: OpenQuizAttempt | null,
): AnsweredQuestion[] {
  if (open === null || open.quizHash !== quizHashOf(quiz)) return [];
  const answered: AnsweredQuestion[] = [];
  for (const question of quiz.questions) {
    const optionIds = canonicalOptions(question, answerTo(open.answers, question.id) ?? []);
    if (optionIds === null) break;
    answered.push({ question, optionIds });
  }
  return answered;
}

export function checkedQuestionOf({ question, optionIds }: AnsweredQuestion): CheckedQuestion {
  return isRightAnswer(question, optionIds)
    ? { questionId: question.id, optionIds, isCorrect: true, explanation: question.explanation }
    : { questionId: question.id, optionIds, isCorrect: false };
}

function ownAnswers(quiz: QuizFile, stored: QuizAnswers): QuizAnswers {
  return Object.fromEntries(
    quiz.questions.flatMap((question) => {
      const optionIds = canonicalOptions(question, answerTo(stored, question.id) ?? []);
      return optionIds === null ? [] : [[question.id, optionIds]];
    }),
  );
}

function resultOf(quiz: QuizFile, check: QuizCheck, record: StoredQuizRecord): OrdinaryQuizResult {
  const counts: ResultCounts = {
    correctCount: record.correctCount,
    questionCount: record.questionCount,
    // Today's passScore: the threshold of the day is not stored.
    requiredCorrect: requiredCorrect(check.passScore, record.questionCount),
  };
  return record.isPassed
    ? {
        ...counts,
        isPassed: true,
        answers: ownAnswers(quiz, record.answers),
        review: reviewOf(quiz),
      }
    : { ...counts, isPassed: false };
}

export function ordinaryQuizViewData(
  quiz: QuizFile,
  check: QuizCheck,
  state: OrdinaryQuizState,
  freshAttemptId: string,
): OrdinaryQuizViewData {
  const answered = answeredQuestions(quiz, state.open);
  // Answers to an older file count as none, but their attempt is still under way: it goes on from
  // question 1, not from the result before it. A restart leaves no answers, so there the result stays.
  const isUnderWay = state.open !== null && Object.keys(state.open.answers).length > 0;
  return {
    attemptId: state.open?.attemptId ?? freshAttemptId,
    hasPassed: state.hasPassed,
    questions: questionsView(quiz),
    checked: answered.map(checkedQuestionOf),
    result: isUnderWay || state.newest === null ? null : resultOf(quiz, check, state.newest),
  };
}
