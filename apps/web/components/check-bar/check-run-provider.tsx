"use client";

import { type ReactElement, type ReactNode, useEffect, useRef, useState } from "react";
import { focusAfterCheckStateRetry } from "@/components/lesson/check-state-error";
import { useLessonLayout } from "@/components/lesson/lesson-layout-context";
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
import { isSessionAlertShown, reportPressSessionExpired } from "@/lib/session-expiry";
import { browserClock } from "@/lib/terminal/machine";
import { SESSION_EXPIRED_EVENT } from "@/lib/terminal/state";
import { type CheckRun, CheckRunContext, focusRunButton } from "./check-run-context";

// The check run of the practice page: one CheckBarMachine per effect run drives it, the line goes
// through the status text gap into the page's one live element, and the parts that show the run
// (the tool strip's button, the output tab's line) read it from CheckRunContext.

// The read ids this tab has rendered a check bar with, a refresh's included. Next reuses a page's
// server render on Back and Forward (its docs, glossary "Client Cache"), so only a restored page
// brings an id back; a reload starts with an empty set. Only effects touch it, so the server render
// never does.
const mountedReadIds = new Set<string>();

const CHECK_STATUS_ID = "check-status";

export interface CheckRunProviderProps {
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
  children: ReactNode;
}

export function CheckRunProvider({
  actions,
  openStream,
  initial,
  readId,
  gapMs,
  reconnectAttempts,
  quizHref,
  refreshPage,
  children,
}: CheckRunProviderProps): ReactElement {
  // The first render's read only: a refresh of the page (such as the lesson text's retry or this
  // bar's own at a run's end) renders a new read, but the machine is the live source after load and
  // is not mounted again.
  const [loaded] = useState(initial);
  const [loadedReadId] = useState(readId);
  const [view, setView] = useState(() => viewBeforeMount(loaded));
  const [line, setLine] = useState<StatusLine>(() => initialStatusLine(loaded));
  const [text, setText] = useState(line.text);
  const machineRef = useRef<CheckBarMachine | null>(null);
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
    environment: layout?.checkEnvironment ?? "starting",
  });

  function runChecks(): void {
    // R1: an aria-disabled button stays focusable and its press does nothing.
    if (display.runChecksReason !== null) return;
    // Kept only for a press the machine took: an ignored one must not overwrite the reading of the
    // pending press.
    const isAlertShown = isSessionAlertShown();
    if (machineRef.current?.start() !== true) return;
    isAlertShownAtStartRef.current = isAlertShown;
    // Only a start opens the output tab: a tab the learner opens during the run stays at its end (AC5).
    layout?.openCheckResults();
  }

  function reconnect(): void {
    machineRef.current?.reconnect();
    // B16: the button goes; focus moves also after a press that did not focus it.
    focusRunButton();
  }

  const run: CheckRun = {
    display,
    text,
    line,
    // Only once the line's own text shows: the gap may still hold an older text the link would follow.
    quizLinkHref: line.summary === "quiz-left" && text === line.text ? quizHref : null,
    runStartedAt: view.runStartedAt,
    runChecks,
    reconnect,
  };
  return (
    <CheckRunContext value={run}>
      {/* Outside the output tab, which Radix empties while another tab is selected. aria-live, not only the role: a
          modal menu or dialog hides every branch of the page but [aria-live] ones (ia.md R2). */}
      <p id={CHECK_STATUS_ID} role="status" aria-live="polite" className="sr-only">
        {text}
      </p>
      {children}
    </CheckRunContext>
  );
}
