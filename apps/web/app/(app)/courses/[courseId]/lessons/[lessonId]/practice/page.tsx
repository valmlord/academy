import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactElement, ReactNode } from "react";
import { readLessonAttemptHistory } from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import { CheckBarSlot } from "@/components/check-bar/check-bar-slot";
import { CourseError } from "@/components/course-error";
import { EnvironmentRegion } from "@/components/environment/environment-region";
import { LessonLayout } from "@/components/lesson/lesson-layout";
import { LESSON_PANE_IDS, practiceTabOf } from "@/components/lesson/lesson-panels";
import { LessonText } from "@/components/lesson/lesson-text";
import { PaneSwitch } from "@/components/lesson/pane-switch";
import { PracticeGateRefresh } from "@/components/lesson/practice-gate-refresh";
import { PracticeTabs } from "@/components/lesson/practice-tabs";
import { ModuleLessons } from "@/components/lesson-steps/module-lessons";
import { StepFrame, StepRail } from "@/components/lesson-steps/step-frame";
import { STEP_TITLE_ID, StepHeader } from "@/components/lesson-steps/step-header";
import { Button } from "@/components/ui/button";
import { Empty, EmptyTitle } from "@/components/ui/empty";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { HistoryResult } from "@/lib/check-run/reads";
import {
  courseErrorTitle,
  lessonRegionHeading,
  openQuizLabel,
  practiceGatedReason,
  practiceLoadErrorTitle,
  stepTitle,
} from "@/lib/copy";
import { type OlderLinkQuery, readOlderLinkQuery } from "@/lib/lesson-steps/bare-target";
import { practiceAccessOf } from "@/lib/lesson-steps/gate";
import { loadStepPage, type StepPageData } from "@/lib/lesson-steps/load";
import { nextStepTarget } from "@/lib/lesson-steps/next-step";
import { toStepRailView } from "@/lib/lesson-steps/rail-view";
import { catalogPath, lessonStepPath } from "@/lib/routes";
import { requireSession } from "@/lib/session";
import {
  RECONNECT_ATTEMPTS,
  readIntegerSetting,
  START_SLOW_SECONDS,
  STATUS_TEXT_GAP_MS,
} from "@/lib/workspace/env";

type PracticePageProps = PageProps<"/courses/[courseId]/lessons/[lessonId]/practice">;

// proto.css `.pane[data-pane="lesson"] > .scroll-area`: the pane reads as a page.
const LESSON_SCROLL_AREA_CLASS = "flex-1 px-4 pt-6 pb-4 lg:p-8";

// Only a `tab` the practice step has and an attempt id that passed its form check reach the
// sign-in return path, rebuilt with URLSearchParams, so no raw query value does.
function returnPath(courseId: string, lessonId: string, query: OlderLinkQuery): string {
  const path = lessonStepPath(courseId, lessonId, "practice");
  const search = new URLSearchParams();
  if (query.tab === "task" || query.tab === "checks") search.set("tab", query.tab);
  if (query.attempt !== null) search.set("attempt", query.attempt);
  return search.size === 0 ? path : `${path}?${search.toString()}`;
}

// The ADR-0015 gate (F36 error states): no environment, tabs, check bar or task text, only the step
// header and the reason with the link to the quiz step.
function GatedPractice({
  header,
  quizHref,
}: {
  header: ReactNode;
  quizHref: string;
}): ReactElement {
  return (
    <section data-region aria-label={lessonRegionHeading}>
      {header}
      <Empty className="items-start text-left">
        <EmptyTitle>{practiceGatedReason}</EmptyTitle>
        <Button asChild>
          <Link href={quizHref}>{openQuizLabel}</Link>
        </Button>
      </Empty>
    </section>
  );
}

interface PracticeSurfaceProps {
  page: StepPageData;
  header: ReactNode;
  query: OlderLinkQuery;
  initialHistory: HistoryResult | null;
}

