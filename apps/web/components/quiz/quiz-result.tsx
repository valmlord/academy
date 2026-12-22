"use client";

import { type ReactElement, type ReactNode, useId } from "react";
import { StatusIcon, type StatusIconKind } from "@/components/status-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  quizClosedTitle,
  quizKeptAnswersLine,
  quizKeptAnswersNoLimitLine,
  quizLastResultLine,
  quizPassedTitle,
  quizRefusedTitle,
  quizRetryLabel,
  quizRetryLine,
  quizReviewBelowLine,
  quizScoreCorrectPart,
  quizScoreLine,
  quizScoreNeedPart,
} from "@/lib/copy";
import type { QuizView } from "@/lib/quiz/view";
import type { QuizFocusTarget } from "./use-quiz-session";

// The result block (quiz.md F15.4, F15.5 and the refusal) and the focusable Alert of the error
// summary and the send error: focusable groups, never role="alert" (quiz.md R2: no live element
// here). After a failed attempt that leaves the quiz open the block holds the retry line and
// "Пройти заново" in both modes (A525-7).

interface Score {
  correct: number;
  total: number;
  required: number;
  isPassed: boolean;
}

interface ResultBlock {
  icon: StatusIconKind;
  /** Null when the score line itself is the title (a failed attempt). */
  title: string | null;
  score: Score | null;
  lines: string[];
  isRetryShown: boolean;
}

export interface QuizResultProps {
  view: QuizView;
  isRefused: boolean;
  /** While a send is going "Пройти заново" is aria-disabled and the session ignores the press. */
  isLocked: boolean;
  /** Opens question 1 with the answers kept. */
  onRetry(): void;
}

export function QuizResult({
  view,
  isRefused,
  isLocked,
  onRetry,
}: QuizResultProps): ReactElement | null {
  const id = useId();
  const result = resultBlock(view, isRefused);
  if (result === null) return null;
  const titleId = `${id}-title`;
  const scoreId = result.title === null ? titleId : `${id}-score`;
  const lineIds = result.lines.map((_, index) => `${id}-line-${index}`);
  const describedIds =
    result.title !== null && result.score !== null ? [scoreId, ...lineIds] : lineIds;
  return (
    <Alert
      data-quiz-focus="result"
      role="group"
      tabIndex={-1}
      aria-labelledby={titleId}
      aria-describedby={describedIds.length === 0 ? undefined : describedIds.join(" ")}
    >
      <StatusIcon kind={result.icon} />
      {result.title === null ? null : <AlertTitle id={titleId}>{result.title}</AlertTitle>}
      {result.score === null ? null : <QuizScore lineId={scoreId} score={result.score} />}
      {result.lines.map((line, index) => (
        <AlertDescription key={line} id={lineIds[index]}>
          {line}
        </AlertDescription>
      ))}
      {result.isRetryShown ? (
        <div className="mt-2 flex flex-wrap gap-2 group-has-[>svg]/alert:col-start-2">
          <Button type="button" aria-disabled={isLocked || undefined} onClick={onRetry}>
            {quizRetryLabel}
          </Button>
        </div>
      ) : null}
    </Alert>
  );
}

/**
 * "Верно C из Q. Нужно K." over the score bar marked at K (README "Exam screen"). The bar is aria-hidden: the line
 * says every number.
 */
function QuizScore({ lineId, score }: { lineId: string; score: Score }): ReactElement {
  const percent = (count: number): string => `${(count / score.total) * 100}%`;
  return (
    <div className="quiz-score group-has-[>svg]/alert:col-start-2">
      <p id={lineId} className="quiz-score-line">
        {quizScoreCorrectPart(score.correct, score.total)}{" "}
        <span className="quiz-score-need">{quizScoreNeedPart(score.required)}</span>
      </p>
      <div className="score-bar" data-outcome={score.isPassed ? "passed" : undefined} aria-hidden>
        <div className="progress">
          <span className="progress-indicator" style={{ width: percent(score.correct) }} />
        </div>
        <span className="score-bar-mark" style={{ left: percent(score.required) }}>
          <span className="score-bar-mark-label">{score.required}</span>
        </span>
      </div>
    </div>
  );
}

/** The result block's content, or null before any send. */
function resultBlock(view: QuizView, isRefused: boolean): ResultBlock | null {
  const total = view.questions.length;
  const required = view.requiredCorrect;
  const correct = view.lastCorrectCount;
  const score =
    correct === null ? null : { correct, total, required, isPassed: view.state === "passed" };
  if (isRefused) {
    if (view.state === "open") {
      const lines =
        correct === null ? [] : [quizLastResultLine(quizScoreLine(correct, total, required))];
      return { icon: "warning", title: quizRefusedTitle, score: null, lines, isRetryShown: false };
    }
    const stateTitle = view.state === "passed" ? quizPassedTitle : quizClosedTitle;
    return {
      icon: "warning",
      title: quizRefusedTitle,
      score: null,
      lines: [stateTitle, quizReviewBelowLine],
      isRetryShown: false,
    };
  }
  const review = { score, lines: [quizReviewBelowLine], isRetryShown: false };
  if (view.state === "passed") return { icon: "success", title: quizPassedTitle, ...review };
  if (view.state === "closed") return { icon: "closed", title: quizClosedTitle, ...review };
  if (score === null) return null;
  const kept = view.attemptLimit === null ? quizKeptAnswersNoLimitLine : quizKeptAnswersLine;
  return {
    icon: "destructive",
    title: null,
    score,
    lines: [kept, quizRetryLine],
    isRetryShown: true,
  };
}

export interface FocusableAlertProps {
  /** The panel's focus moves find the block by it (`data-quiz-focus`). */
  focusTarget: QuizFocusTarget;
  icon: StatusIconKind;
  title: string;
  lines: string[];
  variant?: "destructive";
  /** Content after the lines: the error summary's entries. */
  children?: ReactNode;
}

export function FocusableAlert({
  focusTarget,
  icon,
  title,
  lines,
  variant,
  children,
}: FocusableAlertProps): ReactElement {
  const id = useId();
  const lineIds = lines.map((_, index) => `${id}-line-${index}`);
  return (
    <Alert
      data-quiz-focus={focusTarget}
      variant={variant}
      role="group"
      tabIndex={-1}
      aria-labelledby={`${id}-title`}
      aria-describedby={lineIds.length === 0 ? undefined : lineIds.join(" ")}
    >
      <StatusIcon kind={icon} />
      <AlertTitle id={`${id}-title`}>{title}</AlertTitle>
      {lines.map((line, index) => (
        <AlertDescription key={line} id={lineIds[index]}>
          {line}
        </AlertDescription>
      ))}
      {children}
    </Alert>
  );
}
