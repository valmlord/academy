"use client";

import Link from "next/link";
import { type ReactElement, useCallback, useEffect, useId, useRef, useState } from "react";
import { focusAfterCheckStateRetry } from "@/components/lesson/check-state-error";
import { useLessonLayout } from "@/components/lesson/lesson-layout-context";
import { LESSON_PANE_IDS } from "@/components/lesson/lesson-panels";
import { Button } from "@/components/ui/button";
import { inlineLinkClassName } from "@/components/ui/link-styles";
import { Spinner } from "@/components/ui/spinner";
import { viewBeforeMount } from "@/lib/check-bar/initial-view";
import { type CheckBarActions, CheckBarMachine } from "@/lib/check-bar/machine";
import type { OpenCheckStream } from "@/lib/check-bar/protocol";
import { CHECK_STATUS_TEXT_SET_EVENT, StatusTextGap } from "@/lib/check-bar/status-gap";
import {
  checkBarDisplay,
  firstReadLine,
  initialStatusLine,
  isNothingToRun,
  type StatusLine,
  sessionExpiredLine,
  shouldRefreshPage,
  statusLineChange,
} from "@/lib/check-bar/status-line";
import type { CheckStateResult } from "@/lib/check-run/reads";
import {
  checkRegionHeading,
  openQuizLabel,
  openResultsLabel,
  reconnectLabel,
  runChecksLabel,
  toEnvironmentLabel,
} from "@/lib/copy";
import { isSessionAlertShown, reportPressSessionExpired } from "@/lib/session-expiry";
import { browserClock } from "@/lib/terminal/machine";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";

// The check bar region (acceptance.md "Layout and breakpoints", "Components"; proto.css
// `.check-bar`): the run, environment, reconnect and results buttons, the status line with its
// spinner and timer, and the R1 reason. One CheckBarMachine per effect run drives it; the line goes
// through the status text gap.

// The read ids this tab has rendered a check bar with, a refresh's included. Next reuses a page's
// server render on Back and Forward (its docs, glossary "Client Cache"), so only a restored page
// brings an id back; a reload starts with an empty set. Only effects touch it, so the server render
// never does.
const mountedReadIds = new Set<string>();

export interface CheckBarPanelProps {
  actions: CheckBarActions;
  openStream: OpenCheckStream;
  /** The check-state read the page was rendered with (page.tsx, on the server). */
  initial: CheckStateResult;
  /** The id the server gave this render of `initial` (check-bar-slot.tsx). */
  readId: string;
  /** `CHECK_STATUS_TEXT_GAP_MS`, read on the server. */
  gapMs: number;
  /** `CHECK_STREAM_RECONNECT_ATTEMPTS`, read on the server. */
  reconnectAttempts: number;
  /** The lesson's quiz step; null when it has none, and then no link to it shows. */
  quizHref: string | null;
  /**
   * Renders the page again from the server once a status may carry a progress change
   * (`shouldRefreshPage`, #735): the rail, and every later Back to a page visited before, then
   * read the server instead of a copy Next kept. Passed in, so the panel needs no app router.
   */
  refreshPage: () => void;
}

