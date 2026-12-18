import { cn } from "cn";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactElement } from "react";
import { CheckBarSlot, readFirstCheckState } from "@/components/check-bar/check-bar-slot";
import { CourseError } from "@/components/course-error";
import { EnvironmentRegion } from "@/components/environment/environment-region";
import { FocusOnMount } from "@/components/focus-on-mount";
import { LESSON_TITLE_ID, LessonHeader } from "@/components/lesson/lesson-header";
import { LessonLayout } from "@/components/lesson/lesson-layout";
import { LESSON_PANE_IDS, lessonTabOf, shownLessonTab } from "@/components/lesson/lesson-panels";
import { LessonTabs } from "@/components/lesson/lesson-tabs";
import { LessonText } from "@/components/lesson/lesson-text";
import { NoEnvironmentLayout } from "@/components/lesson/no-environment-layout";
import { PaneSwitch } from "@/components/lesson/pane-switch";
import { PrerequisiteAlert } from "@/components/lesson/prerequisite-alert";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  breadcrumbLabel,
  courseErrorTitle,
  lessonRegionHeading,
  m0LessonNote,
  noCountedCheckNote,
} from "@/lib/copy";
import { getCourseById } from "@/lib/course/server";
import { findLesson, toLessonView } from "@/lib/course/view";
import { catalogPath, lessonPath, moduleAnchorPath } from "@/lib/routes";
import { requireSession } from "@/lib/session";
import { RECONNECT_ATTEMPTS, readIntegerSetting, START_SLOW_SECONDS } from "@/lib/workspace/env";
import { readLessonQuiz, sendQuizAnswers } from "./actions";

type LessonPageProps = PageProps<"/courses/[courseId]/lessons/[lessonId]">;

// proto.css `.pane[data-pane="lesson"] > .scroll-area`: the pane reads as a page, and the sticky quiz strip's
// top cancels the top padding, so a stuck strip leaves no band of content above it.
const LESSON_SCROLL_AREA_CLASS =
  "flex-1 px-4 pt-6 pb-4 [--quiz-sticky-top:-1.5rem] lg:p-8 lg:[--quiz-sticky-top:-2rem]";

// The path requireSession returns to: the lesson with its `?tab=` when that names a tab of this
// release; the lesson is not read yet, so the page itself falls back from a tab the lesson lacks.
async function returnPath({ params, searchParams }: LessonPageProps): Promise<string> {
  const { courseId, lessonId } = await params;
  const tab = lessonTabOf((await searchParams).tab);
  const path = lessonPath(courseId, lessonId);
  return tab === undefined ? path : `${path}?tab=${tab}`;
}

/**
 * The line under the header (AC2, AC103): the M0 line, the no-counted-check line, or none. A lesson
 * without an environment drops the M0 line once it has a counted check (#36 D5: a quiz needs no
 * environment, so the platform does check such a lesson).
 */
function lessonNoteOf(hasEnvironment: boolean, hasCountedCheck: boolean): string | null {
  if (!hasEnvironment) return hasCountedCheck ? null : m0LessonNote;
  return hasCountedCheck ? null : noCountedCheckNote;
}