// design/pages/lesson's internals (A525-18): the lesson region with the step header and the task
// and checks tabs, the check bar, the split handle and the environment region. Only here does the
// environment start (A525-5). The lesson region is named by `aria-label`, so no heading precedes
// the h1 inside it. A check start or a terminal ticket refused `practice-locked` refreshes the page
// through PracticeGateRefresh.
function PracticeSurface({
  page,
  header,
  query,
  initialHistory,
}: PracticeSurfaceProps): ReactElement {
  const { tree, found, lesson, steps, checkState } = page;
  const hasChecksTab = checkState !== null;
  // Read once per request, so the environment's and the history's live texts use one value.
  const statusTextGapMs = readIntegerSetting(
    { CHECK_STATUS_TEXT_GAP_MS: process.env.CHECK_STATUS_TEXT_GAP_MS },
    STATUS_TEXT_GAP_MS,
  );
  return (
    <PracticeGateRefresh targetId={STEP_TITLE_ID}>
      <LessonLayout
        lesson={
          <section
            id={LESSON_PANE_IDS.lesson}
            data-region
            data-pane="lesson"
            aria-label={lessonRegionHeading}
            className="pane"
          >
            <PaneSwitch />
            <ScrollArea className={LESSON_SCROLL_AREA_CLASS}>
              {header}
              <PracticeTabs
                courseId={tree.id}
                lessonId={lesson.id}
                initialHistory={initialHistory}
                initialTab={practiceTabOf(query.tab, hasChecksTab)}
                hasChecksTab={hasChecksTab}
                quizHref={
                  steps.includes("quiz") ? lessonStepPath(tree.id, lesson.id, "quiz") : null
                }
                task={<LessonText lessonDir={found.node.dir} />}
                statusTextGapMs={statusTextGapMs}
              />
            </ScrollArea>
          </section>
        }
        checks={
          checkState === null ? null : (
            <CheckBarSlot courseId={tree.id} lessonId={lesson.id} initial={checkState} />
          )
        }
        environment={
          // A practice step without a workspace (no such lesson today) has no environment to start.
          found.node.lesson.workspace === undefined ? null : (
            <EnvironmentRegion
              courseId={tree.id}
              lessonId={lesson.id}
              courseHref={catalogPath(tree.id)}
              gatePath={lessonStepPath(tree.id, lesson.id, "practice")}
              // Read per request on the server; the startup check already refused an invalid value.
              reconnectAttempts={readIntegerSetting(
                { TERMINAL_RECONNECT_ATTEMPTS: process.env.TERMINAL_RECONNECT_ATTEMPTS },
                RECONNECT_ATTEMPTS,
              )}
              startSlowSeconds={readIntegerSetting(
                { ENVIRONMENT_START_SLOW_SECONDS: process.env.ENVIRONMENT_START_SLOW_SECONDS },
                START_SLOW_SECONDS,
              )}
              statusTextGapMs={statusTextGapMs}
            />
          )
        }
        initialCheckState={checkState}
      />
    </PracticeGateRefresh>
  );
}

// The course read error, or the practice load error when only the gate is unknown (AC8): the
// `<title>` and the h1 name the same failure.
function StepLoadError({ title }: { title: string }): ReactElement {
  return (
    <StepFrame rail={null}>
      <title>{title}</title>
      <CourseError title={title} successTargetId={STEP_TITLE_ID} />
    </StepFrame>
  );
}

// The practice step (design/pages/lesson-practice): the working surface across the full width
// beside the rail, or the gate while ADR-0015 keeps it closed. On a lesson with a gate, a check
// state that cannot be read shows the step's load error, never the task (ADR-0015 item 3); a lesson
// without a gate opens whatever the read answered. The next-step link is outline, because the
// run-checks button is this step's primary action.
export default async function PracticePage({
  params,
  searchParams,
}: PracticePageProps): Promise<ReactElement> {
  const { courseId, lessonId } = await params;
  const query = readOlderLinkQuery(await searchParams);
  const session = await requireSession(returnPath(courseId, lessonId, query));
  const load = await loadStepPage(courseId, lessonId, "practice", session.user.id);
  if (load.kind === "not-found") notFound();
  if (load.kind === "course-error") return <StepLoadError title={courseErrorTitle} />;
  const { tree, lesson, steps, progress, checkState } = load.page;
  const access = practiceAccessOf(steps, checkState);
  if (access === "unknown") return <StepLoadError title={practiceLoadErrorTitle} />;
  const state = checkState?.kind === "state" ? checkState.state : null;
  const isLocked = access === "locked";
  // progress.md A72-9: read on the server right after the check state, and only after it answered a
  // state, so a gated step and an unreadable check state read no history (AC64).
  const initialHistory =
    !isLocked && checkState?.kind === "state"
      ? await readLessonAttemptHistory(tree.id, lesson.id)
      : null;
  const width = isLocked ? "reading" : "full";
  const next = nextStepTarget(tree, lesson.id, "practice");
  const rail = toStepRailView({
    tree,
    lessonId: lesson.id,
    step: "practice",
    progress,
    checkState: state,
  });
  const header = (
    <StepHeader
      lesson={lesson}
      step="practice"
      next={next}
      nextVariant="outline"
      moduleLessons={<ModuleLessons rail={rail} />}
      className={isLocked ? undefined : "mb-6"}
    />
  );
  return (
    <StepFrame
      width={width}
      isMainRegion={false}
      rail={
        <StepRail
          width={width}
          next={next}
          nextVariant="outline"
          moduleLessons={<ModuleLessons rail={rail} listClassName="-mx-3" />}
        />
      }
    >
      <title>{stepTitle("practice", lesson.title)}</title>
      {isLocked ? (
        <GatedPractice header={header} quizHref={lessonStepPath(tree.id, lesson.id, "quiz")} />
      ) : (
        <PracticeSurface
          page={load.page}
          header={header}
          query={query}
          initialHistory={initialHistory}
        />
      )}
    </StepFrame>
  );
}
