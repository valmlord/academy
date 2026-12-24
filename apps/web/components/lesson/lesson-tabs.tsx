"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { type ReactElement, type ReactNode, useEffect, useState } from "react";
import { useCheckRowsState } from "@/components/check-bar/check-rows-state";
import { srOnlyInlineClassName } from "@/components/lesson-steps/nav-list-styles";
import { StatusIcon } from "@/components/status-icon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { isRunShown } from "@/lib/check-bar/status-line";
import type { HistoryResult } from "@/lib/check-run/reads";
import { checksRunningTabSuffix, checksTabLabel, lessonTabsLabel, taskTabLabel } from "@/lib/copy";
import { STATUS_TEXT_GAP_MS } from "@/lib/workspace/env";
import {
  type AttemptDeepLinkTarget,
  attemptDeepLinkTarget,
  HISTORY_HEADING_ID,
  historyAttemptElementId,
  historyStatusOf,
} from "./attempt-history-view";
import { CHECK_STATE_ERROR_TITLE_ID } from "./check-state-error";
import { ChecksPanel } from "./checks-panel";
import { useLessonLayout } from "./lesson-layout-context";
import {
  LESSON_PANEL_IDS,
  LESSON_TRIGGER_IDS,
  type LessonTab,
  lessonTabOf,
  practiceTabOf,
} from "./lesson-panels";
import { useAttemptHistory } from "./use-attempt-history";

export interface LessonTabsProps {
  initialTab: LessonTab;
  task: ReactNode;
  /** Only a lesson with an environment and a counted check has the checks tab (AC2, AC103). */
  hasChecksTab: boolean;
  /** The page's history read on load; absent or null: no history is shown. */
  initialHistory?: HistoryResult | null;
  /** Reads the history again; absent on a page that shows none. */
  readHistory?: () => Promise<HistoryResult>;
  /** `CHECK_STATUS_TEXT_GAP_MS`, read on the server; absent: the setting's fallback. */
  statusTextGapMs?: number;
}

// design/pages/lesson F2.4, AC4, AC17: the first tab comes from the URL's `?tab=` (the page's `initialTab` when the
// router gives none), so a Back or Forward that restores a stored page shows the tab its entry names (ia.md NV3).
// Only the first render reads it: a Back or Forward from another page mounts the step anew, which needs
// `cacheComponents` off (next-config.test.ts), and a Back or Forward within the page keeps the tab shown and
// writes it onto the entry it reaches (NV5, useShownTabOnInPageTraversal). Each selection replaces
// `?tab=` with history.replaceState (no new history entry), keeping the other parameters and the hash.
// Radix Tabs gives the roving tabindex, arrows, Home, End and automatic activation.
export function LessonTabs({
  initialTab,
  task,
  hasChecksTab,
  initialHistory = null,
  readHistory,
  statusTextGapMs = STATUS_TEXT_GAP_MS.fallback,
}: LessonTabsProps): ReactElement {
  // Both hooks return null outside a router (the unit tests), though Next types them as non-null.
  const searchParams: URLSearchParams | null = useSearchParams();
  const pathname: string | null = usePathname();
  const [tab, setTab] = useState<LessonTab>(() =>
    tabOnMount(searchParams, initialTab, hasChecksTab),
  );
  // Attempt deep link rows 1-6 (design/pages/lesson Interactions, AC63, AC113): an `attempt` given
  // once moves focus. Row 6 goes to the check-state error's h3, which exists only while the checks
  // tab is shown and ChecksPanel draws that error, so the effect looks it up first. Rows 1-5 are
  // decided here, from the page's history read and the first check view, and only when the tab
  // shown on mount is the checks tab (ia.md Navigation model): their open attempt would outlive the
  // mount, so the condition is explicit. Read at mount, like the tab: a tab selection
  // rewrites the URL (writeTabParam), which can give new search params, and no later render repeats the move. A
  // Back or Forward from another page mounts the step anew, an arrival on which ia.md NV6 lets the deep link move
  // focus.
  const [attemptOnMount] = useState(() => singleAttempt(searchParams));
  const layout = useLessonLayout();
  const setOpenCheckResults = layout?.setOpenCheckResults;
  const checkView = layout?.checkView ?? null;
  const [deepLinkTarget] = useState(() =>
    attemptDeepLinkTarget({
      attempt: attemptOnMount,
      isChecksTabOnMount: tab === "checks",
      history: historyStatusOf(initialHistory),
      runningAttemptId: checkView?.state?.runningAttemptId ?? null,
    }),
  );
  const history = useAttemptHistory({
    initial: initialHistory,
    read: readHistory ?? null,
    checkView,
    initialOpenAttemptId:
      deepLinkTarget.kind === "attempt-button" ? deepLinkTarget.attemptId : null,
    statusTextGapMs,
  });
  // AC6: exactly while the page shows the run going, the trigger gains the running icon and
  // words that are read, not shown; the icon is `aria-hidden`, so only the words join the name.
  const isRunGoing = checkView !== null && isRunShown(checkView);
  const checkRows = useCheckRowsState(checkView);
  useShownTabOnInPageTraversal(tab, pathname, hasChecksTab);

  // The start of a run selects the output tab and writes `?tab=checks`; focus stays on the run button (A764-8).
  useEffect(() => {
    if (!hasChecksTab || setOpenCheckResults === undefined) return;
    setOpenCheckResults(() => {
      writeTabParam("checks", pathname);
      setTab("checks");
    });
    return () => setOpenCheckResults(null);
  }, [hasChecksTab, setOpenCheckResults, pathname]);

  useEffect(() => {
    if (attemptOnMount === null) return;
    const stateError = document.getElementById(CHECK_STATE_ERROR_TITLE_ID);
    if (stateError !== null) {
      stateError.focus();
      return;
    }
    const targetId = deepLinkElementId(deepLinkTarget);
    if (targetId !== null) document.getElementById(targetId)?.focus();
  }, [attemptOnMount, deepLinkTarget]);

  function select(value: string): void {
    const selected = lessonTabOf(value);
    if (selected === undefined) return;
    setTab(selected);
    writeTabParam(selected, pathname);
  }

  return (
    <Tabs value={tab} onValueChange={select} activationMode="automatic" className="min-h-0 flex-1">
      <TabsList variant="strip" aria-label={lessonTabsLabel}>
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
        className="workspace-panel"
      >
        {task}
      </TabsContent>
      {hasChecksTab ? (
        <TabsContent
          value="checks"
          id={LESSON_PANEL_IDS.checks}
          aria-labelledby={LESSON_TRIGGER_IDS.checks}
          className="workspace-panel"
        >
          <ChecksPanel view={checkView} rows={checkRows} history={history} />
        </TabsContent>
      ) : null}
    </Tabs>
  );
}

