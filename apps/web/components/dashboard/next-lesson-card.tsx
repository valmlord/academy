import Link from "next/link";
import type { ReactElement } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader } from "@/components/ui/card";
import {
  continueLessonLabel,
  durationLabel,
  lessonTypeLabels,
  nextLessonHeading,
  progressUnavailableCardNote,
  startLessonLabel,
} from "@/lib/copy";
import type { NextLessonView } from "@/lib/course/view";
import { lessonPath, lessonTaskPath } from "@/lib/routes";
import { IconNote } from "./icon-note";

export const NEXT_LESSON_HEADING_ID = "next-lesson-heading";

export interface NextLessonCardProps {
  courseId: string;
  courseTitle: string;
  lesson: NextLessonView;
  isProgressUnavailable: boolean;
}

/** Dashboard R5 and F4.3: a started lesson opens on its task tab, a lesson not started on its theory tab. */
export function nextLessonHref(courseId: string, lesson: NextLessonView): string {
  return lesson.isStarted ? lessonTaskPath(courseId, lesson.id) : lessonPath(courseId, lesson.id);
}

// design/pages/dashboard F4.1-F4.3: the course name under the heading (A218-7), the lesson, its module, type and
// duration, and the button: "continue" for a started lesson, else "start" (R5). While progress cannot be read
// (ES3) the lesson is the course's first counted one and a note says so.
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
          <p className="text-muted-foreground">{lesson.moduleTitle}</p>
          <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
            <Badge variant="outline">{lessonTypeLabels[lesson.type]}</Badge>
            <span>{durationLabel(lesson.estimatedMinutes)}</span>
          </p>
          {isProgressUnavailable ? <IconNote text={progressUnavailableCardNote} /> : null}
        </CardContent>
        <CardFooter>
          <Button asChild>
            <Link href={nextLessonHref(courseId, lesson)}>
              {lesson.isStarted ? continueLessonLabel : startLessonLabel}
            </Link>
          </Button>
        </CardFooter>
      </Card>
    </section>
  );
}
