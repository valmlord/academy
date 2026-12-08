"use client";

import { type ReactElement, useEffect, useId, useRef, useState } from "react";
import { useLessonLayout } from "@/components/lesson/lesson-layout-context";
import { LESSON_PANE_IDS } from "@/components/lesson/lesson-panels";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { type CheckBarActions, CheckBarMachine, type CheckBarView } from "@/lib/check-bar/machine";
import type { OpenCheckStream } from "@/lib/check-bar/protocol";
import { StatusTextGap } from "@/lib/check-bar/status-gap";
import {
  checkBarDisplay,
  initialStatusLine,
  isNothingToRun,
  type StatusLine,
  sessionExpiredLine,
  statusLineChange,
} from "@/lib/check-bar/status-line";
import type { CheckStateResult } from "@/lib/check-run/reads";
import {
  checkRegionHeading,
  openResultsLabel,
  runChecksLabel,
  toEnvironmentLabel,
} from "@/lib/copy";
import { browserClock } from "@/lib/terminal/machine";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";

// The check bar region (acceptance.md "Layout and breakpoints", "Components"; proto.css
// `.check-bar`): the run, environment and results buttons, the status line with its spinner and
// timer, and the R1 reason. One CheckBarMachine per effect run drives it; the line goes through
// the status text gap.

export interface CheckBarPanelProps {
  actions: CheckBarActions;
  openStream: OpenCheckStream;
  /** The check-state read the page was rendered with (page.tsx, on the server). */
  initial: CheckStateResult;
  /** `CHECK_STATUS_TEXT_GAP_MS`, read on the server. */
  gapMs: number;
  /** `CHECK_STREAM_RECONNECT_ATTEMPTS`, read on the server. */
  reconnectAttempts: number;
}

/** What the page shows before the machine mounts: the server render and the first client render. */
function viewBeforeMount(initial: CheckStateResult): CheckBarView {
  return {
    phase: "idle",
    attemptId: null,
    runStartedAt: null,
    state: initial.kind === "state" ? initial.state : null,
    attemptChecks: [],
    isStateUnreadable: initial.kind === "failed",
  };
}