function TabTrigger({ value, children }: { value: LessonTab; children: ReactNode }): ReactElement {
  return (
    <TabsTrigger
      variant="strip"
      value={value}
      id={LESSON_TRIGGER_IDS[value]}
      aria-controls={LESSON_PANEL_IDS[value]}
    >
      {children}
    </TabsTrigger>
  );
}

/** The `attempt` value when the URL gives exactly one; null without a router. */
function singleAttempt(searchParams: URLSearchParams | null): string | null {
  const values = searchParams?.getAll("attempt") ?? [];
  return values.length === 1 ? (values[0] ?? null) : null;
}

function deepLinkElementId(target: AttemptDeepLinkTarget): string | null {
  switch (target.kind) {
    case "none":
      return null;
    case "history-heading":
      return HISTORY_HEADING_ID;
    case "attempt-button":
    case "plain-item":
      return historyAttemptElementId(target.attemptId);
  }
}

/**
 * The tab shown on mount, by the server page's rule: a `tab` given once, else none. With no router search
 * params, the page's `initialTab`.
 */
function tabOnMount(
  searchParams: URLSearchParams | null,
  initialTab: LessonTab,
  hasChecksTab: boolean,
): LessonTab {
  if (searchParams === null) return initialTab;
  const tabValues = searchParams.getAll("tab");
  const singleTabValue = tabValues.length === 1 ? (tabValues[0] ?? null) : null;
  return practiceTabOf(singleTabValue, hasChecksTab);
}

/**
 * Replaces `?tab=` (AC17, AC18), keeping the other parameters and the hash. Writes nothing while the URL names
 * another page than `renderedPathname`, the one rendered (a Back or Forward that has not shown its page, ia.md NV9).
 */
function writeTabParam(tab: LessonTab, renderedPathname: string | null): void {
  if (renderedPathname !== null && window.location.pathname !== renderedPathname) return;
  const url = new URL(window.location.href);
  url.searchParams.set("tab", tab);
  // State null on purpose: Next's patched replaceState treats a state carrying its own `__NA`
  // marker as an internal call and skips syncing useSearchParams, which the sign-in-again link
  // reads (AC17).
  window.history.replaceState(null, "", url);
}

// ia.md NV5: a Back or Forward that stays on this page (the skip link's entry, a tab selected since) keeps the tab
// shown, and the entry it reaches gets that tab's `?tab=`, so a reload and the sign-in-again link reopen it. The
// listener writes before the next frame, through writeTabParam, whose path check leaves an entry of another page
// alone (NV9). Only `tab` is written; the entry keeps its other parameters.
function useShownTabOnInPageTraversal(
  tab: LessonTab,
  pathname: string | null,
  hasChecksTab: boolean,
): void {
  useEffect(() => {
    function onPopState(): void {
      const entryTab = tabOnMount(new URLSearchParams(window.location.search), tab, hasChecksTab);
      if (entryTab === tab) return;
      writeTabParam(tab, pathname);
    }
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [tab, pathname, hasChecksTab]);
}
