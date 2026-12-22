import { notFound, redirect } from "next/navigation";
import type { ReactElement } from "react";
import { readFirstCheckState } from "@/components/check-bar/check-bar-slot";
import { CourseError } from "@/components/course-error";
import { StepFrame } from "@/components/lesson-steps/step-frame";
import { STEP_TITLE_ID } from "@/components/lesson-steps/step-header";
import { courseErrorTitle } from "@/lib/copy";
import { getCourseById } from "@/lib/course/server";
import { findLesson } from "@/lib/course/view";
import {
  bareLessonTarget,
  needsCheckState,
  type OlderLinkQuery,
  readOlderLinkQuery,
} from "@/lib/lesson-steps/bare-target";
import { LESSON_STEPS, lessonSteps } from "@/lib/lesson-steps/steps";
import { lessonPath, lessonStepPath } from "@/lib/routes";
import { requireSession } from "@/lib/session";

type LessonPageProps = PageProps<"/courses/[courseId]/lessons/[lessonId]">;

function withQuery(path: string, query: URLSearchParams): string {
  return query.size === 0 ? path : `${path}?${query.toString()}`;
}

// The lesson is not read before the session check, so the sign-in return keeps every `tab` some
// lesson maps and an attempt id only beside `checks`; the redirect after sign-in maps it for this
// lesson. Rebuilt with URLSearchParams, so no raw query value reaches the return path.
function returnPath(courseId: string, lessonId: string, older: OlderLinkQuery): string {
  const query = new URLSearchParams();
  if (older.tab !== null) query.set("tab", older.tab);
  if (older.attempt !== null) query.set("attempt", older.attempt);
  return withQuery(lessonPath(courseId, lessonId), query);
}

// design/flows/frame-and-steps.md "Which step the bare URL opens" and F37: the bare lesson URL has
// no page of its own. It answers with a 307 to the step its check state or an older `?tab=` picks,
// the target built from the ids the course read found, never from the route params. A course that
// cannot be read shows its error here, with no redirect; its retry hands its focus over to
// whichever step the redirect then reaches, all three named because the lesson's steps are unknown
// while the course is.
export default async function LessonPage({
  params,
  searchParams,
}: LessonPageProps): Promise<ReactElement> {
  const { courseId, lessonId } = await params;
  const older = readOlderLinkQuery(await searchParams);
  await requireSession(returnPath(courseId, lessonId, older));
  const course = await getCourseById(courseId);
  if (course.kind === "not-found") notFound();
  if (course.kind !== "course") {
    return (
      <StepFrame rail={null}>
        <title>{courseErrorTitle}</title>
        <CourseError
          successTargetId={STEP_TITLE_ID}
          redirectPathnames={LESSON_STEPS.map((step) => lessonStepPath(courseId, lessonId, step))}
        />
      </StepFrame>
    );
  }
  const found = findLesson(course.tree, lessonId);
  if (found === undefined) notFound();
  const foundCourseId = course.tree.id;
  const foundLessonId = found.node.lesson.id;
  const steps = lessonSteps(found.node.lesson);
  const checkState = needsCheckState(steps, older)
    ? await readFirstCheckState({
        lesson: found.node.lesson,
        courseId: foundCourseId,
        lessonId: foundLessonId,
      })
    : null;
  const target = bareLessonTarget(steps, older, checkState);
  redirect(withQuery(lessonStepPath(foundCourseId, foundLessonId, target.step), target.query));
}
