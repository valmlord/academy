"use client";

import { useEffect } from "react";
import { takeRetryFocusOutcome } from "@/components/retry-button";
import { clearStepChangeMark, takeStepChangeMark } from "@/lib/router-transition-log";

export interface StepArrivalProps {
  /** The step h1 (`tabindex="-1"`). */
  targetId: string;
  /**
   * New for every server render of the page, so a commit that renders the step page again without remounting it (a
   * link to the URL already shown) still runs the arrival; a page restored from the router cache brings its old id.
   */
  renderId: string;
}

// The arrival of a step change (frame-and-steps.md "Focus after a step change"): focus moves to the new step's h1.
// A course-error retry or the practice gate's refresh that named the h1 claims the commit first, and then the retry
// focus guard alone decides whether focus moves (ia.md R2, RG1), so a learner who moved focus away meanwhile keeps
// their place.
export function StepArrival({ targetId, renderId }: StepArrivalProps): null {
  useEffect(() => {
    const retry = takeRetryFocusOutcome(targetId);
    if (retry !== "none") {
      clearStepChangeMark();
      if (retry === "move") document.getElementById(targetId)?.focus();
      return;
    }
    if (takeStepChangeMark(window.location.pathname)) document.getElementById(targetId)?.focus();
  }, [targetId, renderId]);
  return null;
}
