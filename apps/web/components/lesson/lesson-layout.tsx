"use client";

import {
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { EnvironmentAttention } from "@/components/environment/status-view";
import { SHOW_PANE_EVENT } from "@/components/region-cycle";
import { ResizableHandle } from "@/components/ui/resizable";
import { viewBeforeMount } from "@/lib/check-bar/initial-view";
import type { CheckBarView } from "@/lib/check-bar/machine";
import type { CheckBarEnvironment } from "@/lib/check-bar/status-line";
import type { CheckStateResult } from "@/lib/check-run/reads";
import { splitHandleLabel, splitHandleTooltip } from "@/lib/copy";
import {
  isLessonPane,
  LessonLayoutContext,
  type LessonLayoutContextValue,
  type ShowPaneOptions,
} from "./lesson-layout-context";
import { LESSON_PANE_IDS, type LessonPane } from "./lesson-panels";
import { clampSplit, type SplitRange, splitRange } from "./split";

// The lesson page with an environment (#106 design 2.2): `.lesson-layout`, a CSS grid whose
// columns and one-pane rules live in the unlayered block of globals.css; a `div` box inside the
// practice step's `main`, or a `main` of its own on the tabbed lesson page. Both panes stay mounted
// at every width, so the terminal session survives the 64rem breakpoint; below it
// `data-active-pane` picks the pane shown. The split is applied as `--split-left` by an effect, so
// the server render and the first client render are the same.

export interface LessonLayoutProps {
  lesson: ReactNode;
  /** The check bar region, after the lesson pane and before the handle (acceptance.md Layout). */
  checks?: ReactNode;
  environment: ReactNode;
  /**
   * The check-state read the check bar is rendered with, the same object: the rows it holds are in
   * the HTML of a page opened on the checks tab. Only the first one counts; after it the bar's
   * views do.
   */
  initialCheckState?: CheckStateResult | null;
  /**
   * The step frame's `main` already holds the layout, so its root is a `div`: one `main` per page,
   * one target for the skip link.
   */
  isInsideStepMain?: boolean;
}

// lesson-environment.md F9.3: the split starts even and is not remembered.
const DEFAULT_SPLIT_PERCENT = 50;
// proto.css `--pane-min`: each pane keeps at least 20rem beside the handle.
const PANE_MIN_REM = 20;
// Until the layout is measured after mount, the separator announces the A8 limits.
const UNMEASURED_RANGE: SplitRange = { min: 25, max: 75 };

/** The same-valued tab inside the switch of the pane `pane` (proto.js: the twin of the tab just used). */
function twinTab(pane: LessonPane): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `[data-pane="${pane}"] .pane-switch [role="tab"][aria-controls="${LESSON_PANE_IDS[pane]}"]`,
  );
}

/**
 * The layout's shared state. Shown panes change synchronously (`flushSync`), so a focus that follows in the same
 * event handler lands in the pane that is now laid out; callers run outside React's commit (event handlers).
 */
