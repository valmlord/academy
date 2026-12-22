"use client";

import { cn } from "cn";
import { type ReactElement, useEffect, useRef } from "react";
import { FocusOnMount } from "@/components/focus-on-mount";
import { RetryButton } from "@/components/retry-button";
import { StatusIcon } from "@/components/status-icon";
import { Alert, AlertTitle } from "@/components/ui/alert";
import {
  progressIndicatorClassName,
  progressTrackClassName,
} from "@/components/ui/progress-styles";
import {
  lastAttemptNote,
  quizAnsweredLine,
  quizAttemptLine,
  quizLoadErrorTitle,
  quizRequiredLine,
} from "@/lib/copy";
import type { QuizMode } from "@/lib/quiz/mode";
import type { QuizView } from "@/lib/quiz/view";
import { OrdinaryQuestionCard } from "./ordinary-question-card";
import { answeredCount, isNavigatorShown } from "./quiz-derive";
import { QuizNavigator } from "./quiz-navigator";
import { QUIZ_QUESTION_VIEW_ID, QuizQuestionView } from "./quiz-question-view";
import { QuizResult } from "./quiz-result";
import { QuizReview } from "./quiz-review";
import { QUIZ_SUMMARY_VIEW_ID, QuizSummaryView } from "./quiz-summary-view";
import { focusBelowStrip, focusHeading } from "./reveal";
import type { QuizFocusTarget, QuizSession } from "./use-quiz-session";

// The quiz of the quiz step (design/pages/lesson-quiz, quiz.md "Quiz panel, in DOM order"): the
// check title and, while the quiz is open, its header and the quiz rules note the caller passes;
// then by mode (A525-6) the ordinary question card, with the result block above it on question Q's
// view only, or the exam screen (strip, result block, one view, the navigator stacked under it);
// once passed or closed the result block and the review. No named region but the exam summary's
// own.

/** The check title: the success target of the load error's retry. */
export const QUIZ_HEADING_ID = "quiz-heading";
const LOAD_ERROR_TITLE_ID = "quiz-load-error-title";

export interface QuizPanelProps {
  /** The quiz check's title, the panel heading. */
  title: string;
  session: QuizSession;
  mode: QuizMode;
  /**
   * The quiz rules note under the header (design/flows/quiz.md "Quiz rules note"); null on every
   * view that shows none. Static text, read in order: no live region, no `aria-describedby`.
   */
  rulesNote: string | null;
}

export function QuizPanel({ title, session, mode, rulesNote }: QuizPanelProps): ReactElement {
  const view = session.view;
  const rootRef = useRef<HTMLDivElement>(null);
  // Counts focus requests, so a request made before this mount is not taken: focus stays where the
  // learner put it.
  const handledSeqRef = useRef(session.focus?.seq ?? 0);
  useEffect(() => {
    const request = session.focus;
    if (request === null || request.seq === handledSeqRef.current) return;
    handledSeqRef.current = request.seq;
    const root = rootRef.current;
    if (root !== null) moveFocus(root, request.target);
  }, [session.focus]);

  return (
    <div ref={rootRef} className="quiz">
      <div className="quiz-intro">
        <h2 id={QUIZ_HEADING_ID} tabIndex={-1} className="text-xl font-semibold">
          {title}
        </h2>
        {view?.state === "open" ? <QuizHeader view={view} /> : null}
        {view?.state === "open" && rulesNote !== null ? (
          <p className="text-sm text-muted-foreground">{rulesNote}</p>
        ) : null}
      </div>
      {view === null ? <QuizLoadError /> : <FocusOnMount id={QUIZ_HEADING_ID} />}
      {view === null ? null : mode === "exam" ? (
        <ExamBody view={view} session={session} />
      ) : (
        <OrdinaryBody view={view} session={session} />
      )}
    </div>
  );
}

/**
 * Whether the result block shows with the view on screen, so the step end's "Далее" follows it
 * (A525-10).
 */
export function isQuizResultShown(session: QuizSession, mode: QuizMode): boolean {
  const view = session.view;
  if (view === null) return false;
  if (view.state !== "open") return true;
  if (mode === "exam") return false;
  const isLastShown =
    session.shown.kind === "question" && session.shown.index === view.questions.length - 1;
  return isLastShown && (view.lastCorrectCount !== null || session.isRefused);
}

// ia.md R2 page-level retry: a plain Alert whose title is a heading; a retry that fails again
// focuses it, one that loads the quiz focuses the check title.
function QuizLoadError(): ReactElement {
  return (
    <Alert variant="destructive" role={undefined}>
      <StatusIcon kind="destructive" />
      <AlertTitle>
        <h3 id={LOAD_ERROR_TITLE_ID} tabIndex={-1} className="text-sm">
          {quizLoadErrorTitle}
        </h3>
      </AlertTitle>
      <div className="mt-2 flex flex-wrap gap-2 group-has-[>svg]/alert:col-start-2">
        <RetryButton
          successTargetId={QUIZ_HEADING_ID}
          errorTargetId={LOAD_ERROR_TITLE_ID}
          describedById={LOAD_ERROR_TITLE_ID}
        />
      </div>
    </Alert>
  );
}

