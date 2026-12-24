"use client";

import { cn } from "cn";
import { type ReactElement, useEffect, useRef } from "react";
import { StatusIcon } from "@/components/status-icon";
import {
  progressIndicatorClassName,
  progressTrackClassName,
} from "@/components/ui/progress-styles";
import { lastAttemptNote, quizAnsweredLine, quizAttemptLine, quizRequiredLine } from "@/lib/copy";
import type { QuizView } from "@/lib/quiz/view";
import { answeredCount, isNavigatorShown } from "./quiz-derive";
import { QuizNavigator } from "./quiz-navigator";
import { QUIZ_QUESTION_VIEW_ID, QuizQuestionView } from "./quiz-question-view";
import { QuizResult } from "./quiz-result";
import { QuizReview } from "./quiz-review";
import { QUIZ_SUMMARY_VIEW_ID, QuizSummaryView } from "./quiz-summary-view";
import { focusBelowStrip, focusHeading } from "./reveal";
import type { QuizFocusTarget, QuizSession } from "./use-quiz-session";

// The exam on the quiz step (design/pages/lesson-quiz, quiz.md "Quiz panel, in DOM order"): the check
// title and, while the exam is open, its header and the rules note the caller passes; then the exam
// screen (strip, result block, one view, the navigator stacked under it); once passed or closed the
// result block and the review. No named region but the summary's own.

const QUIZ_HEADING_ID = "quiz-heading";

export interface QuizPanelProps {
  /** The quiz check's title, the panel heading. */
  title: string;
  session: QuizSession;
  /**
   * The quiz rules note under the header (design/flows/quiz.md "Quiz rules note"); null on every
   * view that shows none. Static text, read in order: no live region, no `aria-describedby`.
   */
  rulesNote: string | null;
}

export function QuizPanel({ title, session, rulesNote }: QuizPanelProps): ReactElement {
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
        {view.state === "open" ? <QuizHeader view={view} /> : null}
        {view.state === "open" && rulesNote !== null ? (
          <p className="text-sm text-muted-foreground">{rulesNote}</p>
        ) : null}
      </div>
      <ExamBody view={view} session={session} />
    </div>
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
        <QuizResult view={view} isRefused={session.isRefused} />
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
