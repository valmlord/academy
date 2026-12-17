"use client";

import { type ReactElement, type Ref, useEffect, useId, useRef } from "react";
import { StatusIcon, type StatusIconKind } from "@/components/status-icon";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  lastAttemptNote,
  quizAttemptLine,
  quizClosedTitle,
  quizKeptAnswersLine,
  quizKeptAnswersNoLimitLine,
  quizLastResultLine,
  quizLoadErrorTitle,
  quizPassedTitle,
  quizRefusedTitle,
  quizRequiredLine,
  quizReviewBelowLine,
  quizScoreLine,
  quizSendErrorTitle,
  quizSendingLabel,
  quizSendLabel,
  quizUnansweredTitle,
  signInAgainFirstReason,
} from "@/lib/copy";
import type { QuizView } from "@/lib/quiz/view";
import { QUIZ_HEADING_ID } from "../lesson/lesson-panels";
import { QuizQuestion, QuizReviewQuestion } from "./quiz-question";
import { type QuizSession, unansweredCount } from "./use-quiz-session";

// The Квиз tab's panel (design/flows/quiz.md "Quiz panel, in DOM order"), controlled by useQuizSession in
// LessonTabs. No named region: lesson.spec.ts counts the page's regions. The result block, the summary
// and the send error are focusable groups, never role="alert" (quiz.md R2: no live element here).

export interface QuizPanelProps {
  /** The quiz check's title, the panel heading. */
  title: string;
  headingRef: Ref<HTMLHeadingElement>;
  session: QuizSession;
}

export function QuizPanel({ title, headingRef, session }: QuizPanelProps): ReactElement {
  return (
    <div className="flex max-w-[70ch] flex-col gap-4">
      <h2 ref={headingRef} id={QUIZ_HEADING_ID} tabIndex={-1} className="text-xl font-semibold">
        {title}
      </h2>
      {session.view === null ? (
        <Alert variant="destructive" role={undefined}>
          <StatusIcon kind="destructive" />
          <AlertTitle>
            <h3 tabIndex={-1} className="text-sm">
              {quizLoadErrorTitle}
            </h3>
          </AlertTitle>
        </Alert>
      ) : (
        <QuizBody view={session.view} session={session} />
      )}
    </div>
  );
}

function QuizBody({ view, session }: { view: QuizView; session: QuizSession }): ReactElement {
  const resultRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const sendErrorRef = useRef<HTMLDivElement>(null);
  const reasonId = useId();
  // A request made before this mount (the learner was on another tab) is not taken: focus stays where
  // the learner put it.
  const handledSeqRef = useRef(session.focus?.seq ?? 0);
  useEffect(() => {
    const request = session.focus;
    if (request === null || request.seq === handledSeqRef.current) return;
    handledSeqRef.current = request.seq;
    const targets = { result: resultRef, summary: summaryRef, "send-error": sendErrorRef };
    targets[request.target].current?.focus();
  }, [session.focus]);

  const isOpen = view.state === "open";
  const total = view.questions.length;
  const isSending = session.status === "sending";
  const isSessionExpired = session.status === "session-expired";
  const unanswered = unansweredCount(view, session.answers);
  const result = resultBlock(view, session.isRefused);
  return (
    <>
      <div className="flex flex-col gap-1 text-sm">
        <p>{quizRequiredLine(view.requiredCorrect, total)}</p>
        {isOpen ? <p>{quizAttemptLine(view.attemptNumber, view.attemptLimit)}</p> : null}
        {isOpen && view.attemptLimit !== null && view.attemptLimit === view.attemptNumber ? (
          <span data-tone="warning" className="inline-flex items-start gap-1.5">
            <StatusIcon kind="warning" />
            {lastAttemptNote}
          </span>
        ) : null}
      </div>
      {result === null ? null : (
        <FocusableAlert
          ref={resultRef}
          icon={result.icon}
          title={result.title}
          lines={result.lines}
        />
      )}
      {isOpen && session.status === "blocked" && unanswered > 0 ? (
        <FocusableAlert
          ref={summaryRef}
          icon="destructive"
          variant="destructive"
          title={quizUnansweredTitle(unanswered)}
          lines={[]}
        />
      ) : null}
      {view.questions.map((question, index) => {
        const chosen = session.answers[question.id] ?? [];
        const review = view.review?.find((entry) => entry.questionId === question.id);
        return review === undefined ? (
          <QuizQuestion
            key={question.id}
            question={question}
            index={index + 1}
            total={total}
            chosen={chosen}
            isLocked={isSending}
            onChoose={(optionIds) => session.choose(question.id, optionIds)}
          />
        ) : (
          <QuizReviewQuestion
            key={question.id}
            question={question}
            index={index + 1}
            total={total}
            chosen={chosen}
            review={review}
          />
        );
      })}
      {isOpen && session.status === "send-error" ? (
        <FocusableAlert
          ref={sendErrorRef}
          icon="destructive"
          variant="destructive"
          title={quizSendErrorTitle}
          lines={[]}
        />
      ) : null}
      {isOpen ? (
        <div className="flex flex-col gap-1">
          <Button
            type="button"
            className="self-start"
            aria-disabled={isSending || isSessionExpired || undefined}
            aria-busy={isSending || undefined}
            aria-describedby={isSessionExpired ? reasonId : undefined}
            // Safari does not focus a clicked button, and the busy label must be where focus is (R1).
            onClick={(event) => {
              event.currentTarget.focus();
              session.send();
            }}
          >
            {isSending ? <Spinner role={undefined} aria-label={undefined} aria-hidden /> : null}
            {isSending ? quizSendingLabel : quizSendLabel}
          </Button>
          {isSessionExpired ? (
            <p id={reasonId} className="text-sm text-muted-foreground">
              {signInAgainFirstReason}
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

interface ResultBlock {
  icon: StatusIconKind;
  title: string;
  lines: string[];
}

/** The result block of quiz.md F15.4, F15.5 and the refusal, or null before any send. */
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

interface FocusableAlertProps extends ResultBlock {
  ref: Ref<HTMLDivElement>;
  variant?: "destructive";
}

function FocusableAlert({ ref, icon, title, lines, variant }: FocusableAlertProps): ReactElement {
  const id = useId();
  const lineIds = lines.map((_, index) => `${id}-line-${index}`);
  return (
    <Alert
      ref={ref}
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
    </Alert>
  );
}
