"use client";

import { createContext, useContext } from "react";
import type { CheckBarDisplay, StatusLine } from "@/lib/check-bar/status-line";

// The check run as the page's parts show it: the tool strip has the button with its reason, the output tab the line
// with its controls. One provider (check-run-provider.tsx) holds the machine.

export interface CheckRun {
  display: CheckBarDisplay;
  /** The text the status text gap has let through, which is what the live element says too. */
  text: string;
  /** The latest line the machine decided; `text` can still hold an older one. */
  line: StatusLine;
  /** The quiz step while the shown text sends the learner there, else null. */
  quizLinkHref: string | null;
  runStartedAt: Date | null;
  runChecks(): void;
  reconnect(): void;
}

export const CheckRunContext = createContext<CheckRun | null>(null);

/** Null on a lesson without a counted check, which has no run. */
export function useCheckRun(): CheckRun | null {
  return useContext(CheckRunContext);
}

/** Marks the run button, which is looked up by it: the strip that holds it has two places in the page. */
export const RUN_CHECKS_SELECTOR = "[data-run-checks]";

export function focusRunButton(): void {
  document.querySelector<HTMLElement>(RUN_CHECKS_SELECTOR)?.focus();
}
