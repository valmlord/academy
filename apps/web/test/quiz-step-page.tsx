import type { ReactElement, ReactNode } from "react";
import { vi } from "vitest";
import {
  type StepState,
  StepStateProvider,
  useStepState,
} from "@/components/lesson-steps/step-state-context";
import { type LessonQuiz, QuizStep } from "@/components/quiz/quiz-step";
import { RestartQuizRow } from "@/components/quiz/restart-quiz-row";
import type {
  CheckQuizQuestion,
  ReadLessonQuiz,
  RestartQuiz,
} from "@/components/quiz/use-ordinary-quiz";
import type { SendQuizAnswers } from "@/components/quiz/use-quiz-session";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import type { LessonOutcome } from "@/lib/progress/rules";
import { type QuizAnswers, type QuizCheck, quizHashOf } from "@/lib/quiz/grade";
import { ordinaryQuizViewData, type StoredQuizRecord } from "@/lib/quiz/ordinary-view-data";
import { restartDisabledReason } from "@/lib/quiz/restart-state";
import { type LessonQuizView, quizStateOf, toOrdinaryQuizView } from "@/lib/quiz/view";
import { quizCheckOf, quizOf } from "./quiz-fixtures";

// The quiz page's client part as quiz/page.tsx puts it together: the step state, "Пройти заново" in its
// two places, the step h1 and the quiz step.

export const STEP_QUIZ = quizOf([{ correct: ["a"] }, { correct: ["b"] }]);
/** passScore 0.8 of two questions needs both right. */
export const STEP_CHECK: QuizCheck = quizCheckOf(0.8, 3);
export const USER_ID = "user";
export const STEP_TITLE_ID = "step-title";
export const PRACTICE: NextStepTarget = {
  kind: "step",
  lessonId: "l",
  step: "practice",
  href: "/courses/c/lessons/l/practice",
};

export interface OrdinaryState {
  attemptId?: string;
  /** The checked answers of the open attempt. */
  answers?: QuizAnswers;
  newest?: StoredQuizRecord | null;
  hasPassed?: boolean;
}

type OrdinaryLessonQuiz = Extract<LessonQuizView, { mode: "ordinary" }>;

export function ordinaryQuizOf(
  { attemptId = "attempt-1", answers = {}, newest = null, hasPassed = false }: OrdinaryState = {},
  quiz = STEP_QUIZ,
): OrdinaryLessonQuiz {
  const open = { attemptId, answers, quizHash: quizHashOf(quiz) };
  const data = ordinaryQuizViewData(quiz, STEP_CHECK, { hasPassed, open, newest }, "unused");
  return { mode: "ordinary", view: toOrdinaryQuizView(data) };
}

export const FAILED_RECORD: StoredQuizRecord = {
  attemptNumber: 1,
  answers: { q1: ["a"], q2: ["a"] },
  correctCount: 1,
  questionCount: 2,
  isPassed: false,
};
export const PASSED_RECORD: StoredQuizRecord = {
  attemptNumber: 1,
  answers: { q1: ["a"], q2: ["b"] },
  correctCount: 2,
  questionCount: 2,
  isPassed: true,
};

let renderSeq = 0;

export function newRenderId(): string {
  renderSeq += 1;
  return `render-${renderSeq}`;
}

export interface QuizStepPageProps {
  initial: LessonQuizView | null;
  renderId: string;
  send?: SendQuizAnswers;
  checkQuestion?: CheckQuizQuestion;
  restart?: RestartQuiz;
  read?: ReadLessonQuiz;
  task?: ReactNode | null;
  lessonOutcome?: LessonOutcome | null;
  onState?: (state: StepState | null) => void;
}

function StateProbe({ onState }: { onState: (state: StepState | null) => void }): null {
  onState(useStepState());
  return null;
}

export function QuizStepPage({
  initial,
  renderId,
  send = vi.fn<SendQuizAnswers>(),
  checkQuestion = vi.fn<CheckQuizQuestion>(),
  restart = vi.fn<RestartQuiz>(),
  read = vi.fn<ReadLessonQuiz>(async () => initial),
  task = null,
  lessonOutcome = "not-started",
  onState = () => undefined,
}: QuizStepPageProps): ReactElement {
  const quiz: LessonQuiz = {
    courseId: "c",
    lessonId: "l",
    title: "Quiz title",
    initial,
    send,
    checkQuestion,
    restart,
    read,
  };
  return (
    <StepStateProvider
      initialQuizState={initial === null ? null : quizStateOf(initial)}
      initialRestart={initial === null ? null : { disabledReason: restartDisabledReason(initial) }}
    >
      <StateProbe onState={onState} />
      <main>
        <h1 id={STEP_TITLE_ID} tabIndex={-1}>
          Step title
        </h1>
        <RestartQuizRow />
        <QuizStep
          key={initial === null ? "unread" : "read"}
          quiz={quiz}
          stepTitleId={STEP_TITLE_ID}
          userId={USER_ID}
          renderId={renderId}
          task={task}
          next={PRACTICE}
          lessonOutcome={lessonOutcome}
        />
      </main>
      <nav>
        <RestartQuizRow />
      </nav>
    </StepStateProvider>
  );
}
