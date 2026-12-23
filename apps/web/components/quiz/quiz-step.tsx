"use client";

import { cn } from "cn";
import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import { TASK_BLOCK_TRIGGER_ID } from "@/components/lesson/lesson-panels";
import { StepEndNav } from "@/components/lesson-steps/step-frame";
import { useStepState } from "@/components/lesson-steps/step-state-context";
import { Button } from "@/components/ui/button";
import { collapsibleTriggerClassName } from "@/components/ui/collapsible";
import { taskBlockLabel } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import type { LessonOutcome } from "@/lib/progress/rules";
import { quizModeOf } from "@/lib/quiz/mode";
import { quizRulesNote } from "@/lib/quiz/rules-note";
import { quizDraftKey } from "./quiz-draft";
import { isQuizResultShown, QuizPanel } from "./quiz-panel";
import { type LessonQuiz, useQuizSession } from "./use-quiz-session";

const TASK_BLOCK_BODY_ID = "task-block-body";

// The render ids of quiz step pages this tab has shown. A page the router restores from its cache
// brings the id it was first rendered with, which is how the step tells that restore from a new
// render (design/flows/quiz.md "Return").
const shownRenderIds = new Set<string>();

export interface QuizStepProps {
  quiz: LessonQuiz;
  /** Keys the ordinary mode's draft with the course and lesson. */
  userId: string;
  /** New for every server render of the page. */
  renderId: string;
  /**
   * The "Задание" block's body on a lesson with no practice step (A525-17); null when the lesson
   * has practice.
   */
  task: ReactNode | null;
  /** "Далее" at the end of `main` below the rail breakpoint. */
  next: NextStepTarget;
  /** The lesson outcome the page read; null when the check state was not read. */
  lessonOutcome: LessonOutcome | null;
  hasPractice: boolean;
}

// The quiz step's content below the step header (design/pages/lesson-quiz, proto.css `.quiz-step`):
// the "Задание" block above question 1's view on a lesson with no practice step, the quiz in its
// mode (A525-6), and, once a result block or the review shows, the step end's "Далее". It owns the
// quiz session and publishes the quiz state to the page, so "Далее" and the rail's "Квиз" mark
// follow a send at once.
export function QuizStep({
  quiz,
  userId,
  renderId,
  task,
  next,
  lessonOutcome,
  hasPractice,
}: QuizStepProps): ReactElement {
  const mode = quizModeOf(quiz.initial?.questions.length ?? 0);
  const session = useQuizSession(quiz, {
    mode,
    draftKey: quizDraftKey(userId, quiz.courseId, quiz.lessonId),
  });
  const [isTaskOpen, setIsTaskOpen] = useState(true);
  const stepState = useStepState();
  const setQuizState = stepState?.setQuizState;
  const quizState = session.view?.state ?? null;
  const reread = session.reread;

  useEffect(() => {
    setQuizState?.(quizState);
  }, [setQuizState, quizState]);

  // Only a new page render is checked, never a change of the session's own state, so `reread` is
  // left out.
  useEffect(() => {
    if (shownRenderIds.has(renderId)) {
      reread();
      return;
    }
    shownRenderIds.add(renderId);
  }, [renderId]);

  const view = session.view;
  const isQuestionOneShown = session.shown.kind === "question" && session.shown.index === 0;
  const isFirstQuestionShown = view === null || (view.state === "open" && isQuestionOneShown);
  const rulesNote = isQuestionOneShown
    ? quizRulesNote({ quiz: view, hasPractice, lessonOutcome })
    : null;
  return (
    <>
      <div className="quiz-step">
        {task !== null && isFirstQuestionShown ? (
          <div className="task-block">
            <h2>
              <Button
                id={TASK_BLOCK_TRIGGER_ID}
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={isTaskOpen}
                aria-controls={TASK_BLOCK_BODY_ID}
                className={cn("-ms-3 text-lg font-semibold", collapsibleTriggerClassName)}
                onClick={() => setIsTaskOpen((value) => !value)}
              >
                {taskBlockLabel}
              </Button>
            </h2>
            <div id={TASK_BLOCK_BODY_ID} hidden={!isTaskOpen} className="prose task-block-body">
              {task}
            </div>
          </div>
        ) : null}
        <QuizPanel title={quiz.title} session={session} mode={mode} rulesNote={rulesNote} />
      </div>
      {isQuizResultShown(session, mode) ? (
        <StepEndNav next={next} nextVariant={stepState?.nextVariant ?? "outline"} />
      ) : null}
    </>
  );
}
