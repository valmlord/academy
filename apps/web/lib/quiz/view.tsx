import type { ReactNode } from "react";
import { QuizInlineMarkdown, QuizMarkdown } from "@/components/quiz/quiz-markdown";
import { codeBlockLabel, quizPromptCodeLabel } from "@/lib/copy";
import type { QuizSendResult } from "./send";
import type { QuizViewData } from "./view-data";

// What the quiz panel renders: QuizViewData with every Markdown string rendered on the server. Its
// only input is QuizViewData, so nothing here can reach a key or explanation the data does not hold.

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

export function toQuizView(data: QuizViewData): QuizView {
  return {
    ...data,
    questions: data.questions.map((question) => ({
      id: question.id,
      type: question.type,
      prompt: <QuizMarkdown markdown={question.prompt} codeLabel={quizPromptCodeLabel} />,
      options: question.options.map((option) => ({
        id: option.id,
        text: <QuizInlineMarkdown markdown={option.text} />,
      })),
    })),
    review:
      data.review?.map((entry) => ({
        questionId: entry.questionId,
        correct: entry.correct,
        explanation: <QuizMarkdown markdown={entry.explanation} codeLabel={codeBlockLabel} />,
      })) ?? null,
  };
}

export function toQuizAnswer(result: QuizSendResult): QuizAnswer {
  if (result.kind === "answered" || result.kind === "refused") {
    return { kind: result.kind, view: toQuizView(result.view) };
  }
  return result;
}
