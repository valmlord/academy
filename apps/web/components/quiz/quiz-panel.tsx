"use client";

import { cn } from "cn";
import { type ReactElement, type Ref, useEffect, useRef } from "react";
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
import type { QuizView } from "@/lib/quiz/view";
import { QUIZ_HEADING_ID } from "../lesson/lesson-panels";
import { answeredCount, isNavigatorShown } from "./quiz-derive";
import { QuizNavigator } from "./quiz-navigator";
import { QuizReviewQuestion } from "./quiz-question";
import { QUIZ_QUESTION_VIEW_ID, QuizQuestionView } from "./quiz-question-view";
import { QuizResult } from "./quiz-result";
import { QUIZ_SUMMARY_VIEW_ID, QuizSummaryView } from "./quiz-summary-view";
import { focusBelowStrip, revealView } from "./reveal";
import type { QuizFocusTarget, QuizSession } from "./use-quiz-session";

// The Квиз tab's panel (design/flows/quiz.md "Quiz panel, in DOM order", "Views and navigation (#517)"),
// controlled by useQuizSession in LessonTabs: the intro, then the strip, the result block and one view (a
// question or the pre-send summary) while the quiz is open, or the review once it is passed or closed, with the
// navigator beside or under them. No named region but the summary's own: lesson.spec.ts counts the page's
// regions on the question view.

/** "stacked" puts the navigator under the question; "rail" beside it once the quiz is 64rem wide (#521 D4). */
export type QuizLayout = "stacked" | "rail";

export interface QuizPanelProps {
  /** The quiz check's title, the panel heading. */
  title: string;
  headingRef: Ref<HTMLHeadingElement>;
  session: QuizSession;
  layout: QuizLayout;
}

export function QuizPanel({ title, headingRef, session, layout }: QuizPanelProps): ReactElement {
  const view = session.view;
  return (
    <div className="quiz" data-layout={layout === "rail" ? "rail" : undefined}>
      <div className="quiz-intro">
        <h2 ref={headingRef} id={QUIZ_HEADING_ID} tabIndex={-1} className="text-xl font-semibold">
          {title}
        </h2>
        {view === null ? null : <QuizHeader view={view} />}
      </div>
      {view === null ? (
        <Alert variant="destructive" role={undefined}>
          <StatusIcon kind="destructive" />
          <AlertTitle>
            <h3 tabIndex={-1} className="text-sm">
              {quizLoadErrorTitle}
            </h3>
          </AlertTitle>
        </Alert>
      ) : (
        <QuizBody view={view} session={session} />
      )}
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

function QuizBody({ view, session }: { view: QuizView; session: QuizSession }): ReactElement {
  const mainRef = useRef<HTMLDivElement>(null);
  // A request made before this mount (the learner was on another tab) is not taken: focus stays where
  // the learner put it.
  const handledSeqRef = useRef(session.focus?.seq ?? 0);
  useEffect(() => {
    const request = session.focus;
    if (request === null || request.seq === handledSeqRef.current) return;
    handledSeqRef.current = request.seq;
    const main = mainRef.current;
    if (main !== null) moveFocus(main, request.target);
  }, [session.focus]);

  const isOpen = view.state === "open";
  const total = view.questions.length;
  const isSending = session.status === "sending";
  return (
    <div className="quiz-body">
      <div ref={mainRef} className="quiz-main">
        {isOpen ? (
          <QuizStrip answered={answeredCount(view, session.answers)} total={total} />
        ) : null}
        <QuizResult view={view} isRefused={session.isRefused} />
        {isOpen ? (
          <OpenView view={view} session={session} />
        ) : (
          <Review view={view} session={session} />
        )}
      </div>
      {isNavigatorShown(view) ? (
        <div className="quiz-rail">
          <QuizNavigator
            questions={view.questions}
            answers={session.answers}
            flags={session.flags}
            shown={session.shown}
            isLocked={isSending}
            onShowQuestion={(index) => session.showQuestion(index, "heading")}
            onShowSummary={session.showSummary}
          />
        </div>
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

function Review({ view, session }: { view: QuizView; session: QuizSession }): ReactElement {
  const total = view.questions.length;
  return (
    <div className="flex flex-col gap-6">
      {view.questions.map((question, index) => {
        const review = view.review?.find((entry) => entry.questionId === question.id);
        return review === undefined ? null : (
          <QuizReviewQuestion
            key={question.id}
            question={question}
            index={index + 1}
            total={total}
            chosen={session.answers[question.id] ?? []}
            review={review}
          />
        );
      })}
    </div>
  );
}

/** Carries out a focus request once its view has rendered (#521 design 4, focus table). */
function moveFocus(main: HTMLElement, target: QuizFocusTarget): void {
  if (target === "question-heading" || target === "summary-heading") {
    const viewId = target === "question-heading" ? QUIZ_QUESTION_VIEW_ID : QUIZ_SUMMARY_VIEW_ID;
    const heading = main.querySelector<HTMLElement>(`#${viewId} h3`);
    if (heading === null) return;
    revealView(heading);
    heading.focus({ preventScroll: true });
    return;
  }
  if (target === "question-option") {
    const heading = main.querySelector<HTMLElement>(`#${QUIZ_QUESTION_VIEW_ID} h3`);
    const option = main.querySelector<HTMLElement>(
      `#${QUIZ_QUESTION_VIEW_ID} [role="radio"], #${QUIZ_QUESTION_VIEW_ID} [role="checkbox"]`,
    );
    if (heading === null || option === null) return;
    // Script focus does not check a Radix radio: only arrow keys do, so nothing gets selected here.
    revealView(heading);
    focusBelowStrip(option);
    return;
  }
  const block = main.querySelector<HTMLElement>(`[data-quiz-focus="${target}"]`);
  if (block !== null) focusBelowStrip(block);
}
