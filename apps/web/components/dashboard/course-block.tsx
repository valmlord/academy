import Link from "next/link";
import type { ReactElement } from "react";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { headingLinkClassName, inlineLinkClassName } from "@/components/ui/link-styles";
import { courseErrorTitle, nextLessonLinkLabel, noReadyLessonsMessage } from "@/lib/copy";
import { courseElementId } from "@/lib/course/element-id";
import type { CourseBlockView } from "@/lib/course/view";
import { catalogPath } from "@/lib/routes";
import { CourseProgress } from "./course-progress";
import { LoadErrorAlert } from "./load-error";
import { nextLessonHref } from "./next-lesson-card";

// RG2: a block retry's guard block is the block's own section.
const BLOCK_GUARD_SELECTOR = "section";

// design/pages/dashboard F20.2-F20.4, ES1 and ES3: one course's block, named by its h2. In the readable and empty
// forms the h2's whole text links to the course's catalog; the readable form adds the next-lesson link into this
// course while it has a next lesson, and the course line and the module rows while progress reads (with neither,
// ES3's heading-only block); the empty form adds only the Empty text. In the error form the h2 holds the course
// name as plain text, followed by an error Alert whose retry button is described by the h2.
export function CourseBlock({ block }: { block: CourseBlockView }): ReactElement {
  const headingId = courseElementId(block.courseId, "heading");
  if (block.form === "error") {
    return (
      <section aria-labelledby={headingId} className="flex flex-col gap-2">
        <h2 id={headingId} tabIndex={-1} className="text-lg font-semibold">
          {block.courseName}
        </h2>
        <LoadErrorAlert
          titleId={courseElementId(block.courseId, "error-title")}
          titleLevel={3}
          title={courseErrorTitle}
          describedById={headingId}
          successTargetId={headingId}
          guardBlockSelector={BLOCK_GUARD_SELECTOR}
        />
      </section>
    );
  }
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} tabIndex={-1} className="text-lg font-semibold">
        <Link href={catalogPath(block.courseId)} className={headingLinkClassName}>
          {block.courseTitle}
        </Link>
      </h2>
      {block.form === "readable" ? (
        <>
          {block.nextLesson === null ? null : (
            <p>
              <Link
                href={nextLessonHref(block.courseId, block.nextLesson)}
                className={inlineLinkClassName}
              >
                {nextLessonLinkLabel(block.nextLesson.title)}
              </Link>
            </p>
          )}
          {block.progress === null ? null : (
            <CourseProgress courseId={block.courseId} progress={block.progress} />
          )}
        </>
      ) : (
        <Empty>
          <EmptyDescription>{noReadyLessonsMessage}</EmptyDescription>
        </Empty>
      )}
    </section>
  );
}
