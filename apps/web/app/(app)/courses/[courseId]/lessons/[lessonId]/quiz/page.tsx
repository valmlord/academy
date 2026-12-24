import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import type { ReactElement } from "react";
import { CourseError } from "@/components/course-error";
import { ModuleLessons } from "@/components/lesson-steps/module-lessons";
import { StepFrame, StepRail } from "@/components/lesson-steps/step-frame";
import { STEP_TITLE_ID, StepHeader } from "@/components/lesson-steps/step-header";
import { StepIdleWatch } from "@/components/lesson-steps/step-idle-watch";
import { StepStateProvider } from "@/components/lesson-steps/step-state-context";
import { QuizStep } from "@/components/quiz/quiz-step";
import { RestartQuizRow } from "@/components/quiz/restart-quiz-row";
import { TaskBlockBody } from "@/components/quiz/task-block";
import { courseErrorTitle, stepTitle } from "@/lib/copy";
import { loadStepPage } from "@/lib/lesson-steps/load";
import { nextStepTarget } from "@/lib/lesson-steps/next-step";
import { toStepRailView } from "@/lib/lesson-steps/rail-view";
import { hasStep } from "@/lib/lesson-steps/steps";
import { restartDisabledReason } from "@/lib/quiz/restart-state";
import { quizStateOf } from "@/lib/quiz/view";
import { lessonStepPath } from "@/lib/routes";
import { requireSession } from "@/lib/session";
import { checkQuizQuestion, readLessonQuiz, restartQuiz, sendQuizAnswers } from "../actions";

type QuizPageProps = PageProps<"/courses/[courseId]/lessons/[lessonId]/quiz">;

/** The quiz check of a lesson whose step set holds the quiz step: the step set guarantees one. */
class QuizStepWithoutQuizError extends Error {
  constructor(
    readonly courseId: string,
    readonly lessonId: string,
  ) {
    super(`the quiz step of ${courseId}/${lessonId} found no quiz check`);
    this.name = "QuizStepWithoutQuizError";
  }
}

// The quiz step (design/pages/lesson-quiz): the step header, on a lesson with no practice step the
// "Задание" block, then the quiz in its mode. "Далее" is the filled link whatever the quiz state:
// the quiz stops nobody from moving on.
export default async function QuizPage({ params }: QuizPageProps): Promise<ReactElement> {
  const { courseId, lessonId } = await params;
  const session = await requireSession(lessonStepPath(courseId, lessonId, "quiz"));
  const load = await loadStepPage(courseId, lessonId, "quiz", session.user.id);
  if (load.kind === "not-found") notFound();
  if (load.kind === "course-error") {
    return (
      <StepFrame rail={null}>
        <title>{courseErrorTitle}</title>
        <CourseError successTargetId={STEP_TITLE_ID} />
      </StepFrame>
    );
  }
  const { tree, found, lesson, steps, progress, checkState } = load.page;
  const quizCheck = found.node.lesson.checks.find((check) => check.kind === "quiz");
  if (quizCheck === undefined) throw new QuizStepWithoutQuizError(tree.id, lesson.id);
  const state = checkState?.kind === "state" ? checkState.state : null;
  const next = nextStepTarget(tree, lesson.id, "quiz");
  const rail = toStepRailView({
    tree,
    lessonId: lesson.id,
    step: "quiz",
    progress,
    checkState: state,
  });
  const initial = await readLessonQuiz(tree.id, lesson.id);
  return (
    <StepStateProvider
      initialQuizState={initial === null ? null : quizStateOf(initial)}
      initialRestart={initial === null ? null : { disabledReason: restartDisabledReason(initial) }}
    >
      <StepFrame
        rail={
          <StepRail
            next={next}
            nextVariant="default"
            moduleLessons={<ModuleLessons rail={rail} listClassName="-mx-3" />}
          >
            <RestartQuizRow className="border-t border-border pt-6" />
          </StepRail>
        }
      >
        <title>{stepTitle("quiz", lesson.title)}</title>
        {hasStep(steps, "practice") ? (
          <StepIdleWatch
            courseId={tree.id}
            lessonId={lesson.id}
            gatePath={lessonStepPath(tree.id, lesson.id, "quiz")}
            practiceHref={lessonStepPath(tree.id, lesson.id, "practice")}
          />
        ) : null}
        <StepHeader
          lesson={lesson}
          step="quiz"
          next={next}
          nextVariant="default"
          moduleLessons={<ModuleLessons rail={rail} />}
        >
          {/* The rail is not drawn below its breakpoint, so its control stands here. */}
          <RestartQuizRow className="items-start xl:hidden" />
        </StepHeader>
        <QuizStep
          // A retry that reads the quiz after a load error shows it as a fresh load would.
          key={initial === null ? "unread" : "read"}
          quiz={{
            courseId: tree.id,
            lessonId: lesson.id,
            title: quizCheck.title,
            initial,
            send: sendQuizAnswers,
            checkQuestion: checkQuizQuestion,
            restart: restartQuiz,
            read: readLessonQuiz,
          }}
          stepTitleId={STEP_TITLE_ID}
          userId={session.user.id}
          renderId={randomUUID()}
          task={hasStep(steps, "practice") ? null : <TaskBlockBody lessonDir={found.node.dir} />}
          next={next}
          lessonOutcome={state?.outcome ?? null}
        />
      </StepFrame>
    </StepStateProvider>
  );
}
