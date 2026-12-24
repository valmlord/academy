"use client";

import { cn } from "cn";
import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import { FocusOnMount } from "@/components/focus-on-mount";
import { TASK_BLOCK_TRIGGER_ID } from "@/components/lesson/lesson-panels";
import { StepEndNav } from "@/components/lesson-steps/step-frame";
import { useStepState } from "@/components/lesson-steps/step-state-context";
import { RetryButton } from "@/components/retry-button";
import { StatusIcon } from "@/components/status-icon";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { collapsibleTriggerClassName } from "@/components/ui/collapsible";
import { quizLoadErrorTitle, taskBlockLabel } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import type { LessonOutcome } from "@/lib/progress/rules";
import { quizRulesNote } from "@/lib/quiz/rules-note";
import type { LessonQuizView, OrdinaryQuizView, QuizView } from "@/lib/quiz/view";
import type { QuizState } from "@/lib/quiz/view-data";
import { OrdinaryQuiz } from "./ordinary-quiz";
import { quizDraftKey } from "./quiz-draft";
import { QuizPanel } from "./quiz-panel";
import { QuizStatus } from "./quiz-status";
import {
  type CheckQuizQuestion,
  type ReadLessonQuiz,
  type RestartQuiz,
  useOrdinaryQuiz,
} from "./use-ordinary-quiz";
import { type SendQuizAnswers, useQuizSession } from "./use-quiz-session";

const TASK_BLOCK_BODY_ID = "task-block-body";
const LOAD_ERROR_TITLE_ID = "quiz-load-error-title";
// Names a repaired load in the retry's focus flag. Not the step h1's own id: the step header's arrival
// claims a flag with that id on every render, a load that failed again included.
const QUIZ_LOADED_FOCUS_ID = "quiz-loaded";

// The render ids of quiz step pages this tab has shown. A page the router restores from its cache
// brings the id it was first rendered with, which is how the step tells that restore from a new
// render (design/flows/quiz.md "Return").
const shownRenderIds = new Set<string>();

/** A lesson's quiz as the page hands it to the quiz step. */
export interface LessonQuiz {
  courseId: string;
  lessonId: string;
  /** The quiz check's title, shown by the exam only. */
  title: string;
  /** Null when the page could not read the quiz: the step shows the load error. */
  initial: LessonQuizView | null;
  /** The exam's one send. */
  send: SendQuizAnswers;
  /** The ordinary quiz's two actions. */
  checkQuestion: CheckQuizQuestion;
  restart: RestartQuiz;
  read: ReadLessonQuiz;
}

export interface QuizStepProps {
  quiz: LessonQuiz;
  /** The step h1: what a retry that loads the quiz focuses. */
  stepTitleId: string;
  /** Keys the ordinary quiz's draft with the course and lesson. */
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
}

// The quiz step's content below the step header (design/pages/lesson-quiz, proto.css `.quiz-step`):
// the "Задание" block above question 1's view on a lesson with no practice step, the quiz in the mode
// the server chose (A525-6), and, once a result or the review shows, the step end's "Далее". It
// publishes the quiz state to the page, so the rail's "Квиз" mark follows an answer at once.
export function QuizStep(props: QuizStepProps): ReactElement {
  const { quiz, stepTitleId } = props;
  const initial = quiz.initial;
  if (initial === null) return <UnreadStep {...props} />;
  return (
    <>
      <FocusOnMount id={QUIZ_LOADED_FOCUS_ID} targetId={stepTitleId} />
      {initial.mode === "ordinary" ? (
        <OrdinaryStep {...props} view={initial.view} />
      ) : (
        <ExamStep {...props} view={initial.view} />
      )}
    </>
  );
}

