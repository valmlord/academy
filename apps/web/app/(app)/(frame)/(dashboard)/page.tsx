import Link from "next/link";
import { type ReactElement, Suspense } from "react";
import { CourseLine } from "@/components/course/course-line";
import { EndCard } from "@/components/dashboard/end-card";
import { DASHBOARD_MAIN_ID, DashboardFrame, DashboardStatus } from "@/components/dashboard/frame";
import { LoadErrorAlert } from "@/components/dashboard/load-error";
import { DashboardLoadingBody } from "@/components/dashboard/loading-body";
import { MentorRemarks } from "@/components/dashboard/mentor-remarks";
import { NEXT_LESSON_HEADING_ID, NextLessonCard } from "@/components/dashboard/next-lesson-card";
import { Program } from "@/components/dashboard/program";
import { FocusOnMount } from "@/components/focus-on-mount";
import { Empty, EmptyDescription, EmptyTitle } from "@/components/ui/empty";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import {
  courseErrorTitle,
  homeTitle,
  myCoursesTitle,
  noReadyLessonsMessage,
  rootErrorTitle,
} from "@/lib/copy";
import { courseElementId } from "@/lib/course/element-id";
import { getEveryCourse } from "@/lib/course/server";
import {
  type CourseProgramView,
  type DashboardCardView,
  type DashboardHomeView,
  toDashboardHome,
} from "@/lib/course/view";
import { holdDashboardReadForE2e } from "@/lib/e2e-read-hold-request";
import { type MentorRemarksRead, NO_MENTOR_REMARKS } from "@/lib/progress/mentor-remarks";
import { getMentorRemarks, getStoredProgress } from "@/lib/progress/server";
import { MY_COURSES_PATH } from "@/lib/routes";
import { requireSession } from "@/lib/session";

const ROOT_ERROR_TITLE_ID = "root-error-title";
const COURSE_ERROR_TITLE_ID = "course-error-title";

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

// A root failure of getEveryCourse is the root error in the Card's place; otherwise the page shows one course (Q1)
// built from every listed course and the user's stored progress, and the mentor remarks (F39) of every course read,
// whose failed read is the error text of their own section only. Every error form's retry names the Card heading as
// its success target, and every success form renders the FocusOnMount that takes it (dashboard AC8).
async function DashboardData(): Promise<ReactElement> {
  // ADR-0008 item 9 as amended by #359: in a web whose environment holds ACADEMY_E2E_READ_HOLD=1,
  // an e2e spec can hold this read through a cookie; with the switch off this returns at once. Inside the boundary,
  // so the shell and the loading state stream first (#334).
  await holdDashboardReadForE2e();
  // React cache(): the same session read as the page's, not a second one. The user id comes only from it.
  const session = await requireSession("/");
  const everyRead = getEveryCourse();
  // The remarks read needs the course trees for its lesson keys, so it starts when the course read ends; the
  // progress read runs beside both.
  const [every, progress, remarks] = await Promise.all([
    everyRead,
    getStoredProgress(session.user.id),
    everyRead.then((read) =>
      read.kind === "root-failure"
        ? NO_MENTOR_REMARKS
        : getMentorRemarks(session.user.id, read.courses),
    ),
  ]);
  if (every.kind === "root-failure") {
    return (
      <LoadErrorAlert
        titleId={ROOT_ERROR_TITLE_ID}
        titleLevel={2}
        title={rootErrorTitle}
        successTargetId={NEXT_LESSON_HEADING_ID}
      />
    );
  }
  return <DashboardContent view={toDashboardHome(every.courses, progress)} remarks={remarks} />;
}

function DashboardContent({
  view,
  remarks,
}: {
  view: DashboardHomeView;
  remarks: MentorRemarksRead;
}): ReactElement {
  if (view.kind === "course-error") {
    return (
      <LoadErrorAlert
        titleId={COURSE_ERROR_TITLE_ID}
        titleLevel={2}
        title={courseErrorTitle}
        successTargetId={NEXT_LESSON_HEADING_ID}
      />
    );
  }
  if (view.kind === "no-lessons") {
    return (
      <>
        <FocusOnMount id={NEXT_LESSON_HEADING_ID} targetId={DASHBOARD_MAIN_ID} />
        {/* proto.css `.empty`: title, description and link are its direct children, one gap apart. */}
        <Empty>
          {view.courseTitle === null ? null : <EmptyTitle>{view.courseTitle}</EmptyTitle>}
          <EmptyDescription>{noReadyLessonsMessage}</EmptyDescription>
          <Link href={MY_COURSES_PATH} className={inlineLinkClassName}>
            {myCoursesTitle}
          </Link>
        </Empty>
      </>
    );
  }
  return (
    <>
      {view.card === null ? (
        <FocusOnMount id={NEXT_LESSON_HEADING_ID} targetId={DASHBOARD_MAIN_ID} />
      ) : (
        <>
          <FocusOnMount id={NEXT_LESSON_HEADING_ID} />
          <DashboardCard card={view.card} />
        </>
      )}
      <CourseSummary course={view.course} />
      <Program course={view.course} />
      <MentorRemarks read={remarks} />
    </>
  );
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

// proto.css `.course-summary`: the course line, then the my courses link at its end, wrapping under it when
// narrow (A525-14: the way to the other courses from the page that shows one).
function CourseSummary({ course }: { course: CourseProgramView }): ReactElement {
  return (
    <div className="flex flex-wrap items-end gap-x-8 gap-y-3">
      <div className="flex-[1_1_18rem]">
        <CourseLine id={courseElementId(course.id, "line")} line={course.line} />
      </div>
      <Link href={MY_COURSES_PATH} className={inlineLinkClassName}>
        {myCoursesTitle}
      </Link>
    </div>
  );
}
