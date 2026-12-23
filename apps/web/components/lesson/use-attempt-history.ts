"use client";

import { type MouseEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { isFocusLeftToRetry } from "@/components/retry-button";
import type { CheckBarView } from "@/lib/check-bar/machine";
import type { HistoryResult } from "@/lib/check-run/reads";
import { HISTORY_HEADING_ID, type HistoryStatus, historyStatusOf } from "./attempt-history-view";

// What the attempt history remembers (progress.md F19). Radix unmounts an inactive tab's panel, so
// this lives in the lesson tabs beside the check rows' state, and a tab switch loses neither the
// list nor the open attempts.

export interface AttemptHistoryOptions {
  /** The page's read on load; null when the page read none. */
  initial: HistoryResult | null;
  /** Reads the history again; null when there is nothing to read it with. */
  read: (() => Promise<HistoryResult>) | null;
  checkView: CheckBarView | null;
  /** Deep link row 1: the attempt open on the first render, so the page's HTML has it open. */
  initialOpenAttemptId: string | null;
}

export interface AttemptHistoryState {
  status: HistoryStatus;
  /** By attempt id, so an open panel stays open when a re-read replaces the list. */
  openAttemptIds: ReadonlySet<string>;
  toggle(attemptId: string): void;
  retry(event: MouseEvent<HTMLButtonElement>): void;
  /** The section, the block of the retry focus guard. */
  sectionRef: RefObject<HTMLElement | null>;
}

const FAILED: HistoryResult = { kind: "failed" };

function readOrFailed(read: () => Promise<HistoryResult>): Promise<HistoryResult> {
  // A web restart or a dropped connection rejects the action call; it is a failed read like any
  // other.
  return read().catch(() => FAILED);
}

/**
 * A background read never empties a list it already shows (progress.md F19 error states): a failure
 * keeps a non-empty list, and only a history with no list left to keep shows the error.
 */
function afterBackgroundRead(held: HistoryStatus, result: HistoryResult): HistoryStatus {
  if (result.kind === "history") return { kind: "loaded", history: result.history };
  if (result.kind === "unauthenticated") return held;
  const hasList = held.kind === "loaded" && held.history.attempts.length > 0;
  return hasList ? held : { kind: "error" };
}

export function useAttemptHistory({
  initial,
  read,
  checkView,
  initialOpenAttemptId,
}: AttemptHistoryOptions): AttemptHistoryState {
  const [status, setStatus] = useState<HistoryStatus>(() => historyStatusOf(initial));
  const [openAttemptIds, setOpenAttemptIds] = useState<ReadonlySet<string>>(
    () => new Set(initialOpenAttemptId === null ? [] : [initialOpenAttemptId]),
  );
  const sectionRef = useRef<HTMLElement | null>(null);
  // Only the newest read's answer applies, so a slow background read cannot overwrite a newer
  // retry.
  const readCountRef = useRef(0);
  const isRetryPendingRef = useRef(false);

  // progress.md:415: a run ended exactly when the run baseline changed, so watching it needs no
  // change to the check bar's machine.
  const baselineId = checkView?.state?.latestFinishedAttempt?.attemptId ?? null;
  const isStateReadable = checkView?.state != null;
  const baselineRef = useRef(baselineId);
  const statusKind = status.kind;
  useEffect(() => {
    const hasBaselineChanged = baselineRef.current !== baselineId;
    baselineRef.current = baselineId;
    if (read === null) return;
    // AC64: a run's end in the error state reads nothing. An unread history is read once the check
    // state reads (B29), so the section appears with it.
    const isDue =
      (statusKind === "loaded" && hasBaselineChanged) ||
      (statusKind === "unread" && isStateReadable);
    if (!isDue) return;
    readCountRef.current += 1;
    const readNumber = readCountRef.current;
    void readOrFailed(read).then((result) => {
      if (readNumber !== readCountRef.current) return;
      setStatus((held) => afterBackgroundRead(held, result));
    });
  }, [baselineId, isStateReadable, statusKind, read]);

  const toggle = useCallback((attemptId: string): void => {
    setOpenAttemptIds((held) => {
      const next = new Set(held);
      if (!next.delete(attemptId)) next.add(attemptId);
      return next;
    });
  }, []);

  const retry = useCallback(
    (event: MouseEvent<HTMLButtonElement>): void => {
      // A no-op when the button already has focus; a pointer press may not give it (ia.md R2).
      event.currentTarget.focus();
      if (read === null || isRetryPendingRef.current) return;
      isRetryPendingRef.current = true;
      readCountRef.current += 1;
      const readNumber = readCountRef.current;
      void readOrFailed(read).then((result) => {
        isRetryPendingRef.current = false;
        // The check bar's own session handling owns a 401, so nothing changes and focus stays.
        if (readNumber !== readCountRef.current || result.kind === "unauthenticated") return;
        if (result.kind === "history") setStatus({ kind: "loaded", history: result.history });
        // One target for both outcomes: the loaded and the error heading are one element.
        const section = sectionRef.current;
        if (section === null || !isFocusLeftToRetry(section, document.activeElement)) return;
        document.getElementById(HISTORY_HEADING_ID)?.focus();
      });
    },
    [read],
  );

  return { status, openAttemptIds, toggle, retry, sectionRef };
}
