"use client";

import { cn } from "cn";
import { CheckIcon, InfoIcon, XIcon } from "lucide-react";
import { type ReactElement, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { FieldErrorText } from "@/components/auth-form-parts";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  progressIndicatorClassName,
  progressTrackClassName,
} from "@/components/ui/progress-styles";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  quizCheckingLabel,
  quizExplanationHeading,
  quizNewAttemptLine,
  quizOptionMarks,
  quizPassedResultLine,
  quizQuestionHeading,
  quizQuestionHints,
  quizReviewBelowLine,
  quizScoreLine,
  quizVerdictLabel,
  runChecksLabel,
  signInAgainFirstReason,
} from "@/lib/copy";
import type {
  CheckedQuestionView,
  OrdinaryQuizResultView,
  OrdinaryQuizView,
  QuizViewQuestion,
} from "@/lib/quiz/view";
import { QuizReview } from "./quiz-review";
import { isMultiClickRepeat, preventHeldEnter } from "./repeated-press";
import { focusHeading } from "./reveal";
import type { OrdinaryQuizSession } from "./use-ordinary-quiz";
import type { QuizReviewMode } from "./use-quiz-session";

// The ordinary quiz on the quiz step (design/pages/lesson-quiz, proto.css "Composition: ordinary
// quiz"): one question on the page, checked at once, then the result in its place.

export function OrdinaryQuiz({ session }: { session: OrdinaryQuizSession }): ReactElement | null {
  const { view, screen, focus } = session;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focus === null) return;
    const target = focus.target === "result" ? resultRef.current : headingRef.current;
    if (target !== null) focusHeading(target);
  }, [focus]);

  if (screen.kind === "result") {
    return <Result ref={resultRef} view={view} result={screen.result} message={session.message} />;
  }
  const question = view.questions[screen.index];
  if (question === undefined) return null;
  return (
    <Question
      headingRef={headingRef}
      question={question}
      index={screen.index}
      total={view.questions.length}
      session={session}
    />
  );
}

interface QuestionProps {
  headingRef: React.RefObject<HTMLHeadingElement | null>;
  question: QuizViewQuestion;
  /** 0-based. */
  index: number;
  total: number;
  session: OrdinaryQuizSession;
}

function Question({ headingRef, question, index, total, session }: QuestionProps): ReactElement {
  const id = useId();
  const hintId = `${id}-hint`;
  const promptId = `${id}-prompt`;
  const verdict = session.phase.kind === "checked" ? session.phase.verdict : null;
  return (
    <div className="quiz-question">
      <div className="question-progress">
        <h2 ref={headingRef} tabIndex={-1}>
          {quizQuestionHeading(index + 1, total)}
        </h2>
        <div aria-hidden className={cn(progressTrackClassName, "h-1 border-0 bg-muted")}>
          <span
            className={progressIndicatorClassName}
            style={{ width: `${(index / total) * 100}%` }}
          />
        </div>
      </div>
      <div className="quiz-prompt">
        <p id={hintId} className="flex items-start gap-2 text-sm text-muted-foreground">
          <InfoIcon aria-hidden className="mt-0.5 size-4 shrink-0" />
          {quizQuestionHints[question.type]}
        </p>
        <div id={promptId}>{question.prompt}</div>
      </div>
      <Options
        // Radix's roving Tab stop starts fresh with each question.
        key={question.id}
        question={question}
        chosen={session.chosen}
        mark={optionMark(question, verdict)}
        isLocked={session.phase.kind !== "choosing"}
        labelledBy={promptId}
        describedBy={hintId}
        onChoose={session.choose}
      />
      <div className="flex max-w-full flex-col items-start gap-2">
        <FieldErrorText id={`${id}-message`} text={session.message} />
        <MainButton session={session} hintId={hintId} />
      </div>
      {verdict?.isCorrect ? (
        <div className="explanation">
          <h3 className="text-lg font-semibold">{quizExplanationHeading}</h3>
          {verdict.explanation}
        </div>
      ) : null}
    </div>
  );
}

type OptionMark = keyof typeof quizOptionMarks;

/**
 * The mark of every chosen option. A wrong answer to a `multiple` question has none: the verdict is of
 * the set, and a mark per option would say which of them are in the key.
 */
function optionMark(
  question: QuizViewQuestion,
  verdict: CheckedQuestionView | null,
): OptionMark | null {
  if (verdict === null) return null;
  if (verdict.isCorrect) return "right";
  return question.type === "single" ? "wrong" : null;
}

interface OptionsProps {
  question: QuizViewQuestion;
  chosen: readonly string[];
  mark: OptionMark | null;
  isLocked: boolean;
  labelledBy: string;
  describedBy: string;
  onChoose(optionIds: string[]): void;
}

