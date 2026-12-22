"use client";

import { createContext, useContext } from "react";
import type { EnvironmentAttention } from "@/components/environment/status-view";
import type { CheckBarView } from "@/lib/check-bar/machine";
import type { CheckBarEnvironment } from "@/lib/check-bar/status-line";
import type { LessonPane } from "./lesson-panels";

// What the two-pane lesson layout shares with the panes and the check bar inside it (#106 design
// 2.2): which pane the one-pane mode shows, whether the environment needs attention, which the
// environment switch tab names, the environment as the check bar's R1 reasons read it, what the
// check bar's results button does, the check bar's view, which the checks tab and the actions menu
// read, the way the environment panel hands the check bar a run to follow, and the way the checks
// tab has it read the check state again.

export interface ShowPaneOptions {
  /** Focus the same-valued tab in the newly shown pane's switch (proto.js: the twin tab). */
  focusTwin: boolean;
}

export interface LessonLayoutContextValue {
  activePane: LessonPane;
  showPane(pane: LessonPane, options?: ShowPaneOptions): void;
  environmentAttention: EnvironmentAttention | null;
  setEnvironmentAttention(attention: EnvironmentAttention | null): void;
  /** "starting" until the environment panel reports, as `checkBarEnvironment(null)` reads it. */
  checkEnvironment: CheckBarEnvironment;
  setCheckEnvironment(environment: CheckBarEnvironment): void;
  /**
   * Shows the checks tab and focuses its heading (B25). Null until the tab sets it (#409); the
   * check bar draws its results button only while it is set.
   */
  openCheckResults: (() => void) | null;
  setOpenCheckResults(open: (() => void) | null): void;
  /**
   * The check bar's latest view; until the bar publishes one, the view of the page's own read, and
   * null on a page without a check bar. The checks tab reads the rows and the run from it, so the
   * tab and the bar share one check-state read and one machine (#409).
   */
  checkView: CheckBarView | null;
  setCheckView(view: CheckBarView | null): void;
  /**
   * Makes the check bar follow a run the server named when it refused a restart or a reset (F11,
   * B7). Keeps one identity for the layout's life; does nothing while no check bar is mounted.
   */
  attachCheckRun(attemptId: string): void;
  setAttachCheckRun(attach: (attemptId: string) => void): void;
  /**
   * The retry of the check-state error (B28): the check bar reads the check state again. Keeps one
   * identity for the layout's life; does nothing while no check bar is mounted.
   */
  retryCheckStateRead(): void;
  setRetryCheckStateRead(retry: () => void): void;
  /**
   * After a quiz send: the check bar reads the check state again as when the browser tab becomes
   * visible, so the quiz row changes silently (#36 design 6.2). Same identity rule as the retry.
   */
  rereadCheckState(): void;
  setRereadCheckState(reread: () => void): void;
}

export function isLessonPane(value: unknown): value is LessonPane {
  return value === "lesson" || value === "environment";
}

export const LessonLayoutContext = createContext<LessonLayoutContextValue | null>(null);

/** The layout's context, or `null` outside a lesson layout (a page without an environment, a unit test). */
export function useLessonLayout(): LessonLayoutContextValue | null {
  return useContext(LessonLayoutContext);
}
