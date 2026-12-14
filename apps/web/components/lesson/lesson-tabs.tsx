"use client";

import { type ReactElement, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useCheckRowsState } from "@/components/check-bar/check-rows-state";
import { StatusIcon } from "@/components/status-icon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isRunShown } from "@/lib/check-bar/status-line";
import {
  checksRunningTabSuffix,
  checksTabLabel,
  lessonTabsLabel,
  taskTabLabel,
  theoryTabLabel,
} from "@/lib/copy";
import { ChecksPanel } from "./checks-panel";
import { useLessonLayout } from "./lesson-layout-context";
import { LESSON_PANEL_IDS, LESSON_TRIGGER_IDS, type LessonTab, lessonTabOf } from "./lesson-panels";

export interface LessonTabsProps {
  initialTab: LessonTab;
  theory: ReactNode;
  task: ReactNode;
  /** Only a lesson with an environment and a counted check has the checks tab (AC2, AC103). */
  hasChecksTab: boolean;
}

// design/pages/lesson F2.4, AC4, AC17: the tab comes from `?tab=` on arrival, and each selection replaces
// `?tab=` with history.replaceState (no new history entry), keeping the other parameters and the hash.
// Radix Tabs gives the roving tabindex, arrows, Home, End and automatic activation.
export function LessonTabs({
  initialTab,
  theory,
  task,
  hasChecksTab,
}: LessonTabsProps): ReactElement {
  const [tab, setTab] = useState<LessonTab>(initialTab);
  const layout = useLessonLayout();
  const showPane = layout?.showPane;
  const setOpenCheckResults = layout?.setOpenCheckResults;
  const checkView = layout?.checkView ?? null;
  // AC6: exactly while the check bar shows the run going, the trigger gains the running icon and
  // words that are read, not shown; the icon is `aria-hidden`, so only the words join the name.
  const isRunGoing = checkView !== null && isRunShown(checkView);
  const checkRows = useCheckRowsState(checkView);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const isHeadingFocusPendingRef = useRef(false);

  // Radix renders an inactive panel empty, so the checks heading exists only once its tab is
  // selected: a focus asked for before that is taken by the heading when it mounts.
  const attachHeading = useCallback((heading: HTMLHeadingElement | null): void => {
    headingRef.current = heading;
    if (heading === null || !isHeadingFocusPendingRef.current) return;
    isHeadingFocusPendingRef.current = false;
    heading.focus();
  }, []);

  // AC7, AC18, B25: the check bar's results button shows the lesson pane first (one-pane mode),
  // selects the checks tab, writes `?tab=checks` and focuses the tab's heading. The bar draws the
  // button only while this is set, so a lesson without the tab never shows it.
  useEffect(() => {
    if (!hasChecksTab || showPane === undefined || setOpenCheckResults === undefined) return;
    setOpenCheckResults(() => {
      showPane("lesson");
      writeTabParam("checks");
      const heading = headingRef.current;
      if (heading !== null) {
        heading.focus();
        return;
      }
      isHeadingFocusPendingRef.current = true;
      setTab("checks");
    });
    return () => setOpenCheckResults(null);
  }, [hasChecksTab, showPane, setOpenCheckResults]);

  function select(value: string): void {
    const selected = lessonTabOf(value);
    if (selected === undefined) return;
    setTab(selected);
    writeTabParam(selected);
  }

  return (
    <Tabs value={tab} onValueChange={select} activationMode="automatic">
      <TabsList aria-label={lessonTabsLabel}>
        <TabTrigger value="theory">{theoryTabLabel}</TabTrigger>
        <TabTrigger value="task">{taskTabLabel}</TabTrigger>
        {hasChecksTab ? (
          <TabTrigger value="checks">
            {checksTabLabel}
            {isRunGoing ? (
              <>
                <StatusIcon kind="running" />
                <span className="sr-only">{checksRunningTabSuffix}</span>
              </>
            ) : null}
          </TabTrigger>
        ) : null}
      </TabsList>
      <TabsContent
        value="theory"
        id={LESSON_PANEL_IDS.theory}
        aria-labelledby={LESSON_TRIGGER_IDS.theory}
      >
        {theory}
      </TabsContent>
      <TabsContent
        value="task"
        id={LESSON_PANEL_IDS.task}
        aria-labelledby={LESSON_TRIGGER_IDS.task}
      >
        {task}
      </TabsContent>
      {hasChecksTab ? (
        <TabsContent
          value="checks"
          id={LESSON_PANEL_IDS.checks}
          aria-labelledby={LESSON_TRIGGER_IDS.checks}
        >
          <ChecksPanel headingRef={attachHeading} view={checkView} rows={checkRows} />
        </TabsContent>
      ) : null}
    </Tabs>
  );
}

function TabTrigger({ value, children }: { value: LessonTab; children: ReactNode }): ReactElement {
  return (
    <TabsTrigger
      value={value}
      id={LESSON_TRIGGER_IDS[value]}
      aria-controls={LESSON_PANEL_IDS[value]}
    >
      {children}
    </TabsTrigger>
  );
}

/** Replaces `?tab=` (AC17, AC18), keeping the other parameters and the hash. */
function writeTabParam(tab: LessonTab): void {
  const url = new URL(window.location.href);
  url.searchParams.set("tab", tab);
  // State null on purpose: Next's patched replaceState treats a state carrying its own `__NA`
  // marker as an internal call and skips syncing useSearchParams, which the sign-in-again link
  // reads (AC17).
  window.history.replaceState(null, "", url);
}
