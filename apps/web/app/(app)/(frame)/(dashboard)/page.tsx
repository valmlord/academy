import { type ReactElement, Suspense } from "react";
import { Program } from "@/components/course/program";
import { EndCard } from "@/components/dashboard/end-card";
import { DASHBOARD_MAIN_ID, DashboardFrame, DashboardStatus } from "@/components/dashboard/frame";
import { LeadCards } from "@/components/dashboard/lead-card";
import { LoadErrorAlert } from "@/components/dashboard/load-error";
import { DashboardLoadingBody } from "@/components/dashboard/loading-body";
import { MentorRemarks } from "@/components/dashboard/mentor-remarks";
import { NEXT_LESSON_HEADING_ID, NextLessonCard } from "@/components/dashboard/next-lesson-card";
import { ProjectCard } from "@/components/dashboard/project-card";
import { FocusOnMount } from "@/components/focus-on-mount";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import {
  courseErrorTitle,
  homeTitle,
  noCountedLessonsInCourseMessage,
  noReadyLessonsMessage,
  rootErrorTitle,
} from "@/lib/copy";
import { getEveryCourse } from "@/lib/course/server";
import { type DashboardCardView, type DashboardHomeView, toDashboardHome } from "@/lib/course/view";
import { holdDashboardReadForE2e } from "@/lib/e2e-read-hold-request";
import { closedExams } from "@/lib/lesson-steps/closed-exams";
import { type MentorRemarksRead, NO_MENTOR_REMARKS } from "@/lib/progress/mentor-remarks";
import {
  getCheckMarks,
  getCourseActivity,
  getMentorRemarks,
  getStoredProgress,
} from "@/lib/progress/server";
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

// A root failure of getEveryCourse is the root error in the cards' place; otherwise toDashboardHome decides what stands
// there. A failed read of the check marks leaves the module dialogs' step dots empty, one of the mentor remarks (F39) is
// the error text of their own section only, and one of the course activity leaves the cards in list order. Every error
// form's retry names the Card heading as its success target, and every success form renders the FocusOnMount that takes
// it (dashboard AC8).
async function DashboardData(): Promise<ReactElement> {
  // ADR-0008 item 9 as amended by #359: in a web whose environment holds ACADEMY_E2E_READ_HOLD=1,
  // an e2e spec can hold this read through a cookie; with the switch off this returns at once. Inside the boundary,
  // so the shell and the loading state stream first (#334).
  await holdDashboardReadForE2e();
  // React cache(): the same session read as the page's, not a second one. The user id comes only from it.
  const session = await requireSession("/");
  const everyRead = getEveryCourse();
  // The remarks read needs the course trees for its lesson keys, so it starts when the course read ends; the
  // progress, check marks and course activity reads run beside both.
  const [every, progress, marks, activity, remarks] = await Promise.all([
    everyRead,
    getStoredProgress(session.user.id),
    getCheckMarks(session.user.id),
    getCourseActivity(session.user.id),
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
  const trees = every.courses.flatMap((read) => (read.kind === "course" ? [read.tree] : []));
  const closedExamDirs = await closedExams(trees, marks);
  return (
    <DashboardContent
      view={toDashboardHome(every.courses, progress, marks, closedExamDirs, activity)}
      remarks={remarks}
    />
  );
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
  if (view.kind === "no-lessons") return <NoCard message={noReadyLessonsMessage} />;
  const { card, project, groups } = view;
  return (
    <>
      {card === null ? (
        <NoCard message={noCountedLessonsInCourseMessage} />
      ) : (
        <>
          <FocusOnMount id={NEXT_LESSON_HEADING_ID} />
          <LeadCards isPair={project !== null}>
            <DashboardCard card={card} />
            {project === null ? null : <ProjectCard project={project} />}
          </LeadCards>
        </>
      )}
      <Program groups={groups} isOneCourse={false} />
      <MentorRemarks read={remarks} />
    </>
  );
}

/** The line in the cards' place when no lesson can be the next one; with no Card heading a retry's focus goes to main. */
function NoCard({ message }: { message: string }): ReactElement {
  return (
    <>
      <FocusOnMount id={NEXT_LESSON_HEADING_ID} targetId={DASHBOARD_MAIN_ID} />
      <Empty>
        <EmptyDescription>{message}</EmptyDescription>
      </Empty>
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
        count={card.count}
      />
    );
  }
  return <NextLessonCard courseId={card.courseId} lesson={card.lesson} count={card.count} />;
}
