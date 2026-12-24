"use client";

import { createContext, useContext } from "react";
import type { BottomTab } from "@/components/workspace/stored-choice";
import type { CheckBarView } from "@/lib/check-bar/machine";
import type { CheckBarEnvironment } from "@/lib/check-bar/status-line";

// What the regions of the practice workspace share: which parts of it are shown, the environment as the run button's
// R1 reasons read it and the actions on it that the tool strip offers, the check bar's view, which the output tab and
// the actions menu read, and the calls one region makes into another (follow a run, read the check state again, show
// the results).

/** The environment's actions menu, which stands in the tool strip, outside the panel that owns the machine. */
export interface EnvironmentControls {
  restart(): void;
  reset(): void;
  changeScreenReaderMode(isOn: boolean): void;
  /** The environment's status in words; null until the machine reports one. */
  statusText: string | null;
  /** Why restart and reset are unavailable (ia.md R1), or null when they are available. */
  disabledReason: string | null;
  isScreenReaderMode: boolean;
}

export interface LessonLayoutContextValue {
  /** "Файлы" from 64rem up; below it the files are in a Sheet, whatever this says. */
  isFilesShown: boolean;
  /** The learner's choice, remembered in this browser (A764-10), as the two below. */
  chooseFilesShown(isShown: boolean): void;
  /** "Окружение", the bottom panel. */
  isBottomPanelShown: boolean;
  chooseBottomPanelShown(isShown: boolean): void;
  bottomTab: BottomTab;
  chooseBottomTab(tab: BottomTab): void;
  /** Shows the bottom panel for this page view only: the page opens it, not the learner. Keeps one identity. */
  openBottomPanel(): void;
  /** Null until the environment panel reports, and on a page without one. */
  environmentControls: EnvironmentControls | null;
  setEnvironmentControls(controls: EnvironmentControls | null): void;
  /** "starting" until the environment panel reports, as `checkBarEnvironment(null)` reads it. */
  checkEnvironment: CheckBarEnvironment;
  setCheckEnvironment(environment: CheckBarEnvironment): void;
  /** Selects the output tab and moves no focus; does nothing while the page has no such tab. Keeps one identity. */
  openCheckResults(): void;
  setOpenCheckResults(open: (() => void) | null): void;
  /**
   * The check bar's latest view; until the bar publishes one, the view of the page's own read, and
   * null on a page without a check bar. The output tab reads the rows and the run from it, so the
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
}

export const LessonLayoutContext = createContext<LessonLayoutContextValue | null>(null);

/** The layout's context, or `null` outside a lesson layout (a unit test). */
export function useLessonLayout(): LessonLayoutContextValue | null {
  return useContext(LessonLayoutContext);
}
