import Link from "next/link";
import type { ReactElement } from "react";
import { StatusIcon } from "@/components/status-icon";
import { Badge } from "@/components/ui/badge";
import { Item, ItemActions, ItemContent, ItemTitle } from "@/components/ui/item";
import { nextLessonHeading } from "@/lib/copy";
import { lessonLineTitle } from "@/lib/course/line-text";
import type { LessonLineView } from "@/lib/course/view";
import { lessonPath } from "@/lib/routes";
import { LESSON_STATUS } from "./lesson-status";

export interface LessonLineProps {
  courseId: string;
  lesson: LessonLineView;
}

// design/system/proto.css `.item.lesson-line` (dashboard program F32.2): one link to the bare
// lesson URL on a grid, so the status icon, the title block and the actions keep their columns whether or not a
// status shows; below 30rem the actions move under the title. The status is the aria-hidden icon plus its visible
// label, inside the link's name.
export function LessonLine({ courseId, lesson }: LessonLineProps): ReactElement {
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
    </li>
  );
}
