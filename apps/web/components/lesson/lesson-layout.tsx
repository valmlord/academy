"use client";

import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  BOTTOM_PANEL_CHOICE,
  BOTTOM_TAB_CHOICE,
  type BottomTab,
  FILES_CHOICE,
  readStoredChoice,
  writeStoredChoice,
} from "@/components/workspace/stored-choice";
import { viewBeforeMount } from "@/lib/check-bar/initial-view";
import type { CheckBarView } from "@/lib/check-bar/machine";
import type { CheckBarEnvironment } from "@/lib/check-bar/status-line";
import type { CheckStateResult } from "@/lib/check-run/reads";
import {
  type EnvironmentControls,
  LessonLayoutContext,
  type LessonLayoutContextValue,
} from "./lesson-layout-context";

// The state the regions of the practice step share, with no markup of its own (components/workspace/workspace-grid.tsx
// draws the regions).

export interface LessonLayoutProps {
  /**
   * The check-state read the check bar is rendered with, the same object: the rows it holds are in
   * the HTML of a page opened on the output tab. Only the first one counts; after it the bar's
   * views do.
   */
  initialCheckState?: CheckStateResult | null;
  children: ReactNode;
}

function browserStorage(): Storage {
  return window.localStorage;
}

export function LessonLayout({
  initialCheckState = null,
  children,
}: LessonLayoutProps): ReactElement {
  // The defaults on the server and in the first client render, so both render the same markup.
  const [isFilesShown, setIsFilesShown] = useState(FILES_CHOICE.fallback === "shown");
  const [isBottomPanelShown, setIsBottomPanelShown] = useState(
    BOTTOM_PANEL_CHOICE.fallback === "shown",
  );
  const [bottomTab, setBottomTab] = useState<BottomTab>(BOTTOM_TAB_CHOICE.fallback);
  const [environmentControls, setEnvironmentControls] = useState<EnvironmentControls | null>(null);
  const [checkEnvironment, setCheckEnvironment] = useState<CheckBarEnvironment>("starting");
  const [checkView, setCheckView] = useState<CheckBarView | null>(() =>
    initialCheckState === null ? null : viewBeforeMount(initialCheckState),
  );

  // Before the first paint after hydration, so the stored choice does not flash; the server cannot know it.
  useLayoutEffect(() => {
    setIsFilesShown(readStoredChoice(browserStorage, FILES_CHOICE) === "shown");
    setIsBottomPanelShown(readStoredChoice(browserStorage, BOTTOM_PANEL_CHOICE) === "shown");
    setBottomTab(readStoredChoice(browserStorage, BOTTOM_TAB_CHOICE));
  }, []);

  const chooseFilesShown = useCallback((isShown: boolean): void => {
    setIsFilesShown(isShown);
    writeStoredChoice(browserStorage, FILES_CHOICE, isShown ? "shown" : "hidden");
  }, []);
  const chooseBottomPanelShown = useCallback((isShown: boolean): void => {
    setIsBottomPanelShown(isShown);
    writeStoredChoice(browserStorage, BOTTOM_PANEL_CHOICE, isShown ? "shown" : "hidden");
  }, []);
  const chooseBottomTab = useCallback((tab: BottomTab): void => {
    setBottomTab(tab);
    writeStoredChoice(browserStorage, BOTTOM_TAB_CHOICE, tab);
  }, []);
  const openBottomPanel = useCallback((): void => setIsBottomPanelShown(true), []);

  // Refs, not state: attachCheckRun is a dependency of the effect that creates the terminal, so a new identity would
  // recreate the terminal. The other two keep one identity for the same reason: a caller reads them at the call.
  const attachCheckRunRef = useRef<((attemptId: string) => void) | null>(null);
  const setAttachCheckRun = useCallback((attach: (attemptId: string) => void): void => {
    attachCheckRunRef.current = attach;
  }, []);
  const attachCheckRun = useCallback((attemptId: string): void => {
    attachCheckRunRef.current?.(attemptId);
  }, []);
  const openCheckResultsRef = useRef<(() => void) | null>(null);
  const setOpenCheckResults = useCallback((open: (() => void) | null): void => {
    openCheckResultsRef.current = open;
  }, []);
  const openCheckResults = useCallback((): void => {
    openCheckResultsRef.current?.();
  }, []);
  const retryCheckStateReadRef = useRef<(() => void) | null>(null);
  const setRetryCheckStateRead = useCallback((retry: () => void): void => {
    retryCheckStateReadRef.current = retry;
  }, []);
  const retryCheckStateRead = useCallback((): void => {
    retryCheckStateReadRef.current?.();
  }, []);

  const context = useMemo<LessonLayoutContextValue>(
    () => ({
      isFilesShown,
      chooseFilesShown,
      isBottomPanelShown,
      chooseBottomPanelShown,
      bottomTab,
      chooseBottomTab,
      openBottomPanel,
      environmentControls,
      setEnvironmentControls,
      checkEnvironment,
      setCheckEnvironment,
      openCheckResults,
      setOpenCheckResults,
      checkView,
      setCheckView,
      attachCheckRun,
      setAttachCheckRun,
      retryCheckStateRead,
      setRetryCheckStateRead,
    }),
    [
      isFilesShown,
      chooseFilesShown,
      isBottomPanelShown,
      chooseBottomPanelShown,
      bottomTab,
      chooseBottomTab,
      openBottomPanel,
      environmentControls,
      checkEnvironment,
      openCheckResults,
      setOpenCheckResults,
      checkView,
      attachCheckRun,
      setAttachCheckRun,
      retryCheckStateRead,
      setRetryCheckStateRead,
    ],
  );
  return <LessonLayoutContext value={context}>{children}</LessonLayoutContext>;
}
