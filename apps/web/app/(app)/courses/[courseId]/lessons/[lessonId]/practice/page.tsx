import { notFound } from "next/navigation";
import type { ReactElement } from "react";
import { readLessonAttemptHistory } from "@/app/(app)/courses/[courseId]/lessons/[lessonId]/actions";
import { CheckBarSlot } from "@/components/check-bar/check-bar-slot";
import { CourseError } from "@/components/course-error";
import { EnvironmentRegion } from "@/components/environment/environment-region";
import { LessonLayout } from "@/components/lesson/lesson-layout";
import {
  BOTTOM_TASK_PANEL_ID,
  LESSON_PANE_IDS,
  LESSON_PANEL_IDS,
  practiceTabOf,
} from "@/components/lesson/lesson-panels";
import {
  LessonText,
  readLessonTextOrNull,
  TheoryDialogText,
} from "@/components/lesson/lesson-text";
import { PracticeTabs } from "@/components/lesson/practice-tabs";
import { PracticeHeading } from "@/components/lesson-steps/practice-heading";
import { StepFrame } from "@/components/lesson-steps/step-frame";
import { STEP_TITLE_ID } from "@/components/lesson-steps/step-header";
import { RailControls, TheoryRow } from "@/components/lesson-steps/step-rail";
import { WorkspaceGrid } from "@/components/workspace/workspace-grid";
import type { HistoryResult } from "@/lib/check-run/reads";
import { courseErrorTitle, lessonRegionHeading, stepTitle } from "@/lib/copy";
import { type OlderLinkQuery, readOlderLinkQuery } from "@/lib/lesson-steps/bare-target";
import { loadStepPage, type StepPageData } from "@/lib/lesson-steps/load";
import { nextStepTarget } from "@/lib/lesson-steps/next-step";
import { catalogPath, lessonStepPath } from "@/lib/routes";
import { requireSession } from "@/lib/session";
import {
  RECONNECT_ATTEMPTS,
  readIntegerSetting,
  START_SLOW_SECONDS,
  STATUS_TEXT_GAP_MS,
} from "@/lib/workspace/env";

type PracticePageProps = PageProps<"/courses/[courseId]/lessons/[lessonId]/practice">;

const LESSON_HEADING_ID = "lesson-heading";

// Only a `tab` the practice step has and an attempt id that passed its form check reach the
// sign-in return path, rebuilt with URLSearchParams, so no raw query value does.
function returnPath(courseId: string, lessonId: string, query: OlderLinkQuery): string {
  const path = lessonStepPath(courseId, lessonId, "practice");
  const search = new URLSearchParams();
  if (query.tab === "task" || query.tab === "checks") search.set("tab", query.tab);
  if (query.attempt !== null) search.set("attempt", query.attempt);
  return search.size === 0 ? path : `${path}?${search.toString()}`;
}

interface PracticeSurfaceProps {
  page: StepPageData;
  query: OlderLinkQuery;
  initialHistory: HistoryResult | null;
}

// The workspace (design/pages/lesson-practice): the files, the lesson region with the task and output tabs, the
// environment and the tool strip. Only here does the environment start (A525-5). The check run, when the lesson has a
// counted check, is provided around all of them: its button is in the strip and its line in the output tab.
function PracticeSurface({ page, query, initialHistory }: PracticeSurfaceProps): ReactElement {
  const { tree, found, lesson, steps, checkState } = page;
  const hasChecksTab = checkState !== null;
  const quizHref = steps.includes("quiz") ? lessonStepPath(tree.id, lesson.id, "quiz") : null;
  // Read once per request, so the environment's and the history's live texts use one value.
  const statusTextGapMs = readIntegerSetting(
    { CHECK_STATUS_TEXT_GAP_MS: process.env.CHECK_STATUS_TEXT_GAP_MS },
    STATUS_TEXT_GAP_MS,
  );
  const workspace = (
    <WorkspaceGrid
      lesson={
        <section
          id={LESSON_PANE_IDS.lesson}
          data-region
          data-pane="lesson"
          data-region-focus="[role=tab][aria-selected=true]"
          aria-labelledby={LESSON_HEADING_ID}
          className="workspace-lesson"
        >
          <h2 id={LESSON_HEADING_ID} className="sr-only">
            {lessonRegionHeading}
          </h2>
          <PracticeTabs
            courseId={tree.id}
            lessonId={lesson.id}
            initialHistory={initialHistory}
            initialTab={practiceTabOf(query.tab, hasChecksTab)}
            hasChecksTab={hasChecksTab}
            task={<LessonText lessonDir={found.node.dir} panelId={LESSON_PANEL_IDS.task} />}
            statusTextGapMs={statusTextGapMs}
          />
        </section>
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
            task={<LessonText lessonDir={found.node.dir} panelId={BOTTOM_TASK_PANEL_ID} />}
          />
        )
      }
    />
  );
  return (
    <LessonLayout initialCheckState={checkState}>
      {checkState === null ? (
        workspace
      ) : (
        <CheckBarSlot
          courseId={tree.id}
          lessonId={lesson.id}
          initial={checkState}
          quizHref={quizHref}
        >
          {workspace}
        </CheckBarSlot>
      )}
    </LessonLayout>
  );
}

// The practice step (design/pages/lesson-practice): the workspace across the full width beside
// the rail, open whatever the quiz state is. A check state that cannot be read shows in the output
// tab, not as an error of the page.
export default async function PracticePage({
  params,
  searchParams,
}: PracticePageProps): Promise<ReactElement> {
  const { courseId, lessonId } = await params;
  const query = readOlderLinkQuery(await searchParams);
  const session = await requireSession(returnPath(courseId, lessonId, query));
  const load = await loadStepPage(courseId, lessonId, "practice", session.user.id);
  if (load.kind === "not-found") notFound();
  if (load.kind === "course-error") {
    return (
      <StepFrame rail={null}>
        <title>{courseErrorTitle}</title>
        <CourseError successTargetId={STEP_TITLE_ID} />
      </StepFrame>
    );
  }
  const { tree, found, lesson, rail, checkState } = load.page;
  const state = checkState?.kind === "state" ? checkState.state : null;
  // progress.md A72-9: read on the server right after the check state, and only after it answered a
  // state, so an unreadable check state reads no history (AC64).
  const initialHistory = state === null ? null : await readLessonAttemptHistory(tree.id, lesson.id);
  const next = nextStepTarget(tree, lesson.id, "practice");
  const controls = (
    <RailControls
      next={next}
      step="practice"
      progress={rail.progress}
      isLessonPassed={rail.isLessonPassed}
    >
      <TheoryRow />
    </RailControls>
  );
  const theory = {
    lessonTitle: lesson.title,
    pageHref: lessonStepPath(tree.id, lesson.id, "theory"),
    text: <TheoryDialogText markdown={await readLessonTextOrNull(found.node.dir, "theory")} />,
  };
  return (
    <StepFrame
      width="full"
      isMainRegion={false}
      rail={{ courseId: tree.id, view: rail, controls, theory }}
    >
      <title>{stepTitle("practice", lesson.title)}</title>
      <PracticeHeading lessonTitle={lesson.title} controls={controls} />
      <PracticeSurface page={load.page} query={query} initialHistory={initialHistory} />
    </StepFrame>
  );
}
