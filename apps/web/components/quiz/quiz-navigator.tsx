"use client";

import { Flag } from "lucide-react";
import { type KeyboardEvent, type ReactElement, useId } from "react";
import { Button } from "@/components/ui/button";
import {
  quizNavItemLabel,
  quizNavigatorTitle,
  quizNavLegend,
  quizToSummaryLabel,
} from "@/lib/copy";
import type { QuizViewQuestion } from "@/lib/quiz/view";
import type { QuizAnswers } from "./quiz-derive";
import type { QuizShown } from "./use-quiz-session";

export interface QuizNavigatorProps {
  questions: readonly QuizViewQuestion[];
  answers: QuizAnswers;
  flags: ReadonlySet<string>;
  shown: QuizShown;
  /** While a send is going every item is aria-disabled (AC126); the session ignores the press. */
  isLocked: boolean;
  onShowQuestion(index: number): void;
  onShowSummary(): void;
}

// The question navigator (quiz.md "Views and navigation (#517)", README "Exam screen"): one Tab stop on the shown
// question's button ("К отправке" while the summary shows), so Tab always enters there, not where focus last was
// (hence hand-built, not Radix RovingFocus). Left and Right move focus by one without wrapping, Home to question 1,
// End to "К отправке"; arrows never change the view, Enter and Space are the buttons' own.
export function QuizNavigator({
  questions,
  answers,
  flags,
  shown,
  isLocked,
  onShowQuestion,
  onShowSummary,
}: QuizNavigatorProps): ReactElement {
  const titleId = useId();
  const isSummaryShown = shown.kind === "summary";

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button"));
    const index = items.findIndex((item) => item === event.target);
    if (index === -1) return;
    const next = nextIndex(event.key, index, items.length);
    if (next === null) return;
    event.preventDefault();
    items[next]?.focus();
  }

  return (
    <div className="quiz-nav">
      <div className="quiz-nav-head">
        <p id={titleId} className="quiz-nav-title">
          {quizNavigatorTitle}
        </p>
      </div>
      <div role="group" aria-labelledby={titleId} className="quiz-nav-grid" onKeyDown={onKeyDown}>
        {questions.map((question, index) => {
          const isAnswered = (answers[question.id] ?? []).length > 0;
          const isFlagged = flags.has(question.id);
          const isCurrent = shown.kind === "question" && shown.index === index;
          return (
            <button
              key={question.id}
              type="button"
              className="quiz-nav-item"
              data-answered={isAnswered || undefined}
              aria-current={isCurrent ? "step" : undefined}
              aria-label={quizNavItemLabel(index + 1, isAnswered, isFlagged)}
              aria-disabled={isLocked || undefined}
              tabIndex={isCurrent ? 0 : -1}
              onClick={() => onShowQuestion(index)}
            >
              {index + 1}
              {isFlagged ? (
                <span className="quiz-nav-flag" aria-hidden>
                  <Flag />
                </span>
              ) : null}
            </button>
          );
        })}
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-current={isSummaryShown ? "step" : undefined}
          aria-disabled={isLocked || undefined}
          tabIndex={isSummaryShown ? 0 : -1}
          onClick={onShowSummary}
        >
          {quizToSummaryLabel}
        </Button>
      </div>
      <ul role="list" aria-hidden className="quiz-nav-legend">
        <li>
          <span className="quiz-nav-swatch" data-answered />
          {quizNavLegend.answered}
        </li>
        <li>
          <span className="quiz-nav-swatch" />
          {quizNavLegend.unanswered}
        </li>
        <li>
          <span className="quiz-nav-flag">
            <Flag />
          </span>
          {quizNavLegend.flagged}
        </li>
      </ul>
    </div>
  );
}

/** Where a key moves focus among `count` items from `index`, or null for a key the navigator leaves alone. */
function nextIndex(key: string, index: number, count: number): number | null {
  switch (key) {
    case "ArrowLeft":
      return Math.max(index - 1, 0);
    case "ArrowRight":
      return Math.min(index + 1, count - 1);
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}
