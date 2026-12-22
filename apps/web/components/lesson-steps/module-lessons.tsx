import { cn } from "cn";
import Link from "next/link";
import type { ReactElement } from "react";
import { LESSON_STATUS } from "@/components/course/lesson-status";
import { ModuleLine } from "@/components/course/module-line";
import { StatusIcon } from "@/components/status-icon";
import { railLessonStatusText } from "@/lib/copy";
import type { RailLessonView, StepRailView } from "@/lib/lesson-steps/rail-view";
import {
  navLinkClassName,
  navListClassName,
  nestedNavListClassName,
  srOnlyInlineClassName,
} from "./nav-list-styles";
import { StepRow } from "./step-row";

// The module's lessons (A525-10, A525-12), drawn the same in the rail and in its Sheet: the module line, then
// the module's lessons with their status, the current lesson opened into its step links.

function LessonRow({ lesson }: { lesson: RailLessonView }): ReactElement {
  const status = lesson.status === null ? null : LESSON_STATUS[lesson.status];
  return (
    <li>
      <Link href={lesson.href} className={navLinkClassName}>
        {status === null ? null : <StatusIcon kind={status.icon} />}
        <span>
          {`${lesson.number}. ${lesson.title}`}
          {status === null ? null : (
            <span className={srOnlyInlineClassName}>{railLessonStatusText(status.label)}</span>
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
