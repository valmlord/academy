"use client";

import Link from "next/link";
import {
  type ReactElement,
  type Ref,
  useCallback,
  useEffect,
  useId,
  useReducer,
  useRef,
} from "react";
import { StatusIcon } from "@/components/status-icon";
import { Button } from "@/components/ui/button";
import { collapsibleTriggerClassName } from "@/components/ui/collapsible";
import type { CheckBarView } from "@/lib/check-bar/machine";
import { isRunShown } from "@/lib/check-bar/status-line";
import { detailsLabel } from "@/lib/copy";
import type { AttemptCheckView, CheckView } from "@/lib/progress/check-state";
import { checkRowView, latestKnownResult, type RowMetaItem } from "./check-row-view";
import type { CheckRowsState } from "./check-rows-state";

// The check rows of the checks tab (design/system/README.md "Check row", proto.css `.check-list` and
// `.check-row-*`): check-row-view.ts decides what a row says, this file draws it.
// The attempt history reuses its raw error toggle and its no-run-yet condition.

const MS_PER_SECOND = 1000;

export interface CheckRowsProps {
  view: CheckBarView;
  rows: CheckRowsState;
  /**
   * The quiz step, linked by "Пройти квиз" on the quiz row; without it the row shows no such link.
   */
  quizHref?: string;
}

export function CheckRows({ view, rows, quizHref }: CheckRowsProps): ReactElement | null {
  const isGoing = isRunShown(view);
  useSecondTick(isGoing && view.attemptChecks.some(({ state }) => state === "running"));
  // Not isStateUnreadable: it is false after a session that expired on load, and true after a failed
  // end read (B34), whose rows stay.
  if (view.state === null) return null;
  // Null while no run is followed. A running row meets that only before the bar's machine mounts, so
  // the page's HTML holds no time of the server's clock.
  const now = isGoing ? Date.now() : rows.runStoppedAt;
  return (
    <ul className="flex flex-col rounded-lg border [&>li+li]:border-t">
      {view.state.checks
        .filter((check) => check.isCounted)
        .map((check) => (
          <CheckRow
            key={check.checkId}
            check={check}
            attemptCheck={view.attemptChecks.find(({ checkId }) => checkId === check.checkId)}
            now={now}
            rows={rows}
            quizHref={quizHref}
          />
        ))}
    </ul>
  );
}

/** No run started yet: the attempt history then shows its first empty form. */
export function hasNoRunYet(view: CheckBarView): boolean {
  if (view.state === null) return false;
  // A quiz result is not a run made: from #723 a quiz send keeps the first form until the history's
  // re-read lists its record (progress.md A72-17), and a quiz record never becomes the latest finished
  // attempt (isRunAttempt in summarizeLatestFinished). A result on any other row means a start.
  return (
    view.attemptChecks.length === 0 &&
    view.state.latestFinishedAttempt === null &&
    view.state.checks.every(
      (check) => !check.isCounted || check.kind === "quiz" || check.latestResult === null,
    )
  );
}

interface CheckRowProps {
  check: CheckView;
  attemptCheck: AttemptCheckView | undefined;
  now: number | null;
  rows: CheckRowsState;
  quizHref: string | undefined;
}

