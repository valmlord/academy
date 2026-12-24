import type { ReactNode } from "react";
import { QuizInlineMarkdown, QuizMarkdown } from "@/components/quiz/quiz-markdown";
import { codeBlockLabel, quizPromptCodeLabel } from "@/lib/copy";
import type { QuestionCheckResult } from "./check-question";
import type { RefusalReason } from "./decide-question";
import type {
  CheckedQuestion,
  OrdinaryQuizResult,
  OrdinaryQuizViewData,
} from "./ordinary-view-data";
import type { LessonQuizData } from "./read";
import type { QuizRestartResult } from "./restart";
import type { QuizSendResult } from "./send";
import type {
  QuizViewQuestion as QuestionData,
  QuizReviewItem,
  QuizState,
  QuizViewData,
} from "./view-data";

// What the quiz page renders: QuizViewData or OrdinaryQuizViewData with every Markdown string rendered on
// the server. They are its only inputs, so nothing here can reach a key or explanation the data does not
// hold.

export interface QuizViewQuestion {
  id: string;
  type: "single" | "multiple";
  prompt: ReactNode;
  options: { id: string; text: ReactNode }[];
}

export interface QuizReviewEntry {
  questionId: string;
  correct: string[];
  explanation: ReactNode;
}

export interface QuizView extends Omit<QuizViewData, "questions" | "review"> {
  questions: QuizViewQuestion[];
  review: QuizReviewEntry[] | null;
}

/** sendQuizAnswers' answer to the browser: QuizSendResult with the view rendered. */
export type QuizAnswer =
  | { kind: "answered" | "refused"; view: QuizView }
  | { kind: "invalid" | "unauthenticated" | "failed" };

type WithRenderedExplanation<T> = T extends { explanation: string }
  ? Omit<T, "explanation"> & { explanation: ReactNode }
  : T;
type WithRenderedReview<T> = T extends { review: QuizReviewItem[] }
  ? Omit<T, "review"> & { review: QuizReviewEntry[] }
  : T;

export type CheckedQuestionView = WithRenderedExplanation<CheckedQuestion>;
export type OrdinaryQuizResultView = WithRenderedReview<OrdinaryQuizResult>;

export interface OrdinaryQuizView
  extends Omit<OrdinaryQuizViewData, "questions" | "checked" | "result"> {
  questions: QuizViewQuestion[];
  checked: CheckedQuestionView[];
  result: OrdinaryQuizResultView | null;
}

/** readLessonQuiz's answer to the browser: the quiz in its mode, rendered. */
export type LessonQuizView =
  | { mode: "exam"; view: QuizView }
  | { mode: "ordinary"; view: OrdinaryQuizView };

/** The quiz state the rail shows: an ordinary quiz stays passed whatever later attempts end in. */
export function quizStateOf(quiz: LessonQuizView): QuizState {
  if (quiz.mode === "exam") return quiz.view.state;
  return quiz.view.hasPassed ? "passed" : "open";
}

/** checkQuizQuestion's answer to the browser: QuestionCheckResult with the view and the verdict rendered. */
export type QuestionAnswer =
  | { kind: "answered"; view: OrdinaryQuizView; verdict: CheckedQuestionView }
  | { kind: "refused"; view: OrdinaryQuizView; reason: RefusalReason }
  | { kind: "invalid" | "unauthenticated" | "failed" };

/** restartQuiz's answer to the browser: QuizRestartResult with the view rendered. */
export type RestartAnswer =
  | { kind: "restarted" | "refused"; view: OrdinaryQuizView }
  | { kind: "invalid" | "unauthenticated" | "failed" };

function toQuestionView(question: QuestionData): QuizViewQuestion {
  return {
    id: question.id,
    type: question.type,
    prompt: <QuizMarkdown markdown={question.prompt} codeLabel={quizPromptCodeLabel} />,
    options: question.options.map((option) => ({
      id: option.id,
      text: <QuizInlineMarkdown markdown={option.text} />,
    })),
  };
}

function toExplanation(markdown: string): ReactNode {
  return <QuizMarkdown markdown={markdown} codeLabel={codeBlockLabel} />;
}

function toReviewEntry(entry: QuizReviewItem): QuizReviewEntry {
  return {
    questionId: entry.questionId,
    correct: entry.correct,
    explanation: toExplanation(entry.explanation),
  };
}

export function toQuizView(data: QuizViewData): QuizView {
  return {
    ...data,
    questions: data.questions.map(toQuestionView),
    review: data.review?.map(toReviewEntry) ?? null,
  };
}

function toCheckedQuestionView(checked: CheckedQuestion): CheckedQuestionView {
  return checked.isCorrect
    ? { ...checked, explanation: toExplanation(checked.explanation) }
    : checked;
}

function toResultView(result: OrdinaryQuizResult): OrdinaryQuizResultView {
  return result.isPassed ? { ...result, review: result.review.map(toReviewEntry) } : result;
}

export function toOrdinaryQuizView(data: OrdinaryQuizViewData): OrdinaryQuizView {
  return {
    ...data,
    questions: data.questions.map(toQuestionView),
    checked: data.checked.map(toCheckedQuestionView),
    result: data.result === null ? null : toResultView(data.result),
  };
}

export function toLessonQuizView(quiz: LessonQuizData): LessonQuizView {
  return quiz.mode === "exam"
    ? { mode: "exam", view: toQuizView(quiz.view) }
    : { mode: "ordinary", view: toOrdinaryQuizView(quiz.view) };
}

export function toQuestionAnswer(result: QuestionCheckResult): QuestionAnswer {
  switch (result.kind) {
    case "answered":
      return {
        kind: "answered",
        view: toOrdinaryQuizView(result.view),
        verdict: toCheckedQuestionView(result.verdict),
      };
    case "refused":
      return { kind: "refused", view: toOrdinaryQuizView(result.view), reason: result.reason };
    default:
      return result;
  }
}

export function toRestartAnswer(result: QuizRestartResult): RestartAnswer {
  if (result.kind === "restarted" || result.kind === "refused") {
    return { kind: result.kind, view: toOrdinaryQuizView(result.view) };
  }
  return result;
}

export function toQuizAnswer(result: QuizSendResult): QuizAnswer {
  if (result.kind === "answered" || result.kind === "refused") {
    return { kind: result.kind, view: toQuizView(result.view) };
  }
  return result;
}