function OrdinaryStep({
  quiz,
  view: initial,
  userId,
  renderId,
  task,
  next,
}: QuizStepProps & { view: OrdinaryQuizView }): ReactElement {
  const draftKey = quizDraftKey(userId, quiz.courseId, quiz.lessonId);
  const session = useOrdinaryQuiz({ ...quiz, initial }, draftKey);
  const { screen } = session;
  usePublishQuizState(session.view.hasPassed ? "passed" : "open");
  useRereadOfCachedPage(renderId, session.reread);
  return (
    <StepBody
      task={task}
      isTaskShown={screen.kind === "question" && screen.index === 0}
      announcement={session.announcement}
      next={next}
      isEndShown={screen.kind === "result"}
    >
      <OrdinaryQuiz session={session} />
    </StepBody>
  );
}

function ExamStep({
  quiz,
  view: initial,
  renderId,
  task,
  next,
  lessonOutcome,
}: QuizStepProps & { view: QuizView }): ReactElement {
  const session = useQuizSession({ ...quiz, initial });
  const { view, shown } = session;
  usePublishQuizState(view.state);
  useRereadOfCachedPage(renderId, session.reread);
  const isQuestionOneShown = shown.kind === "question" && shown.index === 0;
  const rulesNote = isQuestionOneShown ? quizRulesNote({ quiz: view, lessonOutcome }) : null;
  return (
    <StepBody
      task={task}
      isTaskShown={view.state === "open" && isQuestionOneShown}
      announcement=""
      next={next}
      isEndShown={view.state !== "open"}
    >
      <QuizPanel title={quiz.title} session={session} rulesNote={rulesNote} />
    </StepBody>
  );
}

function UnreadStep({ task, next }: QuizStepProps): ReactElement {
  usePublishQuizState(null);
  const setRestart = useStepState()?.setRestart;
  useEffect(() => setRestart?.(() => null), [setRestart]);
  return (
    <StepBody task={task} isTaskShown announcement="" next={next} isEndShown={false}>
      <QuizLoadError />
    </StepBody>
  );
}

function usePublishQuizState(state: QuizState | null): void {
  const setQuizState = useStepState()?.setQuizState;
  useEffect(() => {
    setQuizState?.(state);
  }, [setQuizState, state]);
}

function useRereadOfCachedPage(renderId: string, reread: () => void): void {
  // Only a new page render is checked, never a change of the session's own state, so `reread` is
  // left out.
  useEffect(() => {
    if (shownRenderIds.has(renderId)) {
      reread();
      return;
    }
    shownRenderIds.add(renderId);
  }, [renderId]);
}

interface StepBodyProps {
  task: ReactNode | null;
  isTaskShown: boolean;
  announcement: string;
  next: NextStepTarget;
  isEndShown: boolean;
  children: ReactNode;
}

function StepBody({
  task,
  isTaskShown,
  announcement,
  next,
  isEndShown,
  children,
}: StepBodyProps): ReactElement {
  const [isTaskOpen, setIsTaskOpen] = useState(true);
  return (
    <>
      <QuizStatus text={announcement} />
      <div className="quiz-step">
        {task !== null && isTaskShown ? (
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
        {children}
      </div>
      {isEndShown ? <StepEndNav next={next} nextVariant="default" /> : null}
    </>
  );
}

// ia.md R2 page-level retry: a plain Alert whose title is a heading; a retry that fails again focuses
// it, one that loads the quiz focuses the step h1, because the mode is unknown until then.
function QuizLoadError(): ReactElement {
  return (
    <Alert variant="destructive" role={undefined}>
      <StatusIcon kind="destructive" />
      <AlertTitle>
        <h2 id={LOAD_ERROR_TITLE_ID} tabIndex={-1} className="text-sm">
          {quizLoadErrorTitle}
        </h2>
      </AlertTitle>
      <div className="mt-2 flex flex-wrap gap-2 group-has-[>svg]/alert:col-start-2">
        <RetryButton
          successTargetId={QUIZ_LOADED_FOCUS_ID}
          errorTargetId={LOAD_ERROR_TITLE_ID}
          describedById={LOAD_ERROR_TITLE_ID}
        />
      </div>
    </Alert>
  );
}
