import Link from "next/link";
import type { ReactElement } from "react";
import { courseProgressLabel, nextLessonTitle, progressUnavailableCardNote } from "@/lib/copy";
import type { NextLessonView, ProgressCount } from "@/lib/course/view";
import { lessonPath } from "@/lib/routes";
import { IconNote } from "./icon-note";
import {
  LEAD_CLASS_NAME,
  LEAD_HEADING_CLASS_NAME,
  LEAD_HEADING_LINK_CLASS_NAME,
  LeadCard,
} from "./lead-card";

export const NEXT_LESSON_HEADING_ID = "next-lesson-heading";

export interface NextLessonCardProps {
  courseId: string;
  lesson: NextLessonView;
  /** The course's bar; null while progress cannot be read. */
  count: ProgressCount | null;
}

// design/pages/dashboard F32.1, Card 1. The link is the bare lesson URL, whose redirect picks the step (A525-3).
// While progress cannot be read the lesson is only the first counted one, so a note takes the outcome's place.
export function NextLessonCard({ courseId, lesson, count }: NextLessonCardProps): ReactElement {
  return (
    <section aria-labelledby={NEXT_LESSON_HEADING_ID} className={LEAD_CLASS_NAME}>
      <LeadCard bar={count === null ? null : { label: courseProgressLabel, count }}>
        <p>{lesson.moduleTitle}</p>
        <h2 id={NEXT_LESSON_HEADING_ID} tabIndex={-1} className={LEAD_HEADING_CLASS_NAME}>
          <Link href={lessonPath(courseId, lesson.id)} className={LEAD_HEADING_LINK_CLASS_NAME}>
            {nextLessonTitle(lesson.title)}
          </Link>
        </h2>
        {count === null ? (
          <IconNote text={progressUnavailableCardNote} />
        ) : (
          <p className="text-muted-foreground">{lesson.firstOutcome}</p>
        )}
      </LeadCard>
    </section>
  );
}
