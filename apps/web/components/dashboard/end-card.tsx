import Link from "next/link";
import type { ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardFooter, CardHeader } from "@/components/ui/card";
import { allLessonsFinishedTitle, allLessonsPassedTitle, openCourseLabel } from "@/lib/copy";
import { catalogPath } from "@/lib/routes";
import { NEXT_LESSON_HEADING_ID } from "./next-lesson-card";

export interface EndCardProps {
  courseId: string;
  courseTitle: string;
  isAllPassed: boolean;
}

// design/pages/dashboard AC64, A218-2: the Card when no course has a next lesson. Its h2 keeps the next-lesson
// Card's id, so the retries' success target (RO3, RO6) is one id whichever Card a reload shows (AC72).
export function EndCard({ courseId, courseTitle, isAllPassed }: EndCardProps): ReactElement {
  return (
    <section aria-labelledby={NEXT_LESSON_HEADING_ID}>
      <Card>
        <CardHeader>
          <h2 id={NEXT_LESSON_HEADING_ID} tabIndex={-1} className="text-lg font-semibold">
            {isAllPassed ? allLessonsPassedTitle : allLessonsFinishedTitle}
          </h2>
          <CardDescription>{courseTitle}</CardDescription>
        </CardHeader>
        <CardFooter>
          <Button variant="outline" asChild>
            <Link href={catalogPath(courseId)}>{openCourseLabel}</Link>
          </Button>
        </CardFooter>
      </Card>
    </section>
  );
}
