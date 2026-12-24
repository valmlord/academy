import type { QuizFile } from "@academy/lesson-schema/schema";
import type { QuizWrite } from "./decide";
import { answerTo, canonicalOptions, gradeAnswers, type QuizCheck, quizHashOf } from "./grade";
import {
  type AnsweredQuestion,
  answeredQuestions,
  type CheckedQuestion,
  checkedQuestionOf,
  type OpenQuizAttempt,
  type OrdinaryQuizState,
  type OrdinaryQuizViewData,
  ordinaryQuizViewData,
  type StoredQuizRecord,
} from "./ordinary-view-data";
import type { QuizRecord } from "./view-data";

// The decision of one checked question under the lesson lock, pure so the leak guard runs on the code the
// action runs. Only the first unchecked question of the attempt the page was given is accepted: the page
// offers no other order, and a stale tab must not create an attempt with holes.

export interface SentQuestion {
  attemptId: string;
  questionId: string;
  optionIds: readonly string[];
}

export interface QuestionCheckInput {
  quiz: QuizFile;
  check: QuizCheck;
  state: OrdinaryQuizState;
  /** The learner's finished attempt of this quiz with the sent id; only read when no attempt is open. */
  finished: StoredQuizRecord | null;
  recordCount: number;
  sent: SentQuestion;
  freshAttemptId: string;
}

/** Whether the quiz file changed under the page, or another request of the same learner came first. */
export type RefusalReason = "quiz-changed" | "other-tab";

export type QuestionDecision =
  /** The same answer again (a double click, a retry after a lost reply): nothing is written. */
  | { kind: "replay"; verdict: CheckedQuestion; view: OrdinaryQuizViewData }
  | { kind: "refused"; reason: RefusalReason; view: OrdinaryQuizViewData }
  /** The attempt goes on: the caller stores `open`. */
  | {
      kind: "store";
      open: OpenQuizAttempt;
      verdict: CheckedQuestion;
      view: OrdinaryQuizViewData;
    }
  /** The last question: the caller writes the record under the sent id and deletes the open attempt. */
  | { kind: "finish"; write: QuizWrite; verdict: CheckedQuestion; view: OrdinaryQuizViewData };

export type QuestionCheckAnswer =
  | { kind: "answered"; view: OrdinaryQuizViewData; verdict: CheckedQuestion }
  | { kind: "refused"; view: OrdinaryQuizViewData; reason: RefusalReason };

export function decideQuestionCheck(input: QuestionCheckInput): QuestionDecision {
  const { quiz, check, state, finished, sent } = input;
  const view = (next: OrdinaryQuizState): OrdinaryQuizViewData =>
    ordinaryQuizViewData(quiz, check, next, input.freshAttemptId);
  const refused = (reason: RefusalReason): QuestionDecision => ({
    kind: "refused",
    reason,
    // A changed quiz starts at question 1, so an earlier result must not take its place.
    view: view(reason === "quiz-changed" ? { ...state, newest: null } : state),
  });

  const question = quiz.questions.find((candidate) => candidate.id === sent.questionId);
  const optionIds = question === undefined ? null : canonicalOptions(question, sent.optionIds);
  // The page only sends questions and options it was given, so input that does not fit proves a new file.
  if (question === undefined || optionIds === null) return refused("quiz-changed");
  const answer: AnsweredQuestion = { question, optionIds };
  // On a replay the current key gives the verdict. The hash guards an open attempt's key; a finished one
  // has none, so after a key change its verdict can differ from the stored score.
  const replay = (): QuestionDecision => ({
    kind: "replay",
    verdict: checkedQuestionOf(answer),
    view: view(state),
  });

  const { open } = state;
  if (open !== null && open.attemptId !== sent.attemptId) return refused("other-tab");
  if (open === null && finished !== null) {
    return holdsAnswer(finished, answer) ? replay() : refused("other-tab");
  }
  const answered = answeredQuestions(quiz, open);
  const earlier = answered.find((candidate) => candidate.question.id === question.id);
  if (earlier !== undefined) {
    return isSameChoice(earlier.optionIds, optionIds) ? replay() : refused("other-tab");
  }
  const quizHash = quizHashOf(quiz);
  if (quiz.questions[answered.length]?.id !== question.id) {
    return refused(open !== null && open.quizHash !== quizHash ? "quiz-changed" : "other-tab");
  }

  const answers = Object.fromEntries(
    [...answered, answer].map((entry) => [entry.question.id, entry.optionIds]),
  );
  const verdict = checkedQuestionOf(answer);
  if (answered.length + 1 < quiz.questions.length) {
    const next: OpenQuizAttempt = { attemptId: sent.attemptId, answers, quizHash };
    return { kind: "store", open: next, verdict, view: view({ ...state, open: next }) };
  }
  const grade = gradeAnswers(quiz, check, answers);
  const details: QuizRecord = {
    attemptNumber: input.recordCount + 1,
    answers,
    correctCount: grade.correctCount,
    questionCount: grade.questionCount,
  };
  return {
    kind: "finish",
    write: { status: grade.hasPassed ? "passed" : "failed", score: grade.score, details },
    verdict,
    view: view({
      hasPassed: state.hasPassed || grade.hasPassed,
      open: null,
      newest: { ...details, isPassed: grade.hasPassed },
    }),
  };
}

function holdsAnswer(record: StoredQuizRecord, { question, optionIds }: AnsweredQuestion): boolean {
  const stored = canonicalOptions(question, answerTo(record.answers, question.id) ?? []);
  return stored !== null && isSameChoice(stored, optionIds);
}

/** Both sides are in the question's option order (canonicalOptions). */
function isSameChoice(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((optionId, index) => optionId === right[index]);
}

/** What leaves the server: neither the write nor the hash of a decision. */
export function questionCheckAnswer(decision: QuestionDecision): QuestionCheckAnswer {
  return decision.kind === "refused"
    ? { kind: "refused", view: decision.view, reason: decision.reason }
    : { kind: "answered", view: decision.view, verdict: decision.verdict };
}
