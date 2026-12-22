import { CircleXIcon } from "lucide-react";
import type { ReactElement } from "react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { courseErrorTitle } from "@/lib/copy";
import { RetryButton } from "./retry-button";

export const COURSE_ERROR_TITLE_ID = "course-error-title";

export interface CourseErrorProps {
  /** What the retry button focuses once the course loads. */
  successTargetId: string;
  /** The pathnames the page redirects to once the course reads again (RetryButton's hand-over). */
  redirectPathnames?: readonly string[];
  /** The h1 text; the course read error by default. */
  title?: string;
}

// design/pages/catalog `#state-course-error` and the lesson page's course error: a static destructive Alert (its
// default role="alert" removed) whose title is the page's h1, with the retry button. A retry that fails again
// focuses the h1.
export function CourseError({
  successTargetId,
  redirectPathnames,
  title = courseErrorTitle,
}: CourseErrorProps): ReactElement {
  return (
    <Alert variant="destructive" role={undefined}>
      <CircleXIcon aria-hidden />
      <AlertTitle>
        <h1 id={COURSE_ERROR_TITLE_ID} tabIndex={-1} className="text-sm font-semibold">
          {title}
        </h1>
      </AlertTitle>
      <div className="col-start-2 mt-2">
        <RetryButton
          successTargetId={successTargetId}
          errorTargetId={COURSE_ERROR_TITLE_ID}
          // The retry's block is `main`.
          guardBlockSelector="main"
          redirectPathnames={redirectPathnames}
        />
      </div>
    </Alert>
  );
}
