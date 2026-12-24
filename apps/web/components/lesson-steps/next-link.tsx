"use client";

import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { ComponentProps, MouseEvent, ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { openCourseLabel, stepNextLabel } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import { isMultiClickRepeat } from "@/lib/repeated-press";

export interface NextLinkProps {
  target: NextStepTarget;
  /** `sm` in the rail's controls. */
  size?: ComponentProps<typeof Button>["size"];
  className?: string;
}

// The quiz result draws this link where its last button was, so the second click of a double click there
// would leave the page. With a modifier the click opens a tab or a window and leaves nothing.
function stayOnMultiClickRepeat(event: MouseEvent): void {
  const hasModifier = event.metaKey || event.ctrlKey || event.shiftKey || event.altKey;
  if (isMultiClickRepeat(event) && !hasModifier) event.preventDefault();
}

// The next-step link of the step walk (frame-and-steps.md), one component for its two places (the
// rail's controls and the step end), so they cannot differ in target or variant. A filled
// link Button on every step (A764-3), with the arrow after the word; on the course's last step the
// open-course label, with no arrow, to the course page.
export function NextLink({ target, size, className }: NextLinkProps): ReactElement {
  return (
    <Button asChild size={size} className={className}>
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
