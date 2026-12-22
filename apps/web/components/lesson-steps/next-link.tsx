"use client";

import { cn } from "cn";
import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { type ReactElement, useId } from "react";
import { Button } from "@/components/ui/button";
import { openCourseLabel, practiceGatedReason, stepNextLabel } from "@/lib/copy";
import type { NextStepTarget } from "@/lib/lesson-steps/next-step";
import { useStepState } from "./step-state-context";

export type NextLinkVariant = "default" | "outline";

export interface NextLinkProps {
  target: NextStepTarget;
  /** Default where moving on is the page's primary action, outline where another action leads (A525-11). */
  variant: NextLinkVariant;
  className?: string;
}

// The next-step link of the step walk (frame-and-steps.md), one component for its three places (the
// rail, the step header and the step end), so they cannot differ in target, look or gated form. A
// link Button with the arrow after the word; on the course's last step the open-course label, with
// no arrow, to the course page. On the quiz step the quiz state decides the variant, and while the
// ADR-0015 gate keeps the practice step closed the link has no href: `role="link"`, still a Tab
// stop, `aria-disabled`, its reason under it by `aria-describedby` (R1), each copy with its own
// reason id.
export function NextLink({ target, variant, className }: NextLinkProps): ReactElement {
  const state = useStepState();
  const reasonId = useId();
  const shownVariant = state?.nextVariant ?? variant;
  const label =
    target.kind === "course" ? (
      openCourseLabel
    ) : (
      <>
        {stepNextLabel}
        <ArrowRightIcon aria-hidden />
      </>
    );
  if (state?.isNextGated === true) {
    // One flex item wherever the copy sits, so the reason stays under its own link.
    return (
      <div className={cn("flex flex-col items-start gap-2", className)}>
        <Button asChild variant={shownVariant} className={className}>
          <a role="link" tabIndex={0} aria-disabled="true" aria-describedby={reasonId}>
            {label}
          </a>
        </Button>
        <p id={reasonId} className="text-sm text-muted-foreground">
          {practiceGatedReason}
        </p>
      </div>
    );
  }
  return (
    <Button asChild variant={shownVariant} className={className}>
      <Link href={target.href}>{label}</Link>
    </Button>
  );
}
