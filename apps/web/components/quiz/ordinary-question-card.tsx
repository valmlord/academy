"use client";

import { type ReactElement, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { quizNextLabel, quizPreviousLabel } from "@/lib/copy";
import type { QuizView } from "@/lib/quiz/view";
import { isRetryShown, unansweredIndexes } from "./quiz-derive";
import { QuizQuestion } from "./quiz-question";
import { QUIZ_QUESTION_VIEW_ID } from "./quiz-question-view";
import { QuizErrorSummary, QuizSendButton, QuizSendError } from "./quiz-summary-view";
import type { QuizSession } from "./use-quiz-session";

export interface OrdinaryQuestionCardProps {
  view: QuizView;
  session: QuizSession;
  /** 0-based. */
  index: number;
}

// The ordinary mode's question view (quiz.md "Ordinary mode (#525)", README "Ordinary mode of the
// quiz step"): one question with "Вопрос I из Q" over the thin bar, then the footer with
// "Предыдущий вопрос" (not on question 1) and "Следующий вопрос", or "Отправить ответы" on question
// Q. No flag, navigator or summary: a blocked send shows the error summary on question Q's view
// above the options, and it follows the answers at once.
export function OrdinaryQuestionCard({
  view,
  session,
  index,
}: OrdinaryQuestionCardProps): ReactElement | null {
  const question = view.questions[index];
  const total = view.questions.length;
  const isLast = index === total - 1;
  const isSending = session.status === "sending";
  const unanswered = unansweredIndexes(view, session.answers);
  const isSummaryShown = isLast && session.status === "blocked" && unanswered.length > 0;
  const changedOptionRef = useRef<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // An answer on question Q can remove the error summary entry that held focus (a pointer answer,
  // or Safari, which does not focus a clicked option): focus then goes to the option just changed,
  // never `body`.
  useEffect(() => {
    const optionId = changedOptionRef.current;
    changedOptionRef.current = null;
    if (optionId === null || document.activeElement !== document.body) return;
    cardRef.current?.querySelector<HTMLElement>(`[value="${CSS.escape(optionId)}"]`)?.focus();
  });

  if (question === undefined) return null;
  const chosen = session.answers[question.id] ?? [];
  function choose(optionIds: string[]): void {
    if (question === undefined) return;
    changedOptionRef.current =
      optionIds.find((id) => !chosen.includes(id)) ??
      chosen.find((id) => !optionIds.includes(id)) ??
      null;
    session.choose(question.id, optionIds);
  }
  return (
    <div ref={cardRef} id={QUIZ_QUESTION_VIEW_ID} className="question-card">
      <QuizQuestion
        // A new question is a new view: its group and heading ids, and Radix's roving state, start
        // fresh.
        key={question.id}
        question={question}
        index={index + 1}
        total={total}
        chosen={chosen}
        isLocked={isSending}
        isMessageShown={session.status === "blocked" && chosen.length === 0}
        onChoose={choose}
        hasProgressBar
        beforeOptions={
          isSummaryShown ? (
            <QuizErrorSummary
              view={view}
              unanswered={unanswered}
              isLocked={isSending}
              onEntry={(entry) => session.showQuestion(entry, "option")}
            />
          ) : null
        }
      />
      <QuizSendError session={session} />
      <div className="quiz-footer">
        <div className="quiz-footer-nav">
          {index === 0 ? null : (
            <Button
              type="button"
              variant="secondary"
              aria-disabled={isSending || undefined}
              onClick={() => session.showQuestion(index - 1, "heading")}
            >
              {quizPreviousLabel}
            </Button>
          )}
          {isLast ? (
            <QuizSendButton session={session} isSecondary={isRetryShown(view, session.isRefused)} />
          ) : (
            <Button type="button" onClick={() => session.showQuestion(index + 1, "heading")}>
              {quizNextLabel}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
