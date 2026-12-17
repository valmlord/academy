"use client";

import { cn } from "cn";
import { type ReactElement, useId } from "react";
import { StatusIcon } from "@/components/status-icon";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  quizCorrectAnswerMark,
  quizExactSetNote,
  quizExplanationHeading,
  quizQuestionHeading,
  quizVerdictWords,
  quizYourAnswerMark,
} from "@/lib/copy";
import type { QuizReviewEntry, QuizViewQuestion } from "@/lib/quiz/view";

// One question of the quiz panel (design/flows/quiz.md "Question block"): named by its heading, described
// by its prompt, and in the review a static list with marks in words, because a disabled input would make
// the learner's own answer faint.

const choiceClassName = "flex w-fit max-w-full cursor-pointer items-start gap-3";

export interface QuizQuestionProps {
  question: QuizViewQuestion;
  index: number;
  total: number;
  chosen: readonly string[];
  /** While a send is going the options are aria-disabled and ignore changes (quiz.md "Sending"). */
  isLocked: boolean;
  onChoose(optionIds: string[]): void;
}

export function QuizQuestion({
  question,
  index,
  total,
  chosen,
  isLocked,
  onChoose,
}: QuizQuestionProps): ReactElement {
  const ids = useQuestionIds();
  const isMultiple = question.type === "multiple";
  const groupProps = {
    "aria-labelledby": ids.heading,
    "aria-describedby": isMultiple ? `${ids.prompt} ${ids.note}` : ids.prompt,
    "aria-disabled": isLocked || undefined,
  };
  return (
    <div className="flex flex-col gap-2">
      <h3 id={ids.heading} className="font-semibold">
        {quizQuestionHeading(index, total)}
      </h3>
      <div id={ids.prompt}>{question.prompt}</div>
      {isMultiple ? (
        <p id={ids.note} className="text-sm text-muted-foreground">
          {quizExactSetNote}
        </p>
      ) : null}
      {isMultiple ? (
        <div role="group" className="flex flex-col gap-3" {...groupProps}>
          {question.options.map((option) => (
            <label key={option.id} className={choiceClassName}>
              <Checkbox
                value={option.id}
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
              <span className="min-w-0 wrap-anywhere">{option.text}</span>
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
            <label key={option.id} className={choiceClassName}>
              <RadioGroupItem value={option.id} aria-disabled={isLocked || undefined} />
              <span className="min-w-0 wrap-anywhere">{option.text}</span>
            </label>
          ))}
        </RadioGroup>
      )}
    </div>
  );
}

export interface QuizReviewQuestionProps {
  question: QuizViewQuestion;
  index: number;
  total: number;
  chosen: readonly string[];
  review: QuizReviewEntry;
}

export function QuizReviewQuestion({
  question,
  index,
  total,
  chosen,
  review,
}: QuizReviewQuestionProps): ReactElement {
  const isCorrect =
    chosen.length === review.correct.length && review.correct.every((id) => chosen.includes(id));
  return (
    <div className="flex flex-col gap-2">
      <h3 className="flex flex-wrap items-center gap-2 font-semibold">
        {quizQuestionHeading(index, total)}
        <span className="inline-flex items-center gap-1.5 text-sm font-normal">
          <StatusIcon kind={isCorrect ? "success" : "destructive"} />
          {isCorrect ? quizVerdictWords.correct : quizVerdictWords.wrong}
        </span>
      </h3>
      {question.prompt}
      <ul className="flex flex-col gap-3">
        {question.options.map((option) => {
          const isChosen = chosen.includes(option.id);
          const isKey = review.correct.includes(option.id);
          return (
            <li key={option.id} className="flex items-start gap-3">
              <span
                aria-hidden
                data-checked={isChosen}
                className={cn(
                  "mt-1 inline-grid size-4 shrink-0 place-content-center border border-input bg-background text-primary",
                  question.type === "single" ? "rounded-full" : "rounded-sm",
                )}
              >
                {isChosen ? <span className="size-2 rounded-full bg-current" /> : null}
              </span>
              <span className="flex min-w-0 flex-col gap-1 wrap-anywhere">
                <span>{option.text}</span>
                {isChosen || isKey ? (
                  <span className="flex flex-wrap gap-3 text-sm">
                    {isChosen ? <Mark kind="info" text={quizYourAnswerMark} /> : null}
                    {isKey ? <Mark kind="success" text={quizCorrectAnswerMark} /> : null}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      <h4 className="font-semibold">{quizExplanationHeading}</h4>
      {review.explanation}
    </div>
  );
}

function Mark({ kind, text }: { kind: "info" | "success"; text: string }): ReactElement {
  return (
    <span className="inline-flex items-center gap-1.5">
      <StatusIcon kind={kind} />
      {text}
    </span>
  );
}

function useQuestionIds(): { heading: string; prompt: string; note: string } {
  const id = useId();
  return { heading: `${id}-heading`, prompt: `${id}-prompt`, note: `${id}-note` };
}
