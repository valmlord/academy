"use client";

import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { MouseEvent, ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { openCourseLabel, stepNextLabel } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import { isMultiClickRepeat } from "@/lib/repeated-press";

export type NextLinkVariant = "default" | "outline";

export interface NextLinkProps {
  target: NextStepTarget;
  /** Default where moving on is the page's primary action, outline where another action leads (A525-11). */
  variant: NextLinkVariant;
  className?: string;
}

// The quiz result draws this link where its last button was, so the second click of a double click there
// would leave the page. With a modifier the click opens a tab or a window and leaves nothing.
function stayOnMultiClickRepeat(event: MouseEvent): void {
  const hasModifier = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  if (isMultiClickRepeat(event) && !hasModifier) event.preventDefault();
}

// The next-step link of the step walk (frame-and-steps.md), one component for its three places (the
// rail, the step header and the step end), so they cannot differ in target or look. A link Button
// with the arrow after the word; on the course's last step the open-course label, with no arrow, to
// the course page.
export function NextLink({ target, variant, className }: NextLinkProps): ReactElement {
  return (
    <Button asChild variant={variant} className={className}>
      <Link href={target.href} onClick={stayOnMultiClickRepeat}>
        {target.kind === "course" ? (
          openCourseLabel
        ) : (
          <>
            {stepNextLabel}
            <ArrowRightIcon aria-hidden />
          </>
        )}
      </Link>
    </Button>
  );
}
