import { cn } from "cn";
import type { ReactElement, ReactNode } from "react";
import { moduleNavigationLabel } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import type { StepRailView } from "@/lib/lesson-steps/rail-view";
import { NextLink } from "./next-link";
import { StepRailProvider, type TheoryDialogContent } from "./step-rail";

// The step page below the header and the notifications region (A525-10, proto.css "Composition:
// step page layout and the rail"): `main` in the reading column, or across the full width on the
// practice step, and, after it in DOM order, the rail `nav`. Below the rail breakpoint (80rem,
// Tailwind `xl`) the column is alone and the rail is not drawn, so it is no Tab or F6 stop; from it
// the column, centred in what the rail leaves, and the sticky rail at the window's edge sit side by
// side. The page scrolls as a document.

/**
 * `full`: the practice workspace (proto.css `.app[data-layout="workspace"]`), which takes every width
 * beside the rail, edge to edge.
 */
export type StepFrameWidth = "reading" | "full";

export interface StepFrameRail {
  courseId: string;
  view: StepRailView;
  /** The page's RailControls; the top of `main` takes the same element. */
  controls: ReactNode;
  /** The theory dialog of the quiz and practice steps. */
  theory?: TheoryDialogContent;
}

export interface StepFrameProps {
  /** Null where the step cannot be shown (the course error). */
  rail: StepFrameRail | null;
  width?: StepFrameWidth;
  /**
   * False where regions inside `main` take its F6 stop: the practice step's workspace.
   */
  isMainRegion?: boolean;
  children: ReactNode;
}

const FRAME_CLASS: Record<StepFrameWidth, string> = {
  reading:
    "p-4 pb-16 md:px-8 xl:grid-cols-[minmax(0,1fr)_12.25rem] xl:gap-x-2 xl:p-0 xl:pr-2 xl:pb-16",
  full: "xl:grid-cols-[minmax(0,1fr)_12.25rem] xl:gap-x-2 xl:pr-2",
};

const MAIN_CLASS: Record<StepFrameWidth, string> = {
  reading: "mx-auto max-w-[50rem] xl:pt-6",
  full: "flex flex-col",
};

const RAIL_CLASS: Record<StepFrameWidth, string> = {
  reading: "pt-4",
  full: "pt-1",
};

// `step-main` carries no utility of its own: globals.css keys the height of the practice step on it.
export function StepFrame({
  rail,
  width = "reading",
  isMainRegion = true,
  children,
}: StepFrameProps): ReactElement {
  const layout = (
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
      {rail === null ? null : <StepRail width={width}>{rail.controls}</StepRail>}
    </div>
  );
  if (rail === null) return layout;
  return (
    <StepRailProvider
      courseId={rail.courseId}
      module={rail.view.module}
      theory={rail.theory ?? null}
    >
      {layout}
    </StepRailProvider>
  );
}

// Sticky at the top of the window and beside the column, never over it (WCAG 2.4.11); a rail taller than the window
// scrolls by itself, its `space-1` padding keeping the focus ring of its rows inside the scrollport.
function StepRail({
  width,
  children,
}: {
  width: StepFrameWidth;
  children: ReactNode;
}): ReactElement {
  return (
    <nav
      aria-label={moduleNavigationLabel}
      data-region
      className={cn(
        "-mx-1 hidden max-h-screen overflow-y-auto px-1 pb-4 xl:sticky xl:top-0 xl:block",
        RAIL_CLASS[width],
      )}
    >
      {children}
    </nav>
  );
}

/** Below the rail breakpoint, the last child of `main` on the theory and quiz steps: the rail's next-step link again. */
export function StepEndNav({ next }: { next: NextStepTarget }): ReactElement {
  return (
    <div className="mt-10 flex flex-col items-start gap-2 border-t border-border pt-6 xl:hidden">
      <NextLink target={next} />
    </div>
  );
}
