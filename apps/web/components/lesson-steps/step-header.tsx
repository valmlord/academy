import { randomUUID } from "node:crypto";
import { cn } from "cn";
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";
import { stepTitle } from "@/lib/copy";
import type { LessonView } from "@/lib/course/view";
import type { LessonStep } from "@/lib/lesson-steps/steps";
import { moduleAnchorPath } from "@/lib/routes";
import { StepArrival } from "./step-arrival";

/** The step h1: the focus target of a step change and of a course-error retry that reaches a step page. */
export const STEP_TITLE_ID = "step-title";

export interface StepHeaderProps {
  lesson: LessonView;
  step: LessonStep;
  /** The page's RailControls, drawn here below the rail breakpoint. */
  controls: ReactNode;
  /** After the h1: the prerequisite Alert on the theory step. */
  children?: ReactNode;
  /** Inside the practice step's lesson pane the tabs follow `space-6` below, not `space-8`. */
  className?: string;
}

// The top of `main` on every step page (proto.css `.step-header`): below the rail breakpoint the rail's controls, then
// the link of the module to its place on the course page and the h1, which is also the `<title>`.
export function StepHeader({
  lesson,
  step,
  controls,
  children,
  className,
}: StepHeaderProps): ReactElement {
  return (
    <div className={cn("mb-8", className)}>
      <div className="mb-6 border-b border-border pb-4 xl:hidden">{controls}</div>
      <div className="flex flex-col gap-0.5">
        <Link
          href={moduleAnchorPath(lesson.courseId, lesson.module.id)}
          className="inline-flex min-h-6 items-center self-start text-sm text-muted-foreground no-underline hover:underline"
        >
          {lesson.module.title}
        </Link>
        <h1
          id={STEP_TITLE_ID}
          tabIndex={-1}
          className="text-2xl font-semibold wrap-break-word md:text-3xl"
        >
          {stepTitle(step, lesson.title)}
        </h1>
        <StepArrival targetId={STEP_TITLE_ID} renderId={randomUUID()} />
        {children}
      </div>
    </div>
  );
}
