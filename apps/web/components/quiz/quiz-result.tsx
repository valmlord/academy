"use client";

import { type ReactElement, type ReactNode, useId } from "react";
import { StatusIcon, type StatusIconKind } from "@/components/status-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  quizClosedTitle,
  quizKeptAnswersLine,
  quizKeptAnswersNoLimitLine,
  quizLastResultLine,
  quizPassedTitle,
  quizRefusedTitle,
  quizReviewBelowLine,
  quizScoreLine,
} from "@/lib/copy";
import type { QuizView } from "@/lib/quiz/view";
import type { QuizFocusTarget } from "./use-quiz-session";

// The result block (quiz.md F15.4, F15.5 and the refusal) and the focusable Alert it shares with the error
// summary and the send error: a focusable group, never role="alert" (quiz.md R2: no live element here).

interface ResultBlock {
  icon: StatusIconKind;
  title: string;
  lines: string[];
}

export function QuizResult({
  view,
  isRefused,
}: {
  view: QuizView;
  isRefused: boolean;
}): ReactElement | null {
  const result = resultBlock(view, isRefused);
  if (result === null) return null;
  return (
    <FocusableAlert
      focusTarget="result"
      icon={result.icon}
      title={result.title}
      lines={result.lines}
    />
  );
}

/** The result block's content, or null before any send. */
function resultBlock(view: QuizView, isRefused: boolean): ResultBlock | null {
  const total = view.questions.length;
  const score =
    view.lastCorrectCount === null
      ? null
      : quizScoreLine(view.lastCorrectCount, total, view.requiredCorrect);
  const ownBlock = ((): ResultBlock | null => {
    if (view.state === "passed") {
      const passedScore =
        view.lastCorrectCount === null ? [] : [quizScoreLine(view.lastCorrectCount, total, null)];
      return {
        icon: "success",
        title: quizPassedTitle,
        lines: [...passedScore, quizReviewBelowLine],
      };
    }
    if (view.state === "closed") {
      const lines = score === null ? [quizReviewBelowLine] : [score, quizReviewBelowLine];
      return { icon: "closed", title: quizClosedTitle, lines };
    }
    if (score === null) return null;
    const kept = view.attemptLimit === null ? quizKeptAnswersNoLimitLine : quizKeptAnswersLine;
    return { icon: "destructive", title: score, lines: [kept] };
  })();
  if (!isRefused) return ownBlock;
  if (view.state === "open") {
    const lines = score === null ? [] : [quizLastResultLine(score)];
    return { icon: "warning", title: quizRefusedTitle, lines };
  }
  const stateTitle = view.state === "passed" ? quizPassedTitle : quizClosedTitle;
  return { icon: "warning", title: quizRefusedTitle, lines: [stateTitle, quizReviewBelowLine] };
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
