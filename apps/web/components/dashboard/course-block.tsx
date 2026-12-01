import Link from "next/link";
import type { ReactElement } from "react";
import { FocusOnMount } from "@/components/focus-on-mount";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import { headingLinkClassName, inlineLinkClassName } from "@/components/ui/link-styles";
import { courseErrorTitle, nextLessonLinkLabel, noReadyLessonsMessage } from "@/lib/copy";
import { courseElementId } from "@/lib/course/element-id";
import type { CourseBlockView } from "@/lib/course/view";
import { catalogPath, lessonPath } from "@/lib/routes";
import { CourseProgress } from "./course-progress";
import { LoadErrorAlert } from "./load-error";

// RG2: a block retry's guard block is the block's own section.
const BLOCK_GUARD_SELECTOR = "section";

// design/pages/dashboard F20.2-F20.4 and ES1: one course's block, named by its h2. In the readable and empty
// forms the h2's whole text links to the course's catalog; the readable form adds the next-lesson link into this
// course, the course line and the module rows, the empty form only the Empty text. In the error form the h2
// holds the course name as plain text, followed by an error Alert whose retry button is described by the h2.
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
      {/* Absent from the error form, so a retry of this block that loads finds it mounting in that retry's own
      commit. */}
      <FocusOnMount id={headingId} />
      {block.form === "readable" ? (
        <>
          {block.nextLesson === null ? null : (
            <p>
              <Link
                href={lessonPath(block.courseId, block.nextLesson.id)}
                className={inlineLinkClassName}
              >
                {nextLessonLinkLabel(block.nextLesson.title)}
              </Link>
            </p>
          )}
          <CourseProgress block={block} />
        </>
      ) : (
        <Empty>
          <EmptyDescription>{noReadyLessonsMessage}</EmptyDescription>
        </Empty>
      )}
    </section>
  );
}
