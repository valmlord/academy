import type { Metadata } from "next";
import { type ReactElement, Suspense } from "react";
import { CourseBlock } from "@/components/dashboard/course-block";
import { DashboardFrame, DashboardStatus } from "@/components/dashboard/frame";
import { LoadErrorAlert } from "@/components/dashboard/load-error";
import { DashboardLoadingBody } from "@/components/dashboard/loading-body";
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

// design/pages/dashboard: the shell (h1, the ES6 status container) streams in the first chunk of a document load and
// of a client navigation, and the Suspense fallback shows the loading state until the data part streams. One
// boundary and no route loading.tsx: with both, a navigation showed loading.tsx's Skeletons and then this
// fallback's, other elements (LD4, measured for #334). requireSession stays above the boundary, as in the layout.
export default async function DashboardPage(): Promise<ReactElement> {
  await requireSession("/");
  return (
    <DashboardFrame>
      <DashboardStatus />
      <Suspense fallback={<DashboardLoadingBody />}>
        <DashboardData />
      </Suspense>
    </DashboardFrame>
  );
}

// On a root failure of getEveryCourse the root error (ES2) stands alone in the Card's place; otherwise the content
// is built from every listed course. One DashboardRetryFocus across both: see its header.
async function DashboardData(): Promise<ReactElement> {
  // ADR-0008 item 9 as amended by #359: in a web whose environment holds ACADEMY_E2E_READ_HOLD=1,
  // an e2e spec can hold this read through a cookie; with the switch off this returns at once. Inside the boundary,
  // so the shell and the loading state stream first (#334).
  await holdDashboardReadForE2e();
  const every = await getEveryCourse();
  const view = every.kind === "root-failure" ? null : toDashboardPage(every.courses);
  return (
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
