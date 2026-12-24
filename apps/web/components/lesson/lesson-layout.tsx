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
// practice step's `main`, so the page keeps one `main` and one skip-link target. Both panes stay mounted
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
}

// lesson-environment.md F9.3: the split starts even and is not remembered.
const DEFAULT_SPLIT_PERCENT = 50;
// proto.css `--pane-min`: each pane keeps at least 20rem beside the handle.
const PANE_MIN_REM = 20;
// Until the layout is measured after mount, the separator announces the A8 limits.
const UNMEASURED_RANGE: SplitRange = { min: 25, max: 75 };
// The check bar region: check-bar-panel.tsx renders it with this class, and globals.css lays it out by it.
const CHECK_BAR_SELECTOR = ":scope > .check-bar";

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
function measuredRange(root: HTMLElement): SplitRange {
  const rootFontPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const handle = root.querySelector<HTMLElement>(":scope > .resizable-handle");
  return splitRange(
    root.getBoundingClientRect().width,
    PANE_MIN_REM * rootFontPx,
    handle?.getBoundingClientRect().width ?? 0,
  );
}

/**
 * At 30rem of height and less the page scrolls as one document and the root grows with the shown pane (globals.css),
 * so content that grows above the check bar pushes a focused control of the bar down. Browsers do not scroll after a
 * focused element; scroll anchoring kept it in place when the page was scrolled past the top bar and lost it at
 * 640x480 and 900x480 with the page at its top (#447). A control the resize left outside the viewport is scrolled
 * back by the least amount; one still inside it is left alone.
 */
function keepFocusedCheckInView(root: HTMLElement): void {
  const focused = document.activeElement;
  const checkBar = root.querySelector(CHECK_BAR_SELECTOR);
  if (focused === null || checkBar === null || !checkBar.contains(focused)) return;
  const box = focused.getBoundingClientRect();
  if (box.top >= 0 && box.bottom <= window.innerHeight) return;
  focused.scrollIntoView({ block: "nearest" });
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
}: LessonLayoutProps): ReactElement {
  const context = useLessonLayoutState(initialCheckState);
  const { activePane, showPane } = context;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [split, setSplit] = useState(DEFAULT_SPLIT_PERCENT);
  const [range, setRange] = useState<SplitRange>(UNMEASURED_RANGE);

  useEffect(() => {
    rootRef.current?.style.setProperty("--split-left", `${split}%`);
  }, [split]);

  // The region cycle asks for a hidden pane before it focuses into it (design 2.6); the detail is untrusted.
  useEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    function onShowPane(event: Event): void {
      const pane = shownPaneOf(event);
      if (pane !== null) showPane(pane);
    }
    root.addEventListener(SHOW_PANE_EVENT, onShowPane);
    return () => root.removeEventListener(SHOW_PANE_EVENT, onShowPane);
  }, [showPane]);

  // A window resize changes the limits; a value outside them is clamped, and a clamped value that is no preset
  // makes the next click go to 50 (split.ts nextPreset). At 30rem of height and less the root also resizes with the
  // shown pane's content, which can push a focused check control out of view.
  useEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const observer = new ResizeObserver(() => {
      const next = measuredRange(root);
      setRange((current) =>
        current.min === next.min && current.max === next.max ? current : next,
      );
      setSplit((value) => clampSplit(value, next));
      keepFocusedCheckInView(root);
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  const layoutWidth = useCallback(() => rootRef.current?.getBoundingClientRect().width ?? 0, []);

  return (
    <LessonLayoutContext value={context}>
      <div ref={rootRef} className="lesson-layout" data-active-pane={activePane}>
        {lesson}
        {checks}
        <ResizableHandle
          value={split}
          range={range}
          onValueChange={setSplit}
          label={splitHandleLabel}
          tooltip={splitHandleTooltip}
          layoutLength={layoutWidth}
        />
        {environment}
      </div>
    </LessonLayoutContext>
  );
}
