import { cn } from "cn";
import Link from "next/link";
import type { ReactElement } from "react";
import { ModuleBar } from "@/components/dashboard/module-bar";
import { StatusIcon, type StatusIconKind } from "@/components/status-icon";
import {
  lessonInProgressLabel,
  lessonNotPassedLabel,
  lessonNotStartedLabel,
  lessonPassedLabel,
  moduleProgressLabel,
  practicePassedMark,
  quizNotPassedMark,
  quizPassedMark,
  railLessonStatusText,
  stepLinkLabels,
} from "@/lib/copy";
import type {
  ModuleLineView,
  RailLessonView,
  RailStepView,
  StepRailView,
} from "@/lib/lesson-steps/rail-view";
import type { LessonOutcome } from "@/lib/progress/rules";
import { navLinkClassName, navListClassName, nestedNavListClassName } from "./nav-list-styles";

// The module's lessons (A525-10, A525-12), drawn the same in the rail and in its Sheet: the module line, then
// the module's lessons with their status, the current lesson opened into its step links.

// proto.css `.sr-only-inline`: hidden text that stays in its line, so the link's name holds exactly the visible
// title and the hidden status with no added space.
const SR_ONLY_INLINE_CLASS_NAME =
  "text-[length:0] leading-[0] whitespace-nowrap [clip-path:inset(50%)]";

// Stand-in for #530's LESSON_STATUS (components/course/lesson-status.ts) until main is merged here. #530 draws an
// in-progress lesson with its new half-filled `partial` icon, which this branch does not have yet; the clock is the
// existing shape closest to "started, not finished".
const LESSON_STATUS: Record<LessonOutcome, { icon: StatusIconKind; label: string }> = {
  "not-started": { icon: "muted", label: lessonNotStartedLabel },
  "in-progress": { icon: "queued", label: lessonInProgressLabel },
  passed: { icon: "success", label: lessonPassedLabel },
  "not-passed": { icon: "destructive", label: lessonNotPassedLabel },
};

// Stand-in for #530's ModuleLine (components/course/module-line.tsx) until main is merged here: the count and its
// bar, without #530's caption for the lessons the platform does not check.
function ModuleLine({ line }: { line: ModuleLineView }): ReactElement | null {
  if (line.kind !== "count") return null;
  return (
    <div className="flex flex-col gap-1.5 text-sm text-muted-foreground">
      <p>{moduleProgressLabel(line.passed, line.total)}</p>
      <ModuleBar passed={line.passed} total={line.total} />
    </div>
  );
}

const STEP_MARKS = {
  quiz: { passed: quizPassedMark, "not-passed": quizNotPassedMark },
  practice: { passed: practicePassedMark, "not-passed": null },
} as const;

function StepRow({ step }: { step: RailStepView }): ReactElement {
  const markText =
    step.step === "theory" || step.mark === null ? null : STEP_MARKS[step.step][step.mark];
  return (
    <li>
      <Link
        href={step.href}
        aria-current={step.isCurrent ? "page" : undefined}
        className={navLinkClassName}
      >
        {markText === null ? (
          stepLinkLabels[step.step]
        ) : (
          <>
            <span>
              {stepLinkLabels[step.step]}
              <span className={SR_ONLY_INLINE_CLASS_NAME}>{markText}</span>
            </span>
            <StatusIcon kind={step.mark === "passed" ? "success" : "closed"} className="ml-auto" />
          </>
        )}
      </Link>
    </li>
  );
}

function LessonRow({ lesson }: { lesson: RailLessonView }): ReactElement {
  const status = lesson.status === null ? null : LESSON_STATUS[lesson.status];
  return (
    <li>
      <Link href={lesson.href} className={navLinkClassName}>
        {status === null ? null : <StatusIcon kind={status.icon} />}
        <span>
          {`${lesson.number}. ${lesson.title}`}
          {status === null ? null : (
            <span className={SR_ONLY_INLINE_CLASS_NAME}>{railLessonStatusText(status.label)}</span>
          )}
        </span>
      </Link>
      {lesson.steps === null ? null : (
        <ol role="list" className={cn(navListClassName, nestedNavListClassName)}>
          {lesson.steps.map((step) => (
            <StepRow key={step.step} step={step} />
          ))}
        </ol>
      )}
    </li>
  );
}

export interface ModuleLessonsProps {
  rail: StepRailView;
  /** The rail pulls the rows out to its edges, so a row's text lines up with the heading above it. */
  listClassName?: string;
}

export function ModuleLessons({ rail, listClassName }: ModuleLessonsProps): ReactElement {
  return (
    <>
      {rail.line === null ? null : <ModuleLine line={rail.line} />}
      <ol role="list" className={cn(navListClassName, listClassName)}>
        {rail.lessons.map((lesson) => (
          <LessonRow key={lesson.id} lesson={lesson} />
        ))}
      </ol>
    </>
  );
}
