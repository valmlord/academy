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
import { useCheckRowsState } from "@/components/check-bar/check-rows-state";
import { srOnlyInlineClassName } from "@/components/lesson-steps/nav-list-styles";
import { StatusIcon } from "@/components/status-icon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isRunShown } from "@/lib/check-bar/status-line";
import { checksRunningTabSuffix, checksTabLabel, lessonTabsLabel, taskTabLabel } from "@/lib/copy";
import { ChecksPanel } from "./checks-panel";
import { useLessonLayout } from "./lesson-layout-context";
import { LESSON_PANEL_IDS, LESSON_TRIGGER_IDS, type LessonTab, lessonTabOf } from "./lesson-panels";

export interface LessonTabsProps {
  initialTab: LessonTab;
  task: ReactNode;
  /** Only a lesson with an environment and a counted check has the checks tab (AC2, AC103). */
  hasChecksTab: boolean;
  /** The quiz step, which "Пройти квиз" in Проверки opens; null on a lesson with no quiz. */
  quizHref: string | null;
}

// design/pages/lesson F2.4, AC4, AC17: the tab comes from `?tab=` on arrival, and each selection replaces
// `?tab=` with history.replaceState (no new history entry), keeping the other parameters and the hash.
// Radix Tabs gives the roving tabindex, arrows, Home, End and automatic activation.
export function LessonTabs({
  initialTab,
  task,
  hasChecksTab,
  quizHref,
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
  const checksHeading = usePendingHeadingFocus();

  // AC7, AC18, B25: the check bar's results button shows the lesson pane first (one-pane mode),
  // selects the checks tab, writes `?tab=checks` and focuses the tab's heading. The bar draws the
  // button only while this is set, so a lesson without the tab never shows it.
  useEffect(() => {
    if (!hasChecksTab || showPane === undefined || setOpenCheckResults === undefined) return;
    setOpenCheckResults(() => {
      showPane("lesson");
      writeTabParam("checks");
      if (!checksHeading.focusNow()) setTab("checks");
    });
    return () => setOpenCheckResults(null);
  }, [hasChecksTab, showPane, setOpenCheckResults, checksHeading]);

  function select(value: string): void {
    const selected = lessonTabOf(value);
    if (selected === undefined) return;
    setTab(selected);
    writeTabParam(selected);
  }

  return (
    <Tabs value={tab} onValueChange={select} activationMode="automatic">
      <TabsList variant="line" aria-label={lessonTabsLabel}>
        <TabTrigger value="task">{taskTabLabel}</TabTrigger>
        {hasChecksTab ? (
          <TabTrigger value="checks">
            {isRunGoing ? (
              // #464: the trigger is an inline-flex box, so each direct child is a blockified flex item,
              // and Chromium puts a space between block siblings in the name, before the hidden comma. The
              // label and the hidden words share one inline span, so the name joins them with no space;
              // the icon stays outside it, so the trigger's `gap-2` still separates it from the label.
              <>
                <span>
                  {checksTabLabel}
                  <span className={srOnlyInlineClassName}>{checksRunningTabSuffix}</span>
                </span>
                <StatusIcon kind="running" />
              </>
            ) : (
              checksTabLabel
            )}
          </TabTrigger>
        ) : null}
      </TabsList>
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
          <ChecksPanel
            headingRef={checksHeading.attach}
            view={checkView}
            rows={checkRows}
            quizHref={quizHref ?? undefined}
          />
        </TabsContent>
      ) : null}
    </Tabs>
  );
}

function TabTrigger({ value, children }: { value: LessonTab; children: ReactNode }): ReactElement {
  return (
    <TabsTrigger
      variant="line"
      value={value}
      id={LESSON_TRIGGER_IDS[value]}
      aria-controls={LESSON_PANEL_IDS[value]}
    >
      {children}
    </TabsTrigger>
  );
}

interface PendingHeadingFocus {
  attach(heading: HTMLHeadingElement | null): void;
  /** Focuses the heading when it is mounted, else leaves the focus pending; says which. */
  focusNow(): boolean;
}

// Radix renders an inactive panel empty, so a tab's heading exists only once its tab is selected: a
// focus asked for before that is taken by the heading when it mounts.
function usePendingHeadingFocus(): PendingHeadingFocus {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const isPendingRef = useRef(false);
  const attach = useCallback((heading: HTMLHeadingElement | null): void => {
    headingRef.current = heading;
    if (heading === null || !isPendingRef.current) return;
    isPendingRef.current = false;
    heading.focus();
  }, []);
  const focusNow = useCallback((): boolean => {
    const heading = headingRef.current;
    if (heading !== null) {
      heading.focus();
      return true;
    }
    isPendingRef.current = true;
    return false;
  }, []);
  return useMemo(() => ({ attach, focusNow }), [attach, focusNow]);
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
