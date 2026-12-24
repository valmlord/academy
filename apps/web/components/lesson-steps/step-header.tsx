import { randomUUID } from "node:crypto";
import { cn } from "cn";
import Link from "next/link";
import type { ReactElement, ReactNode } from "react";
import { OutcomesDisclosure } from "@/components/course/outcomes-disclosure";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { breadcrumbLabel, durationLabel, stepTitle } from "@/lib/copy";
import type { LessonView } from "@/lib/course/view";
import type { LessonStep } from "@/lib/lesson-steps/steps";
import { catalogPath, lessonPath, moduleAnchorPath } from "@/lib/routes";
import { StepArrival } from "./step-arrival";

/** The step h1: the focus target of a step change and of a course-error retry that reaches a step page. */
export const STEP_TITLE_ID = "step-title";
const OUTCOMES_ID = "step-outcomes";

export interface StepHeaderProps {
  lesson: LessonView;
  step: LessonStep;
  /** The page's RailControls, drawn here below the rail breakpoint. */
  controls: ReactNode;
  /** After the header's own items: the prerequisite Alert on the theory step. */
  children?: ReactNode;
  /** Inside the practice step's lesson pane the tabs follow `space-6` below, not `space-8`. */
  className?: string;
}

// The top of `main` on every step page (A525-16, proto.css `.step-header`): below the rail breakpoint
// the rail's controls; the breadcrumb, whose lesson crumb links
// the bare lesson URL with no aria-current, because it names the lesson and not the step shown; the h1, which is
// also the `<title>`; on the theory step the duration and the closed outcomes disclosure. No lesson type, no lesson status.
export function StepHeader({
  lesson,
  step,
  controls,
  children,
  className,
}: StepHeaderProps): ReactElement {
  return (
    <div className={cn("mb-8 flex flex-col gap-3", className)}>
      <div className="mb-6 border-b border-border pb-4 xl:hidden">{controls}</div>
      <Breadcrumb aria-label={breadcrumbLabel}>
        <BreadcrumbList>
          <BreadcrumbItem>
            <BreadcrumbLink asChild>
              <Link href={catalogPath(lesson.courseId)}>{lesson.courseTitle}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbLink asChild>
              <Link href={moduleAnchorPath(lesson.courseId, lesson.module.id)}>
                {lesson.module.title}
              </Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbLink asChild>
              <Link href={lessonPath(lesson.courseId, lesson.id)}>{lesson.title}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <h1
        id={STEP_TITLE_ID}
        tabIndex={-1}
        className="text-2xl font-semibold wrap-break-word md:text-3xl"
      >
        {stepTitle(step, lesson.title)}
      </h1>
      <StepArrival targetId={STEP_TITLE_ID} renderId={randomUUID()} />
      {step === "theory" ? (
        <>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {durationLabel(lesson.estimatedMinutes)}
          </p>
          {lesson.outcomes.length === 0 ? null : (
            <OutcomesDisclosure id={OUTCOMES_ID} headingLevel={2} outcomes={lesson.outcomes} />
          )}
        </>
      ) : null}
      {children}
    </div>
  );
}
