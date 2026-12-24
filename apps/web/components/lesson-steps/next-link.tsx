"use client";

import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactElement } from "react";
import { Button } from "@/components/ui/button";
import { openCourseLabel, stepNextLabel } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";

export type NextLinkVariant = "default" | "outline";

export interface NextLinkProps {
  target: NextStepTarget;
  /** Default where moving on is the page's primary action, outline where another action leads (A525-11). */
  variant: NextLinkVariant;
  className?: string;
}

// The next-step link of the step walk (frame-and-steps.md), one component for its three places (the
// rail, the step header and the step end), so they cannot differ in target or look. A link Button
// with the arrow after the word; on the course's last step the open-course label, with no arrow, to
// the course page.
export function NextLink({ target, variant, className }: NextLinkProps): ReactElement {
  return (
    <Button asChild variant={variant} className={className}>
      <Link href={target.href}>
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