export function CheckBarPanel({
  actions,
  openStream,
  initial,
  readId,
  gapMs,
  reconnectAttempts,
  quizHref,
  refreshPage,
}: CheckBarPanelProps): ReactElement {
  // The first render's read only: a refresh of the page (such as the lesson text's retry or this
  // bar's own at a run's end) renders a new read, but the machine is the live source after load and
  // is not mounted again.
  const [loaded] = useState(initial);
  const [loadedReadId] = useState(readId);
  const [view, setView] = useState(() => viewBeforeMount(loaded));
  const [line, setLine] = useState<StatusLine>(() => initialStatusLine(loaded));
  const [text, setText] = useState(line.text);
  const machineRef = useRef<CheckBarMachine | null>(null);
  const runButtonRef = useRef<HTMLButtonElement>(null);
  // Whether the session alert showed at the latest press the machine took, one per press kind: one
  // start and one retry read are pending at most, and each is answered before the next is taken.
  const isAlertShownAtStartRef = useRef(false);
  const isAlertShownAtRetryRef = useRef(false);
  // Decided by the first effect run of this component: React's development remount runs the effect
  // again with the same refs (CB31), which is no restored page.
  const isRestoredRef = useRef<boolean | null>(null);
  const layout = useLessonLayout();
  // Read at the status: the parent's callback can be a new function on every render, and a machine
  // effect depending on it would build a new machine each time (CB58).
  const refreshPageRef = useRef(refreshPage);
  useEffect(() => {
    refreshPageRef.current = refreshPage;
  }, [refreshPage]);
  const headingId = useId();
  const reasonId = useId();

  // One machine per effect run: mount() works once and dispose() is final, so a machine kept
  // across runs would stay dead after React's development mount-unmount-mount. Every callback
  // only sets state, dispatches later, moves focus or refreshes the page, and none calls a machine
  // method.
  useEffect(() => {
    let isActive = true;
    // The machine reports an expiry with no status; the line reads the view published before it.
    let latestView = viewBeforeMount(loaded);
    let heldLine = initialStatusLine(loaded);
    // Set when the expiry put a new summary 3 on the line; the bar expires once per machine.
    let isPressAnsweredByLine = false;
    const gap = new StatusTextGap({
      initialText: heldLine.text,
      gapMs,
      clock: browserClock,
      // Every write counts, the empty first half of a re-announce included: the history waits for the
      // line's newest text, whatever it is. dispatchEvent reports a listener's exception instead of
      // throwing it, so onText still never throws.
      onText: (text) => {
        setText(text);
        window.dispatchEvent(new Event(CHECK_STATUS_TEXT_SET_EVENT));
      },
    });
    const showLine = (next: StatusLine, isReannounce: boolean): void => {
      heldLine = next;
      setLine(next);
      gap.set(next.text, { isReannounce });
    };
    // ia.md R2 "A press answered 401": the report answers the press unless the line did (row B35).
    // A microtask, as the plain event, so it leaves after the machine's callbacks and never after
    // an unmount.
    const answerPress = (isAlertShownAtPress: boolean): void => {
      if (isPressAnsweredByLine) return;
      queueMicrotask(() => {
        if (isActive) reportPressSessionExpired({ isAlertShownAtPress });
      });
    };
    const machine = new CheckBarMachine({
      actions,
      openStream,
      clock: browserClock,
      reconnectAttempts,
      isNothingToRun,
      // The checks tab's retry ends with a focus move found in the page, not in the tab's state:
      // Radix empties the tab's panel while another tab is selected.
      onRetryOutcome: (outcome) => {
        if (outcome === "unauthenticated") answerPress(isAlertShownAtRetryRef.current);
        focusAfterCheckStateRetry(outcome);
      },
      onView: (next) => {
        const firstLine = firstReadLine(latestView, next);
        latestView = next;
        setView(next);
        if (firstLine !== null) showLine(firstLine, false);
      },
      onStatus: (status) => {
        const change = statusLineChange(status);
        showLine(change.line, change.isReannounce);
        // After the line's update, so the end text commits first and never waits for the page's
        // render; the machine calls onStatus only while it is not disposed, so never after unmount.
        if (shouldRefreshPage(status)) refreshPageRef.current();
      },
      onSessionExpired: () => {
        // B35: a followed run's result can no longer be received; with none the line stays.
        const expiredLine = sessionExpiredLine(latestView);
        if (expiredLine !== null) {
          // B35: a new summary 3 answers a pending press instead of the alert's re-set. The same
          // text already held, put there by another cause, does not.
          isPressAnsweredByLine = expiredLine.text !== heldLine.text;
          showLine(expiredLine, false);
        }
        queueMicrotask(() => {
          if (isActive) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
        });
      },
      onStartUnauthenticated: () => answerPress(isAlertShownAtStartRef.current),
    });
    machineRef.current = machine;
    const onVisibilityChange = (): void => {
      if (!document.hidden) machine.becameVisible();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    if (isRestoredRef.current === null) {
      isRestoredRef.current = mountedReadIds.has(loadedReadId);
      mountedReadIds.add(loadedReadId);
    }
    machine.mount(loaded);
    if (isRestoredRef.current) machine.restore();
    return () => {
      isActive = false;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      machineRef.current = null;
      machine.dispose();
      gap.dispose();
    };
  }, [actions, openStream, loaded, loadedReadId, gapMs, reconnectAttempts]);

  // Every read id a refresh renders the bar with: the router cache then holds that render, so a
  // later Back to it is a restored page that needs the #419 read. Declared after the machine
  // effect, so the first mount decides `isRestoredRef` before its own id is added.
  useEffect(() => {
    mountedReadIds.add(readId);
  }, [readId]);

  // ia.md R2 item 3: a bar control removed while it holds focus sends focus to the run button,
  // never to body. React runs a ref's cleanup before it removes the node
  // (commitDeletionEffectsOnFiber, case 5, in react-dom 19.3.1 and in Next's vendored
  // 19.3.0-canary-278794d7, which the app runs; CB25 pins the first only), so the cleanup still
  // sees the focus and needs no blur event. Stable: a new callback would run the cleanup on every
  // render, moving focus to the run button and back, since React refocuses an element still in
  // the page after a commit (CB27).
  const keepFocusInBar = useCallback((node: HTMLElement | null) => {
    if (node === null) return;
    return () => {
      if (document.activeElement === node) runButtonRef.current?.focus();
    };
  }, []);

  // The checks tab reads the run from this view through the layout (#409): the bar and the tab
  // share one check-state read and one machine.
  const setCheckView = layout?.setCheckView;
  useEffect(() => {
    setCheckView?.(view);
  }, [view, setCheckView]);

  // F11 (B7): the environment panel hands over the run that refused a restart or a reset; the
  // checks tab's retry asks for a read (B28). The ref is read at the call, so the call
  // reaches the machine mounted then, and none after an unmount.
  const setAttachCheckRun = layout?.setAttachCheckRun;
  const setRetryCheckStateRead = layout?.setRetryCheckStateRead;
  useEffect(() => {
    setAttachCheckRun?.((attemptId) => machineRef.current?.attach(attemptId));
    setRetryCheckStateRead?.(() => {
      // Read at the press, before the machine publishes anything it causes.
      const isAlertShown = isSessionAlertShown();
      if (machineRef.current?.retryRead() === true) isAlertShownAtRetryRef.current = isAlertShown;
    });
  }, [setAttachCheckRun, setRetryCheckStateRead]);

  const display = checkBarDisplay({
    view,
    line,
    environment: layout?.checkEnvironment ?? "starting",
  });
  const reason = display.runChecksReason;
  const openCheckResults = layout?.openCheckResults ?? null;
  // Only once the line's own text shows: the gap may still hold an older text the link would follow.
  const quizLinkHref = line.summary === "quiz-left" && text === line.text ? quizHref : null;

  function runChecks(): void {
    // R1: an aria-disabled button stays focusable and its press does nothing.
    if (reason !== null) return;
    // Kept only for a press the machine took: an ignored one must not overwrite the reading of the
    // pending press.
    const isAlertShown = isSessionAlertShown();
    if (machineRef.current?.start() === true) isAlertShownAtStartRef.current = isAlertShown;
  }

  function reconnect(): void {
    machineRef.current?.reconnect();
    // B16: the button goes; focus moves also after a press that did not focus it.
    runButtonRef.current?.focus();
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
      // The notifications read it to find the run button when a focused control of the bar is gone.
      data-focus-fallback="[data-run-checks]"
      aria-labelledby={headingId}
      // Only `check-bar` and the text size: the layout's unlayered rule sets the box (globals.css).
      className="check-bar text-sm"
    >
      <h2 id={headingId} className="sr-only">
        {checkRegionHeading}
      </h2>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          ref={runButtonRef}
          type="button"
          data-run-checks
          aria-disabled={reason === null ? undefined : true}
          aria-describedby={reason === null ? undefined : reasonId}
          onClick={runChecks}
        >
          {runChecksLabel}
        </Button>
        {display.isToEnvironmentShown ? (
          <Button ref={keepFocusInBar} type="button" variant="outline" onClick={toEnvironment}>
            {toEnvironmentLabel}
          </Button>
        ) : null}
        {display.isReconnectShown ? (
          <Button ref={keepFocusInBar} type="button" variant="outline" onClick={reconnect}>
            {reconnectLabel}
          </Button>
        ) : null}
        {display.isOpenResultsShown && openCheckResults !== null ? (
          <Button ref={keepFocusInBar} type="button" variant="ghost" onClick={openCheckResults}>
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
        <span>
          <span role="status" aria-live="polite">
            {text}
          </span>
          {/* Outside the live region with its full stop, so the line is announced without the link. */}
          {quizLinkHref === null ? null : (
            <>
              {". "}
              <Link ref={keepFocusInBar} href={quizLinkHref} className={inlineLinkClassName}>
                {openQuizLabel}
              </Link>
            </>
          )}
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
