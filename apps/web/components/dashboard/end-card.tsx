import Link from "next/link";
import type { ReactElement } from "react";
import {
  allLessonsFinishedTitle,
  allLessonsPassedTitle,
  courseProgressLabel,
  openCourseLabel,
} from "@/lib/copy";
import type { ProgressCount } from "@/lib/course/view";
import { catalogPath } from "@/lib/routes";
import {
  LEAD_CLASS_NAME,
  LEAD_HEADING_CLASS_NAME,
  LEAD_LINK_CLASS_NAME,
  LeadCard,
} from "./lead-card";
import { NEXT_LESSON_HEADING_ID } from "./next-lesson-card";

export interface EndCardProps {
  courseId: string;
  courseTitle: string;
  isAllPassed: boolean;
  count: ProgressCount;
}

// design/pages/dashboard, the end Card (A218-2): in Card 1's place when no course has a next lesson. Its h2 keeps
// Card 1's id, so the retries' success target (RO3, RO6) is one id whichever card a reload shows.
export function EndCard({ courseId, courseTitle, isAllPassed, count }: EndCardProps): ReactElement {
  return (
    <section aria-labelledby={NEXT_LESSON_HEADING_ID} className={LEAD_CLASS_NAME}>
      <LeadCard bar={{ label: courseProgressLabel, count }}>
        <p>{courseTitle}</p>
        <h2 id={NEXT_LESSON_HEADING_ID} tabIndex={-1} className={LEAD_HEADING_CLASS_NAME}>
          {isAllPassed ? allLessonsPassedTitle : allLessonsFinishedTitle}
        </h2>
        <p>
          <Link href={catalogPath(courseId)} className={LEAD_LINK_CLASS_NAME}>
            {openCourseLabel}
          </Link>
        </p>
      </LeadCard>
    </section>
  );
}
