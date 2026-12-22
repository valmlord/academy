import { cn } from "cn";
import type { ReactElement, ReactNode } from "react";
import { moduleLessonsHeading, moduleNavigationLabel } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import { NextLink, type NextLinkVariant } from "./next-link";

// The step page below the header and the notifications region (A525-10, proto.css "Composition:
// step page layout and the rail"): `main` in the reading column, or across the full width on the
// practice step, and, after it in DOM order, the rail `nav`. Below the rail breakpoint (80rem,
// Tailwind `xl`) the column is alone and the rail is not drawn, so it is no Tab or F6 stop; from it
// the column and the sticky rail sit side by side, a reading pair centred. The page scrolls as a
// document.

/**
 * `full`: the practice working surface (proto.css `.step-layout[data-width="full"]`), whose two
 * panes take every width beside the rail, with tighter gutters.
 */
export type StepFrameWidth = "reading" | "full";

export interface StepFrameProps {
  /** Null where the step cannot be shown (the course error). */
  rail: ReactNode | null;
  width?: StepFrameWidth;
  /**
   * False where regions inside `main` take its F6 stop: the practice step's panes, or its gate
   * section.
   */
  isMainRegion?: boolean;
  children: ReactNode;
}

const FRAME_CLASS: Record<StepFrameWidth, string> = {
  reading:
    "mx-auto max-w-[calc(44rem+3rem+18rem+4rem)] gap-12 px-4 pt-6 pb-16 md:px-8 md:pt-10 xl:grid-cols-[minmax(0,44rem)_18rem]",
  full: "gap-6 p-4 md:px-6 md:pt-4 md:pb-6 xl:grid-cols-[minmax(0,1fr)_18rem]",
};

const MAIN_CLASS: Record<StepFrameWidth, string> = {
  reading: "mx-auto max-w-[44rem] xl:mx-0",
  full: "",
};

// `step-main` carries no utility of its own: globals.css keys the practice box rule on it.
export function StepFrame({
  rail,
  width = "reading",
  isMainRegion = true,
  children,
}: StepFrameProps): ReactElement {
  return (
    <div
      className={cn("grid w-full flex-1 grid-cols-[minmax(0,1fr)] items-start", FRAME_CLASS[width])}
    >
      <main
        id="main"
        tabIndex={-1}
        data-region={isMainRegion ? true : undefined}
        className={cn("step-main w-full min-w-0", MAIN_CLASS[width])}
      >
        {children}
      </main>
      {rail}
    </div>
  );
}

export interface StepRailProps {
  /** The frame's width, which sets how far below the window top the rail sticks. */
  width?: StepFrameWidth;
  next: NextStepTarget;
  nextVariant: NextLinkVariant;
  moduleLessons: ReactNode;
  /** After the module's lessons: the table of contents on the theory step. */
  children?: ReactNode;
}

// The next-step link first, then the module's lessons, then the step's own sections, each after a 1px rule.
// Sticky `space-8` below the window top, beside the column and never over it (WCAG 2.4.11); a rail taller than
// the window scrolls by itself, its `space-1` padding keeping the focus ring of its edge rows inside the scrollport.
export function StepRail({
  width = "reading",
  next,
  nextVariant,
  moduleLessons,
  children,
}: StepRailProps): ReactElement {
  return (
    <nav
      aria-label={moduleNavigationLabel}
      data-region
      className={cn(
        "-m-1 hidden max-h-[calc(100vh-4rem)] overflow-y-auto p-1 xl:sticky xl:top-8 xl:block",
        // proto.css `.step-layout[data-width="full"] > .rail`.
        width === "full" && "xl:top-4 xl:pt-4",
      )}
    >
      <div className="flex flex-col gap-6">
        <NextLink target={next} variant={nextVariant} className="w-full" />
        <div className="flex flex-col gap-3 border-t border-border pt-6">
          <h2 className="text-sm font-semibold">{moduleLessonsHeading}</h2>
          {moduleLessons}
        </div>
        {children}
      </div>
    </nav>
  );
}

/** Below the rail breakpoint, the last child of `main` on the theory and quiz steps: the header's next-step link again. */
export function StepEndNav({
  next,
  nextVariant,
}: {
  next: NextStepTarget;
  nextVariant: NextLinkVariant;
}): ReactElement {
  return (
    <div className="mt-10 flex flex-col items-start gap-2 border-t border-border pt-6 xl:hidden">
      <NextLink target={next} variant={nextVariant} />
    </div>
  );
}
