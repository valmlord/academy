import { TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { Fragment, type ReactElement } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { prerequisiteNotePrefix } from "@/lib/copy";
import type { LessonLink } from "@/lib/course/view";
import { lessonPath } from "@/lib/routes";

export interface PrerequisiteAlertProps {
  courseId: string;
  /** The prerequisites to name; the caller drops the passed ones where it reads progress. */
  prerequisites: LessonLink[];
  className?: string;
}

// design/pages/lesson F6.2-F6.3: a static warning Alert with one link per prerequisite. It never locks the lesson
// (decision A5). The tabbed lesson page reads no progress and names every prerequisite; the theory step names the
// ones not passed.
export function PrerequisiteAlert({
  courseId,
  prerequisites,
  className = "mb-4",
}: PrerequisiteAlertProps): ReactElement | null {
  if (prerequisites.length === 0) return null;
  return (
    <Alert variant="warning" role={undefined} className={className}>
      <TriangleAlertIcon aria-hidden />
      <AlertTitle>
        {prerequisiteNotePrefix}
        {prerequisites.map((prerequisite, index) => (
          <Fragment key={prerequisite.id}>
            {index === 0 ? null : ", "}
            <Link href={lessonPath(courseId, prerequisite.id)} className={inlineLinkClassName}>
              {prerequisite.title}
            </Link>
          </Fragment>
        ))}
      </AlertTitle>
    </Alert>
  );
}