function CheckRow({ check, attemptCheck, now, rows, quizHref }: CheckRowProps): ReactElement {
  const { checkId } = check;
  const panelId = useId();
  const rowButtonRef = useRef<HTMLButtonElement>(null);
  const { icon, word, meta, panel } = checkRowView({ check, attemptCheck, now });
  const attemptId = latestKnownResult(check, attemptCheck)?.attemptId;
  const isOpen = rows.openCheckIds.has(checkId);

  // ia.md R2 item 2, done as the check bar's keepFocusInBar, whose comment says why a ref cleanup
  // and why a stable one.
  const keepFocusInRow = useCallback((node: HTMLButtonElement | null) => {
    if (node === null) return;
    return () => {
      if (document.activeElement === node) rowButtonRef.current?.focus();
    };
  }, []);

  return (
    // The notifications read it to find this row's button when its focused element is gone.
    <li data-focus-fallback={`[data-check-row='${checkId}']`}>
      <button
        ref={rowButtonRef}
        type="button"
        data-check-row={checkId}
        aria-expanded={isOpen}
        aria-controls={panelId}
        // Two columns: the title and its status share the second. The status sits at the end of the title's line while
        // the title keeps its 12rem basis beside it, and wraps under the title otherwise. A third `auto` column gave a
        // whole status phrase its full width and broke the title mid-word (#607), and at 320 px left a status word less
        // than it needs (#648). 12rem is above the 188 px this column gets on the practice step at 320 px (a 220 px row
        // less the 20 px icon and one 12 px gap), so there the status always takes its own line. The title still wraps
        // anywhere for a single word wider than the column, such as a file path.
        className="group grid w-full cursor-pointer grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-3 text-left hover:bg-accent hover:text-accent-foreground"
        onClick={() => rows.toggleRow(checkId)}
      >
        <StatusIcon kind={icon} />
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="min-w-0 grow basis-48 font-medium wrap-anywhere">{check.title}</span>
          <span className="text-sm">{word}</span>
        </span>
        {meta.length === 0 ? null : (
          <span className="col-start-2 flex flex-wrap gap-2 text-sm text-muted-foreground">
            {meta.map((item) => (
              <MetaItem key={item.kind} item={item} />
            ))}
          </span>
        )}
      </button>
      <div id={panelId} hidden={!isOpen} className="flex flex-col gap-2 pr-4 pb-4 pl-12">
        {panel.map((item) => {
          switch (item.kind) {
            case "raw-error":
              return (
                <RawError
                  key={item.kind}
                  text={item.text}
                  isExpanded={rows.expandedAttemptIds.get(checkId) === attemptId}
                  onToggle={() => {
                    if (attemptId !== undefined) rows.toggleRawError(checkId, attemptId);
                  }}
                  buttonRef={keepFocusInRow}
                />
              );
            case "grader-message":
              return (
                <pre
                  key={item.kind}
                  className="rounded-md bg-muted px-3 py-2 font-mono text-sm whitespace-pre-wrap text-foreground wrap-anywhere"
                >
                  {item.text}
                </pre>
              );
            case "attempt-counter":
              return (
                <p key={item.kind} className="text-sm text-muted-foreground">
                  {item.text}
                </p>
              );
            case "take-quiz":
              // A step change to the quiz step (frame-and-steps.md "Focus after a step change").
              return quizHref === undefined ? null : (
                <Button key={item.kind} asChild variant="outline" size="sm" className="self-start">
                  <Link href={quizHref}>{item.text}</Link>
                </Button>
              );
            case "closed-note":
            case "sticky-pass-note":
              return (
                <p key={item.kind} className="text-sm">
                  {item.text}
                </p>
              );
          }
        })}
      </div>
    </li>
  );
}

function MetaItem({ item }: { item: RowMetaItem }): ReactElement {
  switch (item.kind) {
    case "running-time":
      return <span className="tabular-nums">{item.text}</span>;
    case "timeout-limit":
      return <span>{item.text}</span>;
    case "last-attempt":
      return (
        <span className="inline-flex min-w-0 items-start gap-1.5 text-foreground group-hover:text-accent-foreground">
          <StatusIcon kind="warning" />
          {item.text}
        </span>
      );
  }
}

export interface RawErrorProps {
  text: string;
  isExpanded: boolean;
  onToggle(): void;
  buttonRef: Ref<HTMLButtonElement>;
}

export function RawError({ text, isExpanded, onToggle, buttonRef }: RawErrorProps): ReactElement {
  const textId = useId();
  return (
    <>
      <Button
        ref={buttonRef}
        type="button"
        variant="ghost"
        size="sm"
        aria-expanded={isExpanded}
        aria-controls={textId}
        className={`self-start ${collapsibleTriggerClassName}`}
        onClick={onToggle}
      >
        {detailsLabel}
      </Button>
      <pre
        id={textId}
        hidden={!isExpanded}
        className="rounded-md bg-muted px-3 py-2 font-mono text-xs whitespace-pre-wrap text-foreground wrap-anywhere"
      >
        {text}
      </pre>
    </>
  );
}

/** Renders the caller again every second, so a running row's time moves. */
function useSecondTick(isTicking: boolean): void {
  const [, tick] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (!isTicking) return;
    const id = setInterval(tick, MS_PER_SECOND);
    return () => clearInterval(id);
  }, [isTicking]);
}
