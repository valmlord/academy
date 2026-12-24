"use client";

import { type ReactElement, useId } from "react";
import { StatusIcon } from "@/components/status-icon";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  quizAllAnsweredNote,
  quizErrorEntry,
  quizFlaggedListTitle,
  quizPreviousLabel,
  quizQuestionHeading,
  quizSendErrorTitle,
  quizSendingLabel,
  quizSendLabel,
  quizSummaryHeading,
  quizUnansweredListTitle,
  quizUnansweredTitle,
  signInAgainFirstReason,
} from "@/lib/copy";
import type { QuizView } from "@/lib/quiz/view";
import {
  isMultiClickRepeat,
  preventHeldEnter,
  preventRepeatedPressFocus,
} from "@/lib/repeated-press";
import { flaggedIndexes, isRetryShown, unansweredIndexes } from "./quiz-derive";
import { FocusableAlert } from "./quiz-result";
import type { QuizSession } from "./use-quiz-session";

/** The summary view's id: the focus moves look its heading up inside it. */
export const QUIZ_SUMMARY_VIEW_ID = "quiz-summary-view";

// The exam's pre-send summary (quiz.md "Views and navigation (#517)", README "Exam screen"):
// "Предыдущий вопрос", the unanswered and flagged questions as entries, then the send. The retry
// line sits in the result block above. A named section, so a region
// while it shows. While a send is going every control here is aria-disabled, and the session
// ignores the press.
export function QuizSummaryView({
  view,
  session,
}: {
  view: QuizView;
  session: QuizSession;
}): ReactElement {
  const headingId = useId();
  const total = view.questions.length;
  const isSending = session.status === "sending";
  const isRetry = isRetryShown(view, session.isRefused);
  const unanswered = unansweredIndexes(view, session.answers);
  const flagged = flaggedIndexes(view, session.flags);
  const isBlocked = session.status === "blocked" && unanswered.length > 0;
  const toQuestion = (index: number): void => session.showQuestion(index, "option");
  return (
    <section id={QUIZ_SUMMARY_VIEW_ID} aria-labelledby={headingId} className="question-card">
      <div className="quiz-summary-head">
        <h3 id={headingId} tabIndex={-1}>
          {quizSummaryHeading}
        </h3>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-disabled={isSending || undefined}
          onClick={() => session.showQuestion(total - 1, "heading")}
        >
          {quizPreviousLabel}
        </Button>
      </div>
      {isBlocked ? (
        <QuizErrorSummary
          view={view}
          unanswered={unanswered}
          isLocked={isSending}
          onEntry={toQuestion}
        />
      ) : null}
      {!isBlocked && unanswered.length > 0 ? (
        <SummaryList
          title={quizUnansweredListTitle(unanswered.length)}
          indexes={unanswered}
          total={total}
          isLocked={isSending}
          onEntry={toQuestion}
        />
      ) : null}
      {unanswered.length === 0 ? (
        <p className="flex items-start gap-1.5 text-sm text-muted-foreground">
          {isRetry ? null : <StatusIcon kind="success" />}
          {quizAllAnsweredNote}
        </p>
      ) : null}
      {flagged.length > 0 ? (
        <SummaryList
          title={quizFlaggedListTitle(flagged.length)}
          indexes={flagged}
          total={total}
          isLocked={isSending}
          onEntry={toQuestion}
        />
      ) : null}
      <div className="quiz-summary-send">
        <QuizSendError session={session} />
        <QuizSendButton session={session} isSecondary={isRetry} />
      </div>
    </section>
  );
}

/**
 * "Ответьте на все вопросы: осталось U" with one entry per unanswered question, each opening its
 * question with focus on the first option; it takes focus after a blocked send.
 */
export function QuizErrorSummary({
  view,
  unanswered,
  isLocked,
  onEntry,
}: {
  view: QuizView;
  unanswered: readonly number[];
  isLocked: boolean;
  onEntry(index: number): void;
}): ReactElement {
  const total = view.questions.length;
  return (
    <FocusableAlert
      focusTarget="error-summary"
      icon="destructive"
      variant="destructive"
      title={quizUnansweredTitle(unanswered.length)}
      lines={[]}
    >
      {/* One entry per line, as the prototype's blocked-summary shots show (proto.css
          `.alert-links`). Its row-wrap rule for button entries (proto.css:352) is not ported. */}
      <ul role="list" className="flex flex-col gap-1 group-has-[>svg]/alert:col-start-2">
        {view.questions.map((question, index) =>
          unanswered.includes(index) ? (
            <li key={question.id}>
              <SummaryEntry
                label={quizErrorEntry(index + 1, total, question.type)}
                isLocked={isLocked}
                onPress={() => onEntry(index)}
              />
            </li>
          ) : null,
        )}
      </ul>
    </FocusableAlert>
  );
}

/** The send error, focused when a send fails; nothing otherwise. */
export function QuizSendError({ session }: { session: QuizSession }): ReactElement | null {
  if (session.status !== "send-error") return null;
  return (
    <FocusableAlert
      focusTarget="send-error"
      icon="destructive"
      variant="destructive"
      title={quizSendErrorTitle}
      lines={[]}
    />
  );
}

/**
 * "Отправить ответы", busy while a send goes. Secondary while a failed attempt may be
 * repeated: changing the answers is the designed next step there.
 */
export function QuizSendButton({
  session,
  isSecondary,
}: {
  session: QuizSession;
  isSecondary: boolean;
}): ReactElement {
  const reasonId = useId();
  const isSending = session.status === "sending";
  const isSessionExpired = session.status === "session-expired";
  return (
    <>
      <Button
        type="button"
        variant={isSecondary ? "secondary" : "default"}
        aria-disabled={isSending || isSessionExpired || undefined}
        aria-busy={isSending || undefined}
        aria-describedby={isSessionExpired ? reasonId : undefined}
        onKeyDown={preventHeldEnter}
        onMouseDown={preventRepeatedPressFocus}
        // Safari does not focus a clicked button, and the busy label must be where focus is (R1).
        onClick={(event) => {
          // By the second click a failed attempt may be back, and this would send the next one.
          if (isMultiClickRepeat(event)) return;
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
    </>
  );
}

interface SummaryListProps {
  title: string;
  indexes: readonly number[];
  total: number;
  isLocked: boolean;
  onEntry(index: number): void;
}

/** "Без ответа: U" or "Отмечены: F": each entry opens its question with focus on the first option. */
function SummaryList({ title, indexes, total, isLocked, onEntry }: SummaryListProps): ReactElement {
  const titleId = useId();
  return (
    <div className="quiz-summary">
      <h4 id={titleId}>{title}</h4>
      <ul role="list" aria-labelledby={titleId} className="quiz-summary-list">
        {indexes.map((index) => (
          <li key={index}>
            <SummaryEntry
              label={quizQuestionHeading(index + 1, total)}
              isLocked={isLocked}
              onPress={() => onEntry(index)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A link-look entry button: a Button's 36px at least, and taller when its text wraps. */
function SummaryEntry({
  label,
  isLocked,
  onPress,
}: {
  label: string;
  isLocked: boolean;
  onPress(): void;
}): ReactElement {
  return (
    <Button
      type="button"
      variant="link"
      className="h-auto min-h-9 text-start whitespace-normal"
      aria-disabled={isLocked || undefined}
      onClick={onPress}
    >
      {label}
    </Button>
  );
}
