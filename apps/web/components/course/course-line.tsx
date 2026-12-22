import type { ReactElement } from "react";
import { IconNote } from "@/components/dashboard/icon-note";
import { Progress } from "@/components/ui/progress";
import {
  noCountedLessonsInCourseMessage,
  noPassedLessonsMessage,
  noReadyLessonsMessage,
  passedLessonsLine,
  progressUnavailableTitle,
  progressValueText,
} from "@/lib/copy";
import type { CourseLineView } from "@/lib/course/view";

/** Copy "course line" of the count form: the passed count once a counted lesson is completed, else first-run text. */
export function courseLineText(passed: number, total: number): string {
  return passed >= 1 ? passedLessonsLine(passed, total) : noPassedLessonsMessage;
}

const LINE_CLASS_NAME = "flex min-w-36 flex-col gap-2";
const TEXT_CLASS_NAME = "text-sm";

export interface CourseLineProps {
  /** The id of the line's text, which names the course bar. */
  id: string;
  line: CourseLineView;
}

// design/flows/frame-and-steps.md "Module and course lines", proto.css `.course-line`: the line that labels the
// course bar, the only exposed progressbar of a course; the forms with no bar are one muted line, and the progress
// error is an icon note.
export function CourseLine({ id, line }: CourseLineProps): ReactElement {
  if (line.kind === "count") {
    return (
      <div className={LINE_CLASS_NAME}>
        <p id={id} className={TEXT_CLASS_NAME}>
          {courseLineText(line.passed, line.total)}
        </p>
        <Progress
          value={line.passed}
          max={line.total}
          valueText={progressValueText(line.passed, line.total)}
          aria-labelledby={id}
        />
      </div>
    );
  }
  if (line.kind === "progress-unavailable") {
    return (
      <div className={LINE_CLASS_NAME}>
        <IconNote text={progressUnavailableTitle} />
      </div>
    );
  }
  return (
    <div className={LINE_CLASS_NAME}>
      <p className={`${TEXT_CLASS_NAME} text-muted-foreground`}>
        {line.kind === "no-counted" ? noCountedLessonsInCourseMessage : noReadyLessonsMessage}
      </p>
    </div>
  );
}
