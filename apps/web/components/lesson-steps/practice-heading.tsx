import { randomUUID } from "node:crypto";
import type { ReactElement, ReactNode } from "react";
import { moduleNavigationLabel, stepTitle } from "@/lib/copy";
import { StepArrival } from "./step-arrival";
import { STEP_TITLE_ID } from "./step-header";

export interface PracticeHeadingProps {
  lessonTitle: string;
  /** The page's RailControls, drawn here below the rail breakpoint. */
  controls: ReactNode;
}

// The top of `main` on the practice step (design/pages/lesson-practice/prototype.html): the h1, hidden because the
// workspace starts at the top of the window, and, below the rail breakpoint, the rail's controls in one row. The row
// is the same F6 stop the rail is from that breakpoint on, so exactly one of the two is drawn at any width.
export function PracticeHeading({ lessonTitle, controls }: PracticeHeadingProps): ReactElement {
  return (
    <>
      <h1 id={STEP_TITLE_ID} tabIndex={-1} className="sr-only">
        {stepTitle("practice", lessonTitle)}
      </h1>
      <StepArrival targetId={STEP_TITLE_ID} renderId={randomUUID()} />
      <nav
        data-region
        aria-label={moduleNavigationLabel}
        className="flex-none border-b border-border px-4 py-2 xl:hidden"
      >
        {controls}
      </nav>
    </>
  );
}