function QuizHeader({ view }: { view: QuizView }): ReactElement {
  const isOpen = view.state === "open";
  return (
    <div className="flex flex-wrap items-start gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <p>{quizRequiredLine(view.requiredCorrect, view.questions.length)}</p>
      {isOpen ? <p>{quizAttemptLine(view.attemptNumber, view.attemptLimit)}</p> : null}
      {isOpen && view.attemptLimit !== null && view.attemptLimit === view.attemptNumber ? (
        <span data-tone="warning" className="inline-flex items-start gap-1.5 text-foreground">
          <StatusIcon kind="warning" />
          {lastAttemptNote}
        </span>
      ) : null}
    </div>
  );
}

function Result({ view, session }: { view: QuizView; session: QuizSession }): ReactElement {
  return (
    <QuizResult
      view={view}
      isRefused={session.isRefused}
      isLocked={session.status === "sending"}
      onRetry={() => session.showQuestion(0, "heading")}
    />
  );
}

function Review({ view, session }: { view: QuizView; session: QuizSession }): ReactElement {
  return (
    <QuizReview
      view={view}
      answers={session.answers}
      mode={session.reviewMode}
      onModeChange={session.setReviewMode}
    />
  );
}

function OrdinaryBody({ view, session }: { view: QuizView; session: QuizSession }): ReactElement {
  if (view.state !== "open") {
    return (
      <div className="flex flex-col gap-6">
        <Result view={view} session={session} />
        <Review view={view} session={session} />
      </div>
    );
  }
  const index = session.shown.kind === "question" ? session.shown.index : 0;
  return (
    <>
      {index === view.questions.length - 1 ? <Result view={view} session={session} /> : null}
      <OrdinaryQuestionCard view={view} session={session} index={index} />
    </>
  );
}

// The #517 exam screen: the navigator stacks under the question at every width, because the step
// rail holds the right column (A525-6).
function ExamBody({ view, session }: { view: QuizView; session: QuizSession }): ReactElement {
  const isOpen = view.state === "open";
  return (
    <div className="quiz-body">
      <div className="quiz-main">
        {isOpen ? (
          <QuizStrip
            answered={answeredCount(view, session.answers)}
            total={view.questions.length}
          />
        ) : null}
        <Result view={view} session={session} />
        {isOpen ? (
          <OpenView view={view} session={session} />
        ) : (
          <Review view={view} session={session} />
        )}
      </div>
      {isNavigatorShown(view) ? (
        <QuizNavigator
          questions={view.questions}
          answers={session.answers}
          flags={session.flags}
          shown={session.shown}
          isLocked={session.status === "sending"}
          onShowQuestion={(index) => session.showQuestion(index, "heading")}
          onShowSummary={session.showSummary}
        />
      ) : null}
    </div>
  );
}

/** The header strip: "Отвечено D из Q" over a decorative bar (the label says every number). */
function QuizStrip({ answered, total }: { answered: number; total: number }): ReactElement {
  return (
    <div className="quiz-progress" data-sticky="true">
      <p className="quiz-progress-label">{quizAnsweredLine(answered, total)}</p>
      <div aria-hidden className={cn(progressTrackClassName, "col-span-full")}>
        <span
          className={progressIndicatorClassName}
          style={{ width: `${(answered / total) * 100}%` }}
        />
      </div>
    </div>
  );
}

function OpenView({ view, session }: { view: QuizView; session: QuizSession }): ReactElement {
  const shown = session.shown;
  const question = shown.kind === "question" ? view.questions[shown.index] : undefined;
  if (shown.kind === "summary" || question === undefined) {
    return <QuizSummaryView view={view} session={session} />;
  }
  const total = view.questions.length;
  const chosen = session.answers[question.id] ?? [];
  return (
    <QuizQuestionView
      // A new question is a new view: its group and heading ids, and Radix's roving state, start fresh.
      key={question.id}
      question={question}
      index={shown.index}
      total={total}
      chosen={chosen}
      isFlagged={session.flags.has(question.id)}
      isLocked={session.status === "sending"}
      isMessageShown={session.status === "blocked" && chosen.length === 0}
      onChoose={(optionIds) => session.choose(question.id, optionIds)}
      onToggleFlag={() => session.toggleFlag(question.id)}
      onPrevious={() => session.showQuestion(shown.index - 1, "heading")}
      onNext={() =>
        shown.index === total - 1
          ? session.showSummary()
          : session.showQuestion(shown.index + 1, "heading")
      }
    />
  );
}

/** Carries out a focus request once its view has rendered (#521 design 4, focus table). */
function moveFocus(main: HTMLElement, target: QuizFocusTarget): void {
  if (target === "question-heading" || target === "summary-heading") {
    const viewId = target === "question-heading" ? QUIZ_QUESTION_VIEW_ID : QUIZ_SUMMARY_VIEW_ID;
    const heading = main.querySelector<HTMLElement>(`#${viewId} h3`);
    if (heading !== null) focusHeading(heading);
    return;
  }
  if (target === "question-option") {
    const heading = main.querySelector<HTMLElement>(`#${QUIZ_QUESTION_VIEW_ID} h3`);
    const option = main.querySelector<HTMLElement>(
      `#${QUIZ_QUESTION_VIEW_ID} [role="radio"], #${QUIZ_QUESTION_VIEW_ID} [role="checkbox"]`,
    );
    if (heading === null || option === null) return;
    // Script focus does not check a Radix radio: only arrow keys do, so nothing gets selected here.
    focusHeading(heading);
    focusBelowStrip(option);
    return;
  }
  const block = main.querySelector<HTMLElement>(`[data-quiz-focus="${target}"]`);
  if (block !== null) focusBelowStrip(block);
}