export function CheckBarPanel({
  actions,
  openStream,
  initial,
  gapMs,
  reconnectAttempts,
}: CheckBarPanelProps): ReactElement {
  // The first render's read only: a refresh of the page (the lesson text's retry) renders a
  // new read, but the machine is the live source after load and is not mounted again.
  const [loaded] = useState(initial);
  const [view, setView] = useState(() => viewBeforeMount(loaded));
  const [line, setLine] = useState<StatusLine>(() => initialStatusLine(loaded));
  const [text, setText] = useState(line.text);
  const machineRef = useRef<CheckBarMachine | null>(null);
  const layout = useLessonLayout();
  const headingId = useId();
  const reasonId = useId();

  // One machine per effect run: mount() works once and dispose() is final, so a machine kept
  // across runs would stay dead after React's development mount-unmount-mount. Every callback
  // only sets state or dispatches later, so none calls a machine method synchronously.
  useEffect(() => {
    let isActive = true;
    // The machine reports an expiry with no status; the line reads the view published before it.
    let latestView = viewBeforeMount(loaded);
    const gap = new StatusTextGap({
      initialText: initialStatusLine(loaded).text,
      gapMs,
      clock: browserClock,
      onText: setText,
    });
    const machine = new CheckBarMachine({
      actions,
      openStream,
      clock: browserClock,
      reconnectAttempts,
      isNothingToRun,
      onView: (next) => {
        latestView = next;
        setView(next);
      },
      onStatus: (status) => {
        const change = statusLineChange(status);
        if (change === null) return;
        setLine(change.line);
        gap.set(change.line.text, { isReannounce: change.isReannounce });
      },
      onSessionExpired: () => {
        // B35: a followed run's result can no longer be received; with none the line stays.
        const expiredLine = sessionExpiredLine(latestView);
        if (expiredLine !== null) {
          setLine(expiredLine);
          gap.set(expiredLine.text, { isReannounce: false });
        }
        queueMicrotask(() => {
          if (isActive) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
        });
      },
    });
    machineRef.current = machine;
    machine.mount(loaded);
    return () => {
      isActive = false;
      machineRef.current = null;
      machine.dispose();
      gap.dispose();
    };
  }, [actions, openStream, loaded, gapMs, reconnectAttempts]);

  // The checks tab reads the run from this view through the layout (#409): the bar and the tab
  // share one check-state read and one machine.
  const setCheckView = layout?.setCheckView;
  useEffect(() => {
    setCheckView?.(view);
  }, [view, setCheckView]);

  const display = checkBarDisplay({
    view,
    line,
    environment: layout?.checkEnvironment ?? "starting",
  });
  const reason = display.runChecksReason;
  const openCheckResults = layout?.openCheckResults ?? null;

  function runChecks(): void {
    // R1: an aria-disabled button stays focusable and its press does nothing.
    if (reason !== null) return;
    machineRef.current?.start();
  }

  function toEnvironment(): void {
    layout?.showPane("environment");
    document
      .querySelector<HTMLElement>(`#${LESSON_PANE_IDS.environment} [data-status-action]`)
      ?.focus();
  }

  return (
    <section
      data-region
      aria-labelledby={headingId}
      // Only `check-bar` and the text size: the layout's unlayered rule sets the box (globals.css).
      className="check-bar text-sm"
    >
      <h2 id={headingId} className="sr-only">
        {checkRegionHeading}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          aria-disabled={reason === null ? undefined : true}
          aria-describedby={reason === null ? undefined : reasonId}
          onClick={runChecks}
        >
          {runChecksLabel}
        </Button>
        {display.isToEnvironmentShown ? (
          <Button type="button" variant="outline" onClick={toEnvironment}>
            {toEnvironmentLabel}
          </Button>
        ) : null}
        {display.isOpenResultsShown && openCheckResults !== null ? (
          <Button type="button" variant="ghost" onClick={openCheckResults}>
            {openResultsLabel}
          </Button>
        ) : null}
      </div>
      {/* min-w-min: a status that cannot sit beside the controls at 320 px wraps to its own line
          (proto.css `.check-bar-status`, AC1). */}
      <div className="flex min-w-min flex-[1_1_10rem] items-center gap-2">
        {display.isSpinnerShown ? (
          // Not a second `status`: ui/spinner.tsx defaults to role="status".
          <Spinner role={undefined} aria-label={undefined} aria-hidden />
        ) : null}
        {/* aria-live, not only the role: a modal menu or dialog hides every branch of the page but
            [aria-live] ones (ia.md R2). */}
        <span role="status" aria-live="polite">
          {text}
        </span>
        {display.isTimerShown && view.runStartedAt !== null ? (
          <RunTimer startedAt={view.runStartedAt.getTime()} />
        ) : null}
      </div>
      {reason === null ? null : (
        <p id={reasonId} className="basis-full text-muted-foreground">
          {reason}
        </p>
      )}
    </section>
  );
}

/** The timer ticks once a second and shows whole seconds as M:SS. */
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

/**
 * M:SS since the run's start on the server (checks.md "Containers and order"), against this
 * browser's clock; a clock behind the server's shows 0:00, not a negative time.
 */
function RunTimer({ startedAt }: { startedAt: number }): ReactElement {
  const [seconds, setSeconds] = useState(() => elapsedSeconds(startedAt));
  useEffect(() => {
    setSeconds(elapsedSeconds(startedAt));
    const id = setInterval(() => setSeconds(elapsedSeconds(startedAt)), MS_PER_SECOND);
    return () => clearInterval(id);
  }, [startedAt]);
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  const rest = String(seconds % SECONDS_PER_MINUTE).padStart(2, "0");
  return (
    <span role="timer" className="text-muted-foreground tabular-nums">
      {`${minutes}:${rest}`}
    </span>
  );
}

function elapsedSeconds(startedAt: number): number {
  return Math.max(0, Math.floor((Date.now() - startedAt) / MS_PER_SECOND));
}
