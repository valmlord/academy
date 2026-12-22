import { notFound } from "next/navigation";
import type { ReactElement } from "react";
import { CourseError } from "@/components/course-error";
import {
  LessonTextError,
  readLessonTextOrNull,
  THEORY_TEXT_ID,
  TheoryStepText,
} from "@/components/lesson/lesson-text";
import { PrerequisiteAlert } from "@/components/lesson/prerequisite-alert";
import { RailTableOfContents } from "@/components/lesson/toc";
import { ModuleLessons } from "@/components/lesson-steps/module-lessons";
import { StepEndNav, StepFrame, StepRail } from "@/components/lesson-steps/step-frame";
import { STEP_TITLE_ID, StepHeader } from "@/components/lesson-steps/step-header";
import { StepIdleWatch } from "@/components/lesson-steps/step-idle-watch";
import { sectionsOf } from "@/components/markdown/headings";
import { courseErrorTitle, stepTitle } from "@/lib/copy";
import { startStepPage } from "@/lib/lesson-steps/load";
import { nextStepTarget } from "@/lib/lesson-steps/next-step";
import { toStepRailView } from "@/lib/lesson-steps/rail-view";
import { hasStep } from "@/lib/lesson-steps/steps";
import { lessonStepPath } from "@/lib/routes";
import { requireSession } from "@/lib/session";

type TheoryPageProps = PageProps<"/courses/[courseId]/lessons/[lessonId]/theory">;

// The theory step (design/pages/lesson-theory): the step header, the text with its sources, and the next-step link
// in the rail from 80rem or in the header and at the end of the text below it. That link is the page's primary
// action here. When
// theory.md cannot be read, the header and the rail stay and the text's place shows its error with its retry button.
export default async function TheoryPage({ params }: TheoryPageProps): Promise<ReactElement> {
  const { courseId, lessonId } = await params;
  const session = await requireSession(lessonStepPath(courseId, lessonId, "theory"));
  const load = await startStepPage(courseId, lessonId, "theory", session.user.id);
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
  const next = nextStepTarget(tree, lesson.id, "theory");
  const rail = toStepRailView({
    tree,
    lessonId: lesson.id,
    step: "theory",
    progress,
    // A rejected read shows the failed read's look, no marks; startStepPage has logged it.
    checkState: checkState.then(
      (read) => (read?.kind === "state" ? read.state : null),
      () => null,
    ),
  });
  const markdown = await readLessonTextOrNull(found.node.dir, "theory");
  return (
    <StepFrame
      rail={
        <StepRail
          next={next}
          nextVariant="default"
          moduleLessons={<ModuleLessons rail={rail} listClassName="-mx-3" />}
        >
          {markdown === null ? null : <RailTableOfContents sections={sectionsOf(markdown)} />}
        </StepRail>
      }
    >
      <title>{stepTitle("theory", lesson.title)}</title>
      {hasStep(steps, "practice") ? (
        <StepIdleWatch
          courseId={tree.id}
          lessonId={lesson.id}
          gatePath={lessonStepPath(tree.id, lesson.id, "theory")}
          practiceHref={lessonStepPath(tree.id, lesson.id, "practice")}
        />
      ) : null}
      <StepHeader
        lesson={lesson}
        step="theory"
        next={next}
        nextVariant="default"
        moduleLessons={<ModuleLessons rail={rail} />}
      >
        <PrerequisiteAlert
          courseId={lesson.courseId}
          prerequisites={lesson.prerequisites}
          className="mt-2"
        />
      </StepHeader>
      {markdown === null ? (
        <LessonTextError kind="theory" successTargetId={THEORY_TEXT_ID} />
      ) : (
        <>
          <TheoryStepText markdown={markdown} sources={lesson.sources} />
          <StepEndNav next={next} nextVariant="default" />
        </>
      )}
    </StepFrame>
  );
}
