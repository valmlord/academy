"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CHECK_STATUS_TEXT_SET_EVENT } from "@/lib/check-bar/status-gap";
import { historyErrorHeading } from "@/lib/copy";
import { browserClock } from "@/lib/terminal/machine";

// The one write of the attempt history's status container (ia.md R2 and FU15, lesson acceptance AC65):
// historyErrorHeading, once per page view, when a background re-read fails on an empty list while the
// checks panel is shown. It waits for the container's minimum age and for a gap after the check bar's
// last text, and drops the write if the panel stops being shown meanwhile.

/**
 * ia.md FU15's recommended answer: the quiz's QUIZ_LOAD_STATUS_MIN_AGE_MS, React Aria's live announcer
 * delay for Safari (ia.md R2). The app has no quiz constant to share, so the history defines its own.
 */
export const HISTORY_STATUS_MIN_AGE_MS = 100;

export interface HistoryStatusText {
  /** The container's text: "" until the one write, and again after a clear or a detach. */
  text: string;
  /** The container's ref callback. */
  attachContainer(node: HTMLDivElement | null): void;
  /** A background re-read failed on an empty list; writes at most once per page view. */
  announce(): void;
  /** Empties the text and drops a waiting write: the history's retry loaded (AC65). */
  clear(): void;
}

function isHidden(container: HTMLElement): boolean {
  // One-pane mode showing the environment pane hides the lesson pane and every descendant (globals.css).
  return getComputedStyle(container).visibility === "hidden";
}

export function useHistoryStatusText(gapMs: number): HistoryStatusText {
  const [text, setText] = useState("");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mountedAtRef = useRef(0);
  const lastLineSetAtRef = useRef<number | null>(null);
  const hasAnnouncedRef = useRef(false);
  const cancelWriteRef = useRef<(() => void) | null>(null);
  const gapMsRef = useRef(gapMs);

  useEffect(() => {
    gapMsRef.current = gapMs;
  }, [gapMs]);

  useEffect(() => {
    const onLineSet = (): void => {
      lastLineSetAtRef.current = browserClock.now();
    };
    window.addEventListener(CHECK_STATUS_TEXT_SET_EVENT, onLineSet);
    return () => window.removeEventListener(CHECK_STATUS_TEXT_SET_EVENT, onLineSet);
  }, []);

  const cancelWrite = useCallback((): void => {
    cancelWriteRef.current?.();
    cancelWriteRef.current = null;
  }, []);

  // Stable: React calls a ref callback whose identity changed with null and then the node on every
  // render, which would reset the mount time, cancel a waiting write and empty the text.
  const attachContainer = useCallback(
    (node: HTMLDivElement | null): void => {
      if (node !== null) {
        containerRef.current = node;
        mountedAtRef.current = browserClock.now();
        return;
      }
      // The container left (Radix unmounted the panel, or the tabs unmounted): a waiting write is
      // dropped for good, and the text never comes back with a later mount.
      cancelWrite();
      containerRef.current = null;
      setText("");
    },
    [cancelWrite],
  );

  const announce = useCallback((): void => {
    if (hasAnnouncedRef.current) return;
    // Spent before the guards: the case happens at most once per page view (progress.md F19 error
    // states), also when the panel is not shown and nothing is written.
    hasAnnouncedRef.current = true;
    const container = containerRef.current;
    if (container === null || isHidden(container)) return;
    const onTimer = (): void => {
      cancelWriteRef.current = null;
      const shown = containerRef.current;
      // Not reachable: a detach cancels this timer. It narrows the type.
      if (shown === null) return;
      if (isHidden(shown)) return;
      const lastLineSetAt = lastLineSetAtRef.current;
      const now = browserClock.now();
      if (lastLineSetAt !== null && lastLineSetAt + gapMsRef.current > now) {
        // A line text set during the wait: wait a full gap after it. The re-armed timer's cancel
        // replaces the fired one's, so a detach still drops it.
        cancelWriteRef.current = browserClock.setTimer(
          onTimer,
          lastLineSetAt + gapMsRef.current - now,
        );
        return;
      }
      setText(historyErrorHeading);
    };
    const now = browserClock.now();
    const dueAt = Math.max(mountedAtRef.current + HISTORY_STATUS_MIN_AGE_MS, now);
    cancelWriteRef.current = browserClock.setTimer(onTimer, dueAt - now);
  }, []);

  const clear = useCallback((): void => {
    cancelWrite();
    setText("");
  }, [cancelWrite]);

  return { text, attachContainer, announce, clear };
}
