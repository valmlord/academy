import { type ReactElement, Suspense } from "react";
import { CourseBlock } from "@/components/dashboard/course-block";
import { EndCard } from "@/components/dashboard/end-card";
import { DashboardFrame, DashboardStatus } from "@/components/dashboard/frame";
import { LoadErrorAlert } from "@/components/dashboard/load-error";
import { DashboardLoadingBody } from "@/components/dashboard/loading-body";
import { NEXT_LESSON_HEADING_ID, NextLessonCard } from "@/components/dashboard/next-lesson-card";
import { PROGRESS_ERROR_TITLE_ID, ProgressError } from "@/components/dashboard/progress-error";
import { DashboardRetryFocus } from "@/components/dashboard/retry-focus";
import { homeTitle, rootErrorTitle } from "@/lib/copy";
import { courseElementId } from "@/lib/course/element-id";
import { getEveryCourse } from "@/lib/course/server";
import { type DashboardCardView, type DashboardPageView, toDashboardPage } from "@/lib/course/view";
import type { RetryFocusLayout } from "@/lib/dashboard-retry-focus";
import { holdDashboardReadForE2e } from "@/lib/e2e-read-hold-request";
import { getStoredProgress } from "@/lib/progress/server";
import { requireSession } from "@/lib/session";

const ROOT_ERROR_TITLE_ID = "root-error-title";

// design/pages/dashboard: the shell (h1, the ES6 status container) streams in the first chunk of a document load and
// of a client navigation, and the Suspense fallback shows the loading state until the data part streams. One
// boundary and no route loading.tsx: with both, a navigation showed loading.tsx's Skeletons and then this
// fallback's, other elements (LD4, measured for #334). requireSession stays above the boundary, as in the layout.
export default async function DashboardPage(): Promise<ReactElement> {
  await requireSession("/");
  return (
    <DashboardFrame>
      <title>{homeTitle}</title>
      <DashboardStatus />
      <Suspense fallback={<DashboardLoadingBody />}>
        <DashboardData />
      </Suspense>
    </DashboardFrame>
  );
}

// On a root failure of getEveryCourse the root error (ES2) stands alone in the Card's place; otherwise the content
// is built from every listed course and the user's stored progress. One DashboardRetryFocus across both: see its
// header.
async function DashboardData(): Promise<ReactElement> {
  // ADR-0008 item 9 as amended by #359: in a web whose environment holds ACADEMY_E2E_READ_HOLD=1,
  // an e2e spec can hold this read through a cookie; with the switch off this returns at once. Inside the boundary,
  // so the shell and the loading state stream first (#334).
  await holdDashboardReadForE2e();
  // React cache(): the same session read as the page's, not a second one. The user id comes only from it.
  const session = await requireSession("/");
  const [every, progress] = await Promise.all([
    getEveryCourse(),
    getStoredProgress(session.user.id),
  ]);
  const view = every.kind === "root-failure" ? null : toDashboardPage(every.courses, progress);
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
    return {
      blocks: [],
      cardHeadingId: null,
      rootErrorTitleId: ROOT_ERROR_TITLE_ID,
      progressErrorTitleId: null,
    };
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
    progressErrorTitleId: view.isProgressUnavailable ? PROGRESS_ERROR_TITLE_ID : null,
  };
}

function DashboardCard({ card }: { card: DashboardCardView }): ReactElement {
  if (card.kind === "end") {
    return (
      <EndCard
        courseId={card.courseId}
        courseTitle={card.courseTitle}
        isAllPassed={card.isAllPassed}
      />
    );
  }
  return (
    <NextLessonCard
      courseId={card.courseId}
      courseTitle={card.courseTitle}
      lesson={card.lesson}
      isProgressUnavailable={card.isProgressUnavailable}
    />
  );
}

// The Card, the progress error and the blocks, in this order, are DashboardFrame's gap-8 children: the error sits
// space-8 from each, and the Tab order is the Card's button, the progress error's retry, then the blocks (ES12).
function DashboardContent({ view }: { view: DashboardPageView }): ReactElement {
  return (
    <>
      {view.card === null ? null : <DashboardCard card={view.card} />}
      {view.isProgressUnavailable ? <ProgressError /> : null}
      <div className="flex flex-col gap-8">
        {view.blocks.map((block) => (
          <CourseBlock key={block.courseId} block={block} />
        ))}
      </div>
    </>
  );
}
