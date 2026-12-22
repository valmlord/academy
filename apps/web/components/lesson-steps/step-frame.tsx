import type { ReactElement, ReactNode } from "react";
import { moduleLessonsHeading, moduleNavigationLabel } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import { NextLink, type NextLinkVariant } from "./next-link";

// The step page below the header and the notifications region (A525-10, proto.css "Composition: step page layout
// and the rail"): `main` in the reading column and, after it in DOM order, the rail `nav`. Below the rail
// breakpoint (80rem, Tailwind `xl`) the column is centred alone and the rail is not drawn, so it is no Tab or F6
// stop; from it the column and the sticky rail sit side by side, the pair centred. The page scrolls as a document.

export interface StepFrameProps {
  /** Null where the step cannot be shown (the course error). */
  rail: ReactNode | null;
  children: ReactNode;
}

export function StepFrame({ rail, children }: StepFrameProps): ReactElement {
  return (
    <div className="mx-auto grid w-full max-w-[calc(44rem+3rem+18rem+4rem)] flex-1 grid-cols-[minmax(0,1fr)] items-start gap-12 px-4 pt-6 pb-16 md:px-8 md:pt-10 xl:grid-cols-[minmax(0,44rem)_18rem]">
      <main
        id="main"
        tabIndex={-1}
        data-region
        className="mx-auto w-full max-w-[44rem] min-w-0 xl:mx-0"
      >
        {children}
      </main>
      {rail}
    </div>
  );
}

export interface StepRailProps {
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
  next,
  nextVariant,
  moduleLessons,
  children,
}: StepRailProps): ReactElement {
  return (
    <nav
      aria-label={moduleNavigationLabel}
      data-region
      className="-m-1 hidden max-h-[calc(100vh-4rem)] overflow-y-auto p-1 xl:sticky xl:top-8 xl:block"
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
