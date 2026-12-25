import { notFound } from "next/navigation";
import type { ReactElement } from "react";
import { CourseError } from "@/components/course-error";
import { THEORY_TEXT_ID } from "@/components/lesson/lesson-panels";
import {
  LessonTextError,
  readLessonTextOrNull,
  TheoryStepText,
} from "@/components/lesson/lesson-text";
import { PrerequisiteAlert } from "@/components/lesson/prerequisite-alert";
import { LessonContents } from "@/components/lesson/toc";
import { StepEndNav, StepFrame } from "@/components/lesson-steps/step-frame";
import { STEP_TITLE_ID, StepHeader } from "@/components/lesson-steps/step-header";
import { StepIdleWatch } from "@/components/lesson-steps/step-idle-watch";
import { RailControls } from "@/components/lesson-steps/step-rail";
import { sectionsOf } from "@/components/markdown/headings";
import { courseErrorTitle, stepTitle } from "@/lib/copy";
import { loadStepPage } from "@/lib/lesson-steps/load";
import { nextStepTarget } from "@/lib/lesson-steps/next-step";
import { hasStep } from "@/lib/lesson-steps/steps";
import { lessonStepPath } from "@/lib/routes";
import { requireSession } from "@/lib/session";

type TheoryPageProps = PageProps<"/courses/[courseId]/lessons/[lessonId]/theory">;

// The theory step (design/pages/lesson-theory): the step header, the text with its sources, and the rail's controls,
// beside them from 80rem, below it in the header, with the next-step link again at the end of the text. When theory.md
// cannot be read, the header and the rail stay and the text's place shows its error with its retry button.
export default async function TheoryPage({ params }: TheoryPageProps): Promise<ReactElement> {
  const { courseId, lessonId } = await params;
  const session = await requireSession(lessonStepPath(courseId, lessonId, "theory"));
  const load = await loadStepPage(courseId, lessonId, "theory", session.user.id);
  if (load.kind === "not-found") notFound();
  if (load.kind === "course-error") {
    return (
      <StepFrame rail={null}>
        <title>{courseErrorTitle}</title>
        <CourseError successTargetId={STEP_TITLE_ID} />
      </StepFrame>
    );
  }
  const { tree, found, lesson, steps, rail } = load.page;
  const next = nextStepTarget(tree, lesson.id, "theory");
  const markdown = await readLessonTextOrNull(found.node.dir, "theory");
  const controls = (
    <RailControls
      next={next}
      step="theory"
      progress={rail.progress}
      isLessonPassed={rail.isLessonPassed}
    >
      {markdown === null ? null : <LessonContents sections={sectionsOf(markdown)} />}
    </RailControls>
  );
  return (
    <StepFrame rail={{ courseId: tree.id, view: rail, controls }}>
      <title>{stepTitle("theory", lesson.title)}</title>
      {hasStep(steps, "practice") ? (
        <StepIdleWatch
          courseId={tree.id}
          lessonId={lesson.id}
          gatePath={lessonStepPath(tree.id, lesson.id, "theory")}
          practiceHref={lessonStepPath(tree.id, lesson.id, "practice")}
        />
      ) : null}
      <StepHeader lesson={lesson} step="theory" controls={controls}>
        <PrerequisiteAlert
          courseId={lesson.courseId}
          prerequisites={lesson.prerequisites}
          className="mt-4"
        />
      </StepHeader>
      {markdown === null ? (
        <LessonTextError kind="theory" successTargetId={THEORY_TEXT_ID} />
      ) : (
        <>
          <TheoryStepText markdown={markdown} sources={lesson.sources} />
          <StepEndNav next={next} />
        </>
      )}
    </StepFrame>
  );
}
