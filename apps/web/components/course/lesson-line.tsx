import Link from "next/link";
import { Fragment, type ReactElement } from "react";
import { StatusIcon } from "@/components/status-icon";
import { Badge } from "@/components/ui/badge";
import { Item, ItemActions, ItemContent, ItemDescription, ItemTitle } from "@/components/ui/item";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { durationLabel, nextLessonHeading, prerequisiteNotePrefix } from "@/lib/copy";
import type { LessonLineView } from "@/lib/course/view";
import { lessonPath } from "@/lib/routes";
import { LESSON_STATUS } from "./lesson-status";

// Exported so code that needs the served line text calls this template instead of copying it.
export function lessonLineTitle(lesson: Pick<LessonLineView, "number" | "title">): string {
  return `${lesson.number}. ${lesson.title}`;
}

export interface LessonLineProps {
  courseId: string;
  lesson: LessonLineView;
  /** The course page shows the duration; the dashboard program leaves it out, so each line stays one line. */
  showsDuration: boolean;
}

// design/system/proto.css `.item.lesson-line` (course page F33.2, dashboard program F32.2): one link to the bare
// lesson URL on a grid, so the status icon, the title block and the actions keep their columns whether or not a
// status shows; below 30rem the actions move under the title. The status is the aria-hidden icon plus its visible
// label, inside the link's name. The prerequisite note is a sibling of the link in the same li, so its links come
// right after the line in the Tab order and are never nested in it (catalog AC5); it starts where the title does.
export function LessonLine({ courseId, lesson, showsDuration }: LessonLineProps): ReactElement {
  const status = lesson.status === null ? null : LESSON_STATUS[lesson.status];
  return (
    <li>
      <Item
        asChild
        className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-3 gap-y-2 max-[30rem]:grid-cols-[1.25rem_minmax(0,1fr)]"
      >
        <Link href={lessonPath(courseId, lesson.id)}>
          {status === null ? null : <StatusIcon kind={status.icon} />}
          <ItemContent className="col-start-2">
            <ItemTitle>{lessonLineTitle(lesson)}</ItemTitle>
            {showsDuration ? (
              <ItemDescription>{durationLabel(lesson.estimatedMinutes)}</ItemDescription>
            ) : null}
          </ItemContent>
          {lesson.isNext || status !== null ? (
            <ItemActions className="justify-end max-[30rem]:col-start-2 max-[30rem]:justify-start">
              {lesson.isNext ? <Badge variant="default">{nextLessonHeading}</Badge> : null}
              {status === null ? null : (
                <span className="inline-flex items-start gap-1.5 text-sm whitespace-nowrap text-muted-foreground">
                  {status.label}
                </span>
              )}
            </ItemActions>
          ) : null}
        </Link>
      </Item>
      {lesson.prerequisites.length === 0 ? null : (
        <p className="pr-4 pb-3 pl-12 text-sm text-muted-foreground">
          {prerequisiteNotePrefix}
          {lesson.prerequisites.map((prerequisite, index) => (
            <Fragment key={prerequisite.id}>
              {index === 0 ? null : ", "}
              <Link href={lessonPath(courseId, prerequisite.id)} className={inlineLinkClassName}>
                {prerequisite.title}
              </Link>
            </Fragment>
          ))}
        </p>
      )}
    </li>
  );
}
