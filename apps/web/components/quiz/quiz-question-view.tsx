"use client";

import { Flag } from "lucide-react";
import type { ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { Toggle } from "@/components/ui/toggle";
import { quizFlagLabel, quizNextLabel, quizPreviousLabel, quizToSummaryLabel } from "@/lib/copy";
import type { QuizViewQuestion } from "@/lib/quiz/view";
import { QuizQuestion } from "./quiz-question";

/** The question view's id: the focus moves look its heading and first option up inside it. */
export const QUIZ_QUESTION_VIEW_ID = "quiz-question-view";

export interface QuizQuestionViewProps {
  question: QuizViewQuestion;
  /** 0-based. */
  index: number;
  total: number;
  chosen: readonly string[];
  isFlagged: boolean;
  isLocked: boolean;
  isMessageShown: boolean;
  onChoose(optionIds: string[]): void;
  onToggleFlag(): void;
  onPrevious(): void;
  /** "Далее", or "К отправке" on the last question. */
  onNext(): void;
}

// The question view (quiz.md "Views and navigation (#517)", README "Exam screen"): one question on the card
// surface, then the footer with "Отметить вопрос" first and "Назад" / "Далее" on the right. The flag's label
// never changes; its pressed state is aria-pressed and a filled flag.
export function QuizQuestionView({
  question,
  index,
  total,
  chosen,
  isFlagged,
  isLocked,
  isMessageShown,
  onChoose,
  onToggleFlag,
  onPrevious,
  onNext,
}: QuizQuestionViewProps): ReactElement {
  const isLast = index === total - 1;
  return (
    <div id={QUIZ_QUESTION_VIEW_ID} className="question-card">
      <QuizQuestion
        question={question}
        index={index + 1}
        total={total}
        chosen={chosen}
        isLocked={isLocked}
        isMessageShown={isMessageShown}
        onChoose={onChoose}
      />
      <div className="quiz-footer">
        <Toggle variant="outline" pressed={isFlagged} onPressedChange={onToggleFlag}>
          <Flag
            aria-hidden
            data-filled={isFlagged}
            className="data-[filled=true]:fill-current data-[filled=true]:text-warning"
          />
          {quizFlagLabel}
        </Toggle>
        <div className="quiz-footer-nav">
          {index === 0 ? null : (
            <Button type="button" variant="secondary" onClick={onPrevious}>
              {quizPreviousLabel}
            </Button>
          )}
          <Button type="button" onClick={onNext}>
            {isLast ? quizToSummaryLabel : quizNextLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
