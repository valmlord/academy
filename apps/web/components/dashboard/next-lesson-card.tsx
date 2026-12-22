import Link from "next/link";
import type { ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from "@/components/ui/card";
import {
  continueLessonLabel,
  durationLabel,
  nextLessonHeading,
  progressUnavailableCardNote,
  startLessonLabel,
} from "@/lib/copy";
import type { NextLessonView } from "@/lib/course/view";
import { lessonPath } from "@/lib/routes";
import { IconNote } from "./icon-note";

export const NEXT_LESSON_HEADING_ID = "next-lesson-heading";

export interface NextLessonCardProps {
  courseId: string;
  courseTitle: string;
  lesson: NextLessonView;
  isProgressUnavailable: boolean;
}

// design/pages/dashboard F32.1 (dashboard AC3): the course name under the heading, the lesson title, its first
// outcome and duration, and the button: "continue" for a started lesson, else "start" (R5). Both open the bare
// lesson URL, whose redirect picks the step (A525-3). While progress cannot be read the lesson is the course's
// first counted one and a note says so.
export function NextLessonCard({
  courseId,
  courseTitle,
  lesson,
  isProgressUnavailable,
}: NextLessonCardProps): ReactElement {
  return (
    <section aria-labelledby={NEXT_LESSON_HEADING_ID}>
      <Card>
        <CardHeader>
          <h2 id={NEXT_LESSON_HEADING_ID} tabIndex={-1} className="text-lg font-semibold">
            {nextLessonHeading}
          </h2>
          <CardDescription>{courseTitle}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <p className="text-xl font-semibold">{lesson.title}</p>
          <p className="text-muted-foreground">{lesson.firstOutcome}</p>
          <p className="text-sm text-muted-foreground">{durationLabel(lesson.estimatedMinutes)}</p>
          {isProgressUnavailable ? <IconNote text={progressUnavailableCardNote} /> : null}
        </CardContent>
        <CardFooter>
          <Button asChild>
            <Link href={lessonPath(courseId, lesson.id)}>
              {lesson.isStarted ? continueLessonLabel : startLessonLabel}
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </section>
  );
}
