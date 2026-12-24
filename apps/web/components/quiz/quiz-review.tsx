"use client";

import { cn } from "cn";
import { CheckIcon } from "lucide-react";
import { type ReactElement, useId, useState } from "react";
import { StatusIcon } from "@/components/status-icon";
import { Button } from "@/components/ui/button";
import { checkboxControlClassName, checkboxMarkClassName } from "@/components/ui/checkbox";
import { collapsibleTriggerClassName } from "@/components/ui/collapsible";
import { radioControlClassName, radioDotClassName } from "@/components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  quizAnswerAndExplanationLabel,
  quizCorrectAnswerMark,
  quizExplanationHeading,
  quizQuestionHeading,
  quizReviewAllLabel,
  quizReviewSwitchLabel,
  quizReviewWrongLabel,
  quizVerdictWords,
  quizYourAnswerMark,
} from "@/lib/copy";
import type { QuizReviewEntry, QuizView, QuizViewQuestion } from "@/lib/quiz/view";
import { isWrongAnswer, type QuizAnswers, wrongCount } from "./quiz-derive";
import type { QuizReviewMode } from "./use-quiz-session";

// The review of a passed quiz or a closed exam (quiz.md "Review list (#517)", AC130): the switch "Неверные: W" / "Все
// вопросы: Q", then one card per question. A wrong question shows its options with marks in words and its
// explanation; a correct one under "Все вопросы" keeps them behind "Ответ и пояснение". The collapsed content
// stays in the DOM, hidden, as the app's disclosures do (outcomes.tsx).

export interface QuizReviewProps {
  view: Pick<QuizView, "questions" | "review">;
  answers: QuizAnswers;
  mode: QuizReviewMode;
  onModeChange(mode: QuizReviewMode): void;
}

export function QuizReview({ view, answers, mode, onModeChange }: QuizReviewProps): ReactElement {
  const total = view.questions.length;
  const wrong = wrongCount(view, answers);
  // With nothing wrong there is no switch, and the list shows every question.
  const isWrongOnly = wrong > 0 && mode === "wrong";
  return (
    <div className="flex flex-col gap-6">
      {wrong > 0 ? (
        <ToggleGroup
          type="single"
          role="group"
          aria-label={quizReviewSwitchLabel}
          value={mode}
          onValueChange={(value) => {
            // A second press on the selected item asks Radix to deselect it: the switch always has one.
            if (value === "wrong" || value === "all") onModeChange(value);
          }}
        >
          {/* The arrows move focus without pressing; the acceptance says they move and select, so focus selects. */}
          <ToggleGroupItem value="wrong" onFocus={() => onModeChange("wrong")}>
            {quizReviewWrongLabel(wrong)}
          </ToggleGroupItem>
          <ToggleGroupItem value="all" onFocus={() => onModeChange("all")}>
            {quizReviewAllLabel(total)}
          </ToggleGroupItem>
        </ToggleGroup>
      ) : null}
      <div className="flex flex-col gap-4">
        {view.questions.map((question, index) => {
          const entry = view.review?.find((candidate) => candidate.questionId === question.id);
          if (entry === undefined) return null;
          const isWrong = isWrongAnswer(answers, entry);
          if (isWrongOnly && !isWrong) return null;
          return (
            <ReviewCard
              key={question.id}
              question={question}
              heading={quizQuestionHeading(index + 1, total)}
              chosen={answers[question.id] ?? []}
              entry={entry}
              isWrong={isWrong}
            />
          );
        })}
      </div>
    </div>
  );
}

interface ReviewCardProps {
  question: QuizViewQuestion;
  heading: string;
  chosen: readonly string[];
  entry: QuizReviewEntry;
  isWrong: boolean;
}

function ReviewCard({ question, heading, chosen, entry, isWrong }: ReviewCardProps): ReactElement {
  const answerId = useId();
  const [isAnswerShown, setIsAnswerShown] = useState(false);
  const answer = <ReviewAnswer question={question} chosen={chosen} entry={entry} />;
  return (
    <div className="question-card" data-correct={!isWrong}>
      <div className="question">
        {/* The verdict is inline, so the heading's name reads "Вопрос I из Q Неверно". */}
        <h3>
          {heading}{" "}
          <span className="verdict">
            <StatusIcon kind={isWrong ? "destructive" : "success"} />
            {isWrong ? quizVerdictWords.wrong : quizVerdictWords.correct}
          </span>
        </h3>
        <div className="quiz-prompt">{question.prompt}</div>
        {isWrong ? (
          answer
        ) : (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={`self-start ${collapsibleTriggerClassName}`}
              aria-expanded={isAnswerShown}
              aria-controls={answerId}
              onClick={() => setIsAnswerShown((shown) => !shown)}
            >
              {quizAnswerAndExplanationLabel}
            </Button>
            <div id={answerId} hidden={!isAnswerShown} className="flex flex-col gap-3">
              {answer}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The options with their marks, then the explanation. */
function ReviewAnswer({
  question,
  chosen,
  entry,
}: {
  question: QuizViewQuestion;
  chosen: readonly string[];
  entry: QuizReviewEntry;
}): ReactElement {
  return (
    <>
      <ul role="list" className="review-options">
        {question.options.map((option) => {
          const isChosen = chosen.includes(option.id);
          const isKey = entry.correct.includes(option.id);
          const verdict = isKey ? "correct" : isChosen ? "wrong" : undefined;
          return (
            <li key={option.id} className="review-option" data-verdict={verdict}>
              <ReviewControl type={question.type} isChosen={isChosen} />
              <span className="review-option-body">
                <span className="choice-text">{option.text}</span>
                {isChosen || isKey ? (
                  <span className="review-marks">
                    {isChosen ? <Mark kind="chosen" text={quizYourAnswerMark} /> : null}
                    {isKey ? <Mark kind="success" text={quizCorrectAnswerMark} /> : null}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="explanation">
        <h4 className="font-semibold">{quizExplanationHeading}</h4>
        {entry.explanation}
      </div>
    </>
  );
}

// The live radio or checkbox redrawn without an input (proto.css `.choice-indicator`). Forced colours would paint
// the radio's dot Canvas on Canvas, so there it asks for CanvasText itself; the check mark is a stroke and shows.
function ReviewControl({
  type,
  isChosen,
}: {
  type: QuizViewQuestion["type"];
  isChosen: boolean;
}): ReactElement {
  const isRadio = type === "single";
  const mark = isRadio ? (
    <span
      className={cn(
        radioDotClassName,
        "forced-colors:bg-[CanvasText] forced-colors:forced-color-adjust-none",
      )}
    />
  ) : (
    <CheckIcon className={checkboxMarkClassName} aria-hidden />
  );
  return (
    <span
      aria-hidden
      data-control={isRadio ? "radio" : "checkbox"}
      data-state={isChosen ? "checked" : "unchecked"}
      className={isRadio ? radioControlClassName : checkboxControlClassName}
    >
      {isChosen ? mark : null}
    </span>
  );
}

function Mark({ kind, text }: { kind: "chosen" | "success"; text: string }): ReactElement {
  return (
    <span className="inline-flex items-center gap-1.5">
      <StatusIcon kind={kind} />
      {text}
    </span>
  );
}
