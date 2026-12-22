import { notFound } from "next/navigation";
import type { ReactElement } from "react";
import { FragmentFocus } from "@/components/catalog/fragment-focus";
import { ModuleList } from "@/components/catalog/module-list";
import { ModuleSection } from "@/components/catalog/module-section";
import { OtherCourses } from "@/components/catalog/other-courses";
import { CourseError } from "@/components/course-error";
import { IconNote } from "@/components/dashboard/icon-note";
import { FocusOnMount } from "@/components/focus-on-mount";
import { courseErrorTitle, progressUnavailableTitle } from "@/lib/copy";
import { getCourseById, getOtherCourses } from "@/lib/course/server";
import { toCatalogView } from "@/lib/course/view";
import { getStoredProgress } from "@/lib/progress/server";
import { catalogPath } from "@/lib/routes";
import { requireSession } from "@/lib/session";

const TITLE_ID = "course-title";
const MAIN_CLASS_NAME = "mx-auto w-full max-w-6xl px-4 py-6";
const COLUMN_CLASS_NAME = "flex max-w-3xl flex-col gap-8";

// The other-courses section when the listing holds another course in the course id form (A218-14); none on a
// root failure of that listing.
async function otherCoursesOf(courseId: string): Promise<ReactElement | null> {
  const others = await getOtherCourses(courseId);
  if (others.kind === "root-failure" || others.courses.length === 0) return null;
  return <OtherCourses courses={others.courses} />;
}

// design/pages/catalog: the course header, the module list, one section per module, then any other-courses
// section. A course id that names no course of the root is not found; a course that cannot be read shows the
// error Alert, whose title is the h1 (`#state-course-error`, catalog AC8), then any other-courses section
// (ES7); a root that cannot be read shows the error Alert alone (ES8).
// A progress read that fails shows the progress line under the description and no lesson status
// (catalog AC9).
export default async function CatalogPage({
  params,
}: PageProps<"/courses/[courseId]">): Promise<ReactElement> {
  const { courseId } = await params;
  // React cache(): the layout's session read, not a second one. The user id comes only from it.
  const session = await requireSession(catalogPath(courseId));
  const [course, progress] = await Promise.all([
    getCourseById(courseId),
    getStoredProgress(session.user.id),
  ]);
  if (course.kind === "not-found") notFound();
  if (course.kind !== "course") {
    return (
      <main id="main" tabIndex={-1} data-region className={MAIN_CLASS_NAME}>
        <title>{courseErrorTitle}</title>
        <div className={COLUMN_CLASS_NAME}>
          <CourseError successTargetId={TITLE_ID} />
          {course.kind === "course-failure" ? await otherCoursesOf(courseId) : null}
        </div>
      </main>
    );
  }
  const view = toCatalogView(course.tree, progress);
  // The other-courses section is the column's second child in both branches, so a retry that loads keeps its
  // DOM nodes and a focused link in it (catalog AC18). The Fragment's children stay flex items of the column.
  return (
    <main id="main" tabIndex={-1} data-region className={MAIN_CLASS_NAME}>
      <title>{view.title}</title>
      <div className={COLUMN_CLASS_NAME}>
        <>
          <div className="flex flex-col gap-2">
            <h1 id={TITLE_ID} tabIndex={-1} className="text-2xl font-semibold">
              {view.title}
            </h1>
            <FocusOnMount id={TITLE_ID} />
            <p className="text-muted-foreground">{view.description}</p>
            {view.isProgressUnavailable ? <IconNote text={progressUnavailableTitle} /> : null}
          </div>
          <ModuleList modules={view.modules} />
          <div>
            {view.modules.map((module) => (
              <ModuleSection key={module.id} courseId={view.id} module={module} />
            ))}
          </div>
        </>
        {await otherCoursesOf(courseId)}
      </div>
      <FragmentFocus />
    </main>
  );
}