function Options({
  question,
  chosen,
  mark,
  isLocked,
  labelledBy,
  describedBy,
  onChoose,
}: OptionsProps): ReactElement {
  const groupProps = {
    "data-variant": "plain",
    "aria-labelledby": labelledBy,
    "aria-describedby": describedBy,
    "aria-disabled": isLocked || undefined,
  };
  const controlProps = { "aria-disabled": isLocked || undefined };
  const rowOf = (option: QuizViewQuestion["options"][number], control: ReactNode): ReactElement => (
    <OptionRow
      key={option.id}
      control={control}
      text={option.text}
      mark={chosen.includes(option.id) ? mark : null}
    />
  );
  if (question.type === "single") {
    return (
      <RadioGroup
        className="choice-group gap-0.5"
        value={chosen[0] ?? ""}
        onValueChange={(optionId) => onChoose([optionId])}
        {...groupProps}
      >
        {question.options.map((option) =>
          rowOf(option, <RadioGroupItem value={option.id} {...controlProps} />),
        )}
      </RadioGroup>
    );
  }
  return (
    <div role="group" className="choice-group flex flex-col gap-0.5" {...groupProps}>
      {question.options.map((option) =>
        rowOf(
          option,
          <Checkbox
            value={option.id}
            checked={chosen.includes(option.id)}
            onCheckedChange={(checked) =>
              onChoose(
                checked === true
                  ? [...chosen, option.id]
                  : chosen.filter((chosenId) => chosenId !== option.id),
              )
            }
            {...controlProps}
          />,
        ),
      )}
    </div>
  );
}

interface OptionRowProps {
  control: ReactNode;
  text: ReactNode;
  mark: OptionMark | null;
}

const MARK_ICONS = { right: CheckIcon, wrong: XIcon } as const;

function OptionRow({ control, text, mark }: OptionRowProps): ReactElement {
  const MarkIcon = mark === null ? null : MARK_ICONS[mark];
  return (
    <label className="choice" data-verdict={mark ?? undefined}>
      {control}
      <span className="choice-text min-w-0 wrap-anywhere">
        {text}
        {mark === null ? null : <span className="sr-only">{quizOptionMarks[mark]}</span>}
      </span>
      {MarkIcon === null ? null : <MarkIcon aria-hidden className="mt-1 size-4 shrink-0" />}
    </label>
  );
}

const verdictButtonClassName = {
  right: "bg-success text-success-foreground hover:bg-success",
  wrong: "bg-destructive text-destructive-foreground hover:bg-destructive",
} as const;

/** One button in one place: it checks, then carries the verdict and goes on, so focus never moves. */
function MainButton({
  session,
  hintId,
}: {
  session: OrdinaryQuizSession;
  hintId: string;
}): ReactElement {
  const reasonId = useId();
  const { phase, chosen, view } = session;
  const verdict = phase.kind === "checked" ? phase.verdict : null;
  const isChecking = phase.kind === "checking";
  const isSessionExpired = phase.kind === "session-expired";
  const isDisabled = verdict === null && (phase.kind !== "choosing" || chosen.length === 0);
  const tone = verdict === null ? null : verdict.isCorrect ? "right" : "wrong";
  return (
    <>
      <Button
        type="button"
        aria-disabled={isDisabled || undefined}
        aria-busy={isChecking || undefined}
        aria-describedby={isSessionExpired ? `${hintId} ${reasonId}` : hintId}
        data-verdict={tone ?? undefined}
        className={tone === null ? undefined : verdictButtonClassName[tone]}
        // Safari does not focus a clicked button, and the verdict must be where focus is.
        onKeyDown={preventHeldEnter}
        onClick={(event) => {
          event.currentTarget.focus();
          if (verdict === null) session.check();
          else if (!isMultiClickRepeat(event)) session.goOn();
        }}
      >
        {verdict !== null
          ? quizVerdictLabel(verdict.isCorrect, view.result !== null)
          : isChecking
            ? quizCheckingLabel
            : runChecksLabel}
      </Button>
      {isSessionExpired ? (
        <p id={reasonId} className="text-sm text-muted-foreground">
          {signInAgainFirstReason}
        </p>
      ) : null}
    </>
  );
}

interface ResultProps {
  ref: React.RefObject<HTMLDivElement | null>;
  view: OrdinaryQuizView;
  result: OrdinaryQuizResultView;
  /** Why the check that brought this result was refused. */
  message: string | null;
}

function Result({ ref, view, result, message }: ResultProps): ReactElement {
  const id = useId();
  const [reviewMode, setReviewMode] = useState<QuizReviewMode>("wrong");
  const { correctCount, questionCount, requiredCorrect } = result;
  const titleOf = result.isPassed ? quizPassedResultLine : quizScoreLine;
  return (
    <>
      <div className="flex flex-col gap-2">
        <FieldErrorText id={`${id}-message`} text={message} />
        <div
          ref={ref}
          role="group"
          tabIndex={-1}
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-text`}
          className="quiz-result"
        >
          <h2 id={`${id}-title`} className="text-xl font-semibold">
            {titleOf(correctCount, questionCount, requiredCorrect)}
          </h2>
          <p id={`${id}-text`}>{result.isPassed ? quizReviewBelowLine : quizNewAttemptLine}</p>
        </div>
      </div>
      {result.isPassed ? (
        <QuizReview
          view={{ questions: view.questions, review: result.review }}
          answers={result.answers}
          mode={reviewMode}
          onModeChange={setReviewMode}
        />
      ) : null}
    </>
  );
}
