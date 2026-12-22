"use client";

import { cn } from "cn";
import { type ReactElement, type ReactNode, useId } from "react";
import { FieldErrorText } from "@/components/auth-form-parts";
import { Checkbox } from "@/components/ui/checkbox";
import {
  progressIndicatorClassName,
  progressTrackClassName,
} from "@/components/ui/progress-styles";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  quizExactSetNote,
  quizPickLine,
  quizQuestionHeading,
  quizQuestionMessages,
} from "@/lib/copy";
import type { QuizViewQuestion } from "@/lib/quiz/view";

// One open question of the quiz panel (design/flows/quiz.md "Question block"): named by its heading, described
// by its prompt, its options drawn as cards (README "Choice Card", #517).

// README "RadioGroup and Checkbox": the Choice Card class string, plus proto.css `.choice`'s pointer. The card draws
// the focus ring, so the control's own outline is off; forced colours drop the shadow and tint, so a checked card
// takes a 2px Highlight border there.
const optionCardClassName =
  "flex w-full cursor-pointer items-start gap-3 rounded-lg border bg-background p-4 text-base hover:border-input hover:bg-[color-mix(in_oklab,var(--muted)_60%,var(--background))] has-data-[state=checked]:border-primary has-data-[state=checked]:shadow-[inset_0_0_0_1px_var(--primary)] has-data-[state=checked]:bg-[color-mix(in_oklab,var(--primary)_10%,var(--background))] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring forced-colors:has-data-[state=checked]:border-2 forced-colors:has-data-[state=checked]:border-[Highlight]";
// Locked while sending: the hover is dropped and the cursor is not-allowed. The checked look stays, because
// Tailwind orders the has-* variants after hover.
const lockedOptionCardClassName = "cursor-not-allowed hover:border-border hover:bg-background";
const optionControlClassName = "focus-visible:outline-none";

export interface QuizQuestionProps {
  question: QuizViewQuestion;
  index: number;
  total: number;
  chosen: readonly string[];
  /** While a send is going the options are aria-disabled and ignore changes (quiz.md "Sending"). */
  isLocked: boolean;
  /** "Выберите ответ" under an unanswered question after a blocked send (AC34). */
  isMessageShown: boolean;
  onChoose(optionIds: string[]): void;
  /**
   * The ordinary mode's heading (A525-6): "Вопрос I из Q" over the thin bar, which says nothing the
   * heading does not.
   */
  hasProgressBar?: boolean;
  /** Right above the options: the ordinary mode's error summary on question Q's view. */
  beforeOptions?: ReactNode;
}

// README "Ordinary mode of the quiz step": a space-1 bar with no border on the muted track.
const thinTrackClassName = cn(progressTrackClassName, "h-1 border-0 bg-muted");

export function QuizQuestion({
  question,
  index,
  total,
  chosen,
  isLocked,
  isMessageShown,
  onChoose,
  hasProgressBar = false,
  beforeOptions,
}: QuizQuestionProps): ReactElement {
  const ids = useQuestionIds();
  const isMultiple = question.type === "multiple";
  // AC128: prompt, note, pick line, message, only those shown, in that order.
  const describedBy = [
    ids.prompt,
    isMultiple ? ids.note : null,
    isMultiple ? ids.pick : null,
    isMessageShown ? ids.message : null,
  ].filter((id) => id !== null);
  const groupProps = {
    "aria-labelledby": ids.heading,
    "aria-describedby": describedBy.join(" "),
    "aria-disabled": isLocked || undefined,
  };
  const cardClassName = cn(optionCardClassName, isLocked && lockedOptionCardClassName);
  return (
    <div className="question">
      {hasProgressBar ? (
        <div className="question-progress">
          <h3 id={ids.heading} tabIndex={-1}>
            {quizQuestionHeading(index, total)}
          </h3>
          <div aria-hidden className={thinTrackClassName}>
            <span
              className={progressIndicatorClassName}
              style={{ width: `${(index / total) * 100}%` }}
            />
          </div>
        </div>
      ) : (
        <h3 id={ids.heading} tabIndex={-1}>
          {quizQuestionHeading(index, total)}
        </h3>
      )}
      <div id={ids.prompt} className="quiz-prompt">
        {question.prompt}
      </div>
      {isMultiple ? (
        <p id={ids.note} className="text-sm text-muted-foreground">
          {quizExactSetNote}
        </p>
      ) : null}
      {isMultiple ? (
        <p id={ids.pick} className="text-sm text-muted-foreground">
          {quizPickLine(chosen.length)}
        </p>
      ) : null}
      {beforeOptions}
      <FieldErrorText
        id={ids.message}
        text={isMessageShown ? quizQuestionMessages[question.type] : null}
      />
      {isMultiple ? (
        <div role="group" className="flex flex-col gap-3" {...groupProps}>
          {question.options.map((option) => (
            <label key={option.id} className={cardClassName}>
              <Checkbox
                value={option.id}
                className={optionControlClassName}
                checked={chosen.includes(option.id)}
                aria-disabled={isLocked || undefined}
                onCheckedChange={(checked) =>
                  onChoose(
                    checked === true
                      ? [...chosen, option.id]
                      : chosen.filter((chosenId) => chosenId !== option.id),
                  )
                }
              />
              <span className="choice-text min-w-0 wrap-anywhere">{option.text}</span>
            </label>
          ))}
        </div>
      ) : (
        <RadioGroup
          value={chosen[0] ?? ""}
          onValueChange={(optionId) => onChoose([optionId])}
          {...groupProps}
        >
          {question.options.map((option) => (
            <label key={option.id} className={cardClassName}>
              <RadioGroupItem
                value={option.id}
                className={optionControlClassName}
                aria-disabled={isLocked || undefined}
              />
              <span className="choice-text min-w-0 wrap-anywhere">{option.text}</span>
            </label>
          ))}
        </RadioGroup>
      )}
    </div>
  );
}

interface QuestionIds {
  heading: string;
  prompt: string;
  note: string;
  pick: string;
  message: string;
}

function useQuestionIds(): QuestionIds {
  const id = useId();
  return {
    heading: `${id}-heading`,
    prompt: `${id}-prompt`,
    note: `${id}-note`,
    pick: `${id}-pick`,
    message: `${id}-message`,
  };
}
