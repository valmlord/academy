import { notFound } from "next/navigation";
import type { ReactElement } from "react";
import { FragmentFocus } from "@/components/catalog/fragment-focus";
import { CourseLine } from "@/components/course/course-line";
import { Program } from "@/components/course/program";
import { CourseError } from "@/components/course-error";
import { FocusOnMount } from "@/components/focus-on-mount";
import { FRAME_COLUMN_CLASS_NAME, FRAME_MAIN_CLASS_NAME } from "@/components/frame/frame-page";
import { courseErrorTitle } from "@/lib/copy";
import { courseElementId } from "@/lib/course/element-id";
import { getCourseById } from "@/lib/course/server";
import { toCourseProgram, toModuleViews } from "@/lib/course/view";
import { closedExams } from "@/lib/lesson-steps/closed-exams";
import { getCheckMarks, getStoredProgress } from "@/lib/progress/server";
import { catalogPath } from "@/lib/routes";
import { requireSession } from "@/lib/session";

const TITLE_ID = "course-title";

// design/pages/catalog (F33, A764-13): the course header (h1, description, course line), then "Программа обучения".
// A course id that names no course of the root is not found; a course or a root that cannot be read shows the error
// Alert alone, whose title is the h1 (catalog AC7). A progress read that fails turns the course line into the
// progress-unavailable note and leaves the modules with no dot; one of the marks leaves every step dot empty.
export default async function CatalogPage({
  params,
}: PageProps<"/courses/[courseId]">): Promise<ReactElement> {
  const { courseId } = await params;
  // React cache(): the layout's session read, not a second one. The user id comes only from it.
  const session = await requireSession(catalogPath(courseId));
  const [course, progress, marks] = await Promise.all([
    getCourseById(courseId),
    getStoredProgress(session.user.id),
    getCheckMarks(session.user.id),
  ]);
  if (course.kind === "not-found") notFound();
  if (course.kind !== "course") {
    return (
      <main id="main" tabIndex={-1} data-region className={FRAME_MAIN_CLASS_NAME}>
        <title>{courseErrorTitle}</title>
        <div className={FRAME_COLUMN_CLASS_NAME}>
          <CourseError successTargetId={TITLE_ID} />
        </div>
      </main>
    );
  }
  const view = toCourseProgram(course.tree, progress);
  const modules = toModuleViews(
    course.tree,
    progress,
    marks,
    await closedExams([course.tree], marks),
  );
  return (
    <main id="main" tabIndex={-1} data-region className={FRAME_MAIN_CLASS_NAME}>
      <title>{view.title}</title>
      <div className={FRAME_COLUMN_CLASS_NAME}>
        <div className="flex flex-col gap-3">
          <h1 id={TITLE_ID} tabIndex={-1} className="text-2xl font-semibold">
            {view.title}
          </h1>
          <FocusOnMount id={TITLE_ID} />
          <p className="text-muted-foreground">{view.description}</p>
          <div className="max-w-96 pt-2">
            <CourseLine id={courseElementId(view.id, "line")} line={view.line} />
          </div>
        </div>
        <Program groups={[{ courseId: view.id, title: view.title, modules }]} isOneCourse />
      </div>
      <FragmentFocus />
    </main>
  );
}
