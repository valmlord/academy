import { randomUUID } from "node:crypto";
import type { ReactElement, ReactNode } from "react";
import { moduleNavigationLabel, stepTitle } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import { LessonsSheet } from "./lessons-sheet";
import { NextLink } from "./next-link";
import { StepArrival } from "./step-arrival";
import { STEP_TITLE_ID } from "./step-header";

export interface PracticeHeadingProps {
  lessonTitle: string;
  next: NextStepTarget;
  /** The module's lessons for the Sheet below the rail breakpoint. */
  moduleLessons: ReactNode;
}

// The top of `main` on the practice step (design/pages/lesson-practice/prototype.html): the h1, hidden because the
// workspace starts at the top of the window, and, below the rail breakpoint, the rail's controls in one row. The row
// is the same F6 stop the rail is from that breakpoint on, so exactly one of the two is drawn at any width.
export function PracticeHeading({
  lessonTitle,
  next,
  moduleLessons,
}: PracticeHeadingProps): ReactElement {
  return (
    <>
      <h1 id={STEP_TITLE_ID} tabIndex={-1} className="sr-only">
        {stepTitle("practice", lessonTitle)}
      </h1>
      <StepArrival targetId={STEP_TITLE_ID} renderId={randomUUID()} />
      <nav
        data-region
        aria-label={moduleNavigationLabel}
        className="flex flex-none flex-wrap gap-2 px-4 py-2 xl:hidden"
      >
        {/* Outline: the run button is this step's primary action. */}
        <NextLink target={next} variant="outline" />
        <LessonsSheet>{moduleLessons}</LessonsSheet>
      </nav>
    </>
  );
}