export function useLessonLayoutState(
  initialCheckState: CheckStateResult | null = null,
): LessonLayoutContextValue {
  const [activePane, setActivePane] = useState<LessonPane>("lesson");
  const [environmentAttention, setEnvironmentAttention] = useState<EnvironmentAttention | null>(
    null,
  );
  const [checkEnvironment, setCheckEnvironment] = useState<CheckBarEnvironment>("starting");
  const [openCheckResults, setOpenCheckResultsState] = useState<(() => void) | null>(null);
  const [checkView, setCheckView] = useState<CheckBarView | null>(() =>
    initialCheckState === null ? null : viewBeforeMount(initialCheckState),
  );
  const showPane = useCallback((pane: LessonPane, options?: ShowPaneOptions): void => {
    flushSync(() => setActivePane(pane));
    if (options?.focusTwin === true) twinTab(pane)?.focus();
  }, []);
  // Wrapped: useState calls a function it is given as an updater instead of storing it.
  const setOpenCheckResults = useCallback((open: (() => void) | null): void => {
    setOpenCheckResultsState(() => open);
  }, []);
  // A ref, not state: attachCheckRun is a dependency of the effect that creates the terminal, so a
  // new identity would recreate the terminal.
  const attachCheckRunRef = useRef<((attemptId: string) => void) | null>(null);
  const setAttachCheckRun = useCallback((attach: (attemptId: string) => void): void => {
    attachCheckRunRef.current = attach;
  }, []);
  const attachCheckRun = useCallback((attemptId: string): void => {
    attachCheckRunRef.current?.(attemptId);
  }, []);
  // A ref for the same reason: one identity, read at the call.
  const retryCheckStateReadRef = useRef<(() => void) | null>(null);
  const setRetryCheckStateRead = useCallback((retry: () => void): void => {
    retryCheckStateReadRef.current = retry;
  }, []);
  const retryCheckStateRead = useCallback((): void => {
    retryCheckStateReadRef.current?.();
  }, []);
  return useMemo(
    () => ({
      activePane,
      showPane,
      environmentAttention,
      setEnvironmentAttention,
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
      activePane,
      showPane,
      environmentAttention,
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
}

/** The split limits for the layout as it is laid out now: its width, the root font size and the handle. */
function measuredRange(main: HTMLElement): SplitRange {
  const rootFontPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const handle = main.querySelector<HTMLElement>(":scope > .resizable-handle");
  return splitRange(
    main.getBoundingClientRect().width,
    PANE_MIN_REM * rootFontPx,
    handle?.getBoundingClientRect().width ?? 0,
  );
}

/** The pane a `SHOW_PANE_EVENT` names, or null for any detail that names none. */
function shownPaneOf(event: Event): LessonPane | null {
  if (!(event instanceof CustomEvent)) return null;
  const detail: unknown = event.detail;
  if (typeof detail !== "object" || detail === null) return null;
  const pane: unknown = Reflect.get(detail, "pane");
  return isLessonPane(pane) ? pane : null;
}

export function LessonLayout({
  lesson,
  checks,
  environment,
  initialCheckState = null,
  isInsideStepMain = false,
}: LessonLayoutProps): ReactElement {
  const context = useLessonLayoutState(initialCheckState);
  const { activePane, showPane } = context;
  const mainRef = useRef<HTMLElement | null>(null);
  // A callback, because a `div` takes no ref object typed for any HTMLElement; React calls it at
  // the commit, before the effects below read the element.
  const attachRoot = useCallback((root: HTMLElement | null): void => {
    mainRef.current = root;
  }, []);
  const [split, setSplit] = useState(DEFAULT_SPLIT_PERCENT);
  const [range, setRange] = useState<SplitRange>(UNMEASURED_RANGE);

  useEffect(() => {
    mainRef.current?.style.setProperty("--split-left", `${split}%`);
  }, [split]);

  // The region cycle asks for a hidden pane before it focuses into it (design 2.6); the detail is untrusted.
  useEffect(() => {
    const main = mainRef.current;
    if (main === null) return;
    function onShowPane(event: Event): void {
      const pane = shownPaneOf(event);
      if (pane !== null) showPane(pane);
    }
    main.addEventListener(SHOW_PANE_EVENT, onShowPane);
    return () => main.removeEventListener(SHOW_PANE_EVENT, onShowPane);
  }, [showPane]);

  // A window resize changes the limits; a value outside them is clamped, and a clamped value that is no preset
  // makes the next click go to 50 (split.ts nextPreset).
  useEffect(() => {
    const main = mainRef.current;
    if (main === null) return;
    const observer = new ResizeObserver(() => {
      const next = measuredRange(main);
      setRange((current) =>
        current.min === next.min && current.max === next.max ? current : next,
      );
      setSplit((value) => clampSplit(value, next));
    });
    observer.observe(main);
    return () => observer.disconnect();
  }, []);

  const layoutWidth = useCallback(() => mainRef.current?.getBoundingClientRect().width ?? 0, []);

  const parts = (
    <>
      {lesson}
      {checks}
      <ResizableHandle
        value={split}
        range={range}
        onValueChange={setSplit}
        label={splitHandleLabel}
        tooltip={splitHandleTooltip}
        layoutWidth={layoutWidth}
      />
      {environment}
    </>
  );
  return (
    <LessonLayoutContext value={context}>
      {isInsideStepMain ? (
        <div ref={attachRoot} className="lesson-layout" data-active-pane={activePane}>
          {parts}
        </div>
      ) : (
        <main
          ref={attachRoot}
          id="main"
          tabIndex={-1}
          className="lesson-layout"
          data-active-pane={activePane}
        >
          {parts}
        </main>
      )}
    </LessonLayoutContext>
  );
}
