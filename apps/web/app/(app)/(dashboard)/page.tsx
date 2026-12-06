import type { Metadata } from "next";
import type { ReactElement } from "react";
import { CourseBlock } from "@/components/dashboard/course-block";
import { DashboardFrame } from "@/components/dashboard/frame";
import { LoadErrorAlert } from "@/components/dashboard/load-error";
import { NEXT_LESSON_HEADING_ID, NextLessonCard } from "@/components/dashboard/next-lesson-card";
import { DashboardRetryFocus } from "@/components/dashboard/retry-focus";
import { homeTitle, rootErrorTitle } from "@/lib/copy";
import { courseElementId } from "@/lib/course/element-id";
import { getEveryCourse } from "@/lib/course/server";
import { type DashboardPageView, toDashboardPage } from "@/lib/course/view";
import type { RetryFocusLayout } from "@/lib/dashboard-retry-focus";
import { holdDashboardReadForE2e } from "@/lib/e2e-read-hold-request";
import { requireSession } from "@/lib/session";

export const metadata: Metadata = {
  title: homeTitle,
};

const ROOT_ERROR_TITLE_ID = "root-error-title";

// design/pages/dashboard: on a root failure of getEveryCourse the root error (ES2) stands alone in the Card's
// place; otherwise the dashboard content is built from every listed course.
export default async function DashboardPage(): Promise<ReactElement> {
  await requireSession("/");
  // ADR-0008 item 9 as amended by #359: in a web whose environment holds ACADEMY_E2E_READ_HOLD=1,
  // an e2e spec can hold this read through a cookie; with the switch off this returns at once.
  await holdDashboardReadForE2e();
  const every = await getEveryCourse();
  const view = every.kind === "root-failure" ? null : toDashboardPage(every.courses);
  return (
    <DashboardFrame>
      {/* One instance across the root error and the content: see DashboardRetryFocus. */}
      <DashboardRetryFocus layout={retryFocusLayoutOf(view)}>
        {view === null ? (
          <LoadErrorAlert
            titleId={ROOT_ERROR_TITLE_ID}
            titleLevel={2}
            title={rootErrorTitle}
            successTargetId={NEXT_LESSON_HEADING_ID}
          />
        ) : (
          <DashboardContent view={view} />
        )}
      </DashboardRetryFocus>
    </DashboardFrame>
  );
}

// The ids this render shows, which DashboardRetryFocus resolves a retry's focus against; null is the root error.
function retryFocusLayoutOf(view: DashboardPageView | null): RetryFocusLayout {
  if (view === null) {
    return { blocks: [], cardHeadingId: null, rootErrorTitleId: ROOT_ERROR_TITLE_ID };
  }
  return {
    blocks: view.blocks.map((block) => ({
      courseId: block.courseId,
      headingId: courseElementId(block.courseId, "heading"),
      errorTitleId: block.form === "error" ? courseElementId(block.courseId, "error-title") : null,
      courseName: block.form === "error" ? block.courseName : block.courseTitle,
    })),
    cardHeadingId: view.card === null ? null : NEXT_LESSON_HEADING_ID,
    rootErrorTitleId: null,
  };
}

function DashboardContent({ view }: { view: DashboardPageView }): ReactElement {
  return (
    <>
      {view.card === null ? null : (
        <NextLessonCard
          courseId={view.card.courseId}
          courseTitle={view.card.courseTitle}
          lesson={view.card.lesson}
        />
      )}
      <div className="flex flex-col gap-8">
        {view.blocks.map((block) => (
          <CourseBlock key={block.courseId} block={block} />
        ))}
      </div>
    </>
  );
}