// The lesson region: breadcrumb, header, the prerequisite Alert, the lesson tabs. A lesson with a
// `workspace` gets the two-pane lesson layout with the environment region (#106 design 2.2: two
// panes and the split handle from 64rem, one pane with the switch below), plus the check bar and
// the checks tab when it has a counted check, or the AC103 line when it has none. One without a
// `workspace` gets the one-column lesson grid (#521 D3, design/pages/lesson `#state-m0` and
// `#state-no-workspace`): the lesson pane scrolls in its row, its column centred from 1024px, with the
// M0 line when it has no counted check and a check bar holding only "Пройти квиз" when it has a quiz.
// `main` is no F6 stop of its own (ia.md R3: the regions are), so the second F6 lands on the breadcrumb's
// course link. A course id that names no course of the root is not found; a course that cannot be read uses
// the catalog's error composition (#30 design notes, D2); an unknown, foreign or invisible lesson is not found.
export default async function LessonPage(props: LessonPageProps): Promise<ReactElement> {
  await requireSession(await returnPath(props));
  const { courseId, lessonId } = await props.params;
  const course = await getCourseById(courseId);
  if (course.kind === "not-found") notFound();
  if (course.kind !== "course") {
    return (
      <main id="main" tabIndex={-1} data-region className="mx-auto w-full max-w-6xl px-4 py-6">
        <title>{courseErrorTitle}</title>
        <div className="flex max-w-3xl flex-col gap-8">
          <CourseError successTargetId={LESSON_TITLE_ID} />
        </div>
      </main>
    );
  }
  const found = findLesson(course.tree, lessonId);
  if (found === undefined) notFound();
  const lesson = toLessonView(course.tree, found);
  const hasEnvironment = found.node.lesson.workspace !== undefined;
  // AC2, AC103: the checks tab goes with the check bar, which only a lesson with an environment and
  // a counted check has.
  const hasChecksTab = hasEnvironment && lesson.hasCountedCheck;
  const quizCheck = found.node.lesson.checks.find((check) => check.kind === "quiz");
  const quiz =
    quizCheck === undefined
      ? null
      : {
          courseId: lesson.courseId,
          lessonId: lesson.id,
          title: quizCheck.title,
          initial: await readLessonQuiz(lesson.courseId, lesson.id),
          send: sendQuizAnswers,
        };
  const initialTab = shownLessonTab((await props.searchParams).tab, hasChecksTab, quiz !== null);
  const note = lessonNoteOf(hasEnvironment, lesson.hasCountedCheck);
  const heading = (
    <h2 id="lesson-region-heading" className="sr-only">
      {lessonRegionHeading}
    </h2>
  );
  const content = (
    <>
      <Breadcrumb aria-label={breadcrumbLabel} className="mb-4">
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href={catalogPath(lesson.courseId)}>{lesson.courseTitle}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbLink asChild>
              <Link href={moduleAnchorPath(lesson.courseId, lesson.module.id)}>
                {lesson.module.title}
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbPage>{lesson.title}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <title>{lesson.title}</title>
      <LessonHeader lesson={lesson} />
      <FocusOnMount id={LESSON_TITLE_ID} />
      {note === null ? null : <p className="mb-4 text-sm text-muted-foreground">{note}</p>}
      <PrerequisiteAlert courseId={lesson.courseId} prerequisites={lesson.prerequisites} />
      <LessonTabs
        initialTab={initialTab}
        hasChecksTab={hasChecksTab}
        quiz={quiz}
        hasEnvironment={hasEnvironment}
        theory={<LessonText lessonDir={found.node.dir} kind="theory" sources={lesson.sources} />}
        task={<LessonText lessonDir={found.node.dir} kind="task" sources={lesson.sources} />}
      />
    </>
  );
  if (!hasEnvironment) {
    return (
      <NoEnvironmentLayout
        hasQuiz={quiz !== null}
        initialIsQuizShown={initialTab === "quiz"}
        lesson={
          <section
            id={LESSON_PANE_IDS.lesson}
            data-region
            data-pane="lesson"
            aria-labelledby="lesson-region-heading"
            className="pane"
          >
            {heading}
            {/* proto.css: the column is at most --lesson-column-max (65rem) and centred from 1024px. */}
            <ScrollArea
              className={cn(LESSON_SCROLL_AREA_CLASS, "lg:px-[max(2rem,calc((100%-65rem)/2))]")}
            >
              {content}
            </ScrollArea>
          </section>
        }
      />
    );
  }
  const initialCheckState = await readFirstCheckState({
    lesson: found.node.lesson,
    courseId: lesson.courseId,
    lessonId: lesson.id,
  });
  return (
    <LessonLayout
      lesson={
        // Only `pane`: the layout CSS sizes the section, and a utility for the same property would compete.
        <section
          id={LESSON_PANE_IDS.lesson}
          data-region
          data-pane="lesson"
          aria-labelledby="lesson-region-heading"
          className="pane"
        >
          {heading}
          <PaneSwitch />
          <ScrollArea className={LESSON_SCROLL_AREA_CLASS}>{content}</ScrollArea>
        </section>
      }
      checks={
        initialCheckState === null ? null : (
          <CheckBarSlot
            courseId={lesson.courseId}
            lessonId={lesson.id}
            initial={initialCheckState}
          />
        )
      }
      environment={
        <EnvironmentRegion
          courseId={lesson.courseId}
          lessonId={lesson.id}
          courseHref={catalogPath(lesson.courseId)}
          // Read per request on the server; the startup check already refused an invalid value.
          reconnectAttempts={readIntegerSetting(
            { TERMINAL_RECONNECT_ATTEMPTS: process.env.TERMINAL_RECONNECT_ATTEMPTS },
            RECONNECT_ATTEMPTS,
          )}
          startSlowSeconds={readIntegerSetting(
            { ENVIRONMENT_START_SLOW_SECONDS: process.env.ENVIRONMENT_START_SLOW_SECONDS },
            START_SLOW_SECONDS,
          )}
        />
      }
      initialCheckState={initialCheckState}
    />
  );
}
