"use client";

import { type MouseEvent, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { isFocusLeftToRetry } from "@/components/retry-button";
import type { CheckBarView } from "@/lib/check-bar/machine";
import type { HistoryResult } from "@/lib/check-run/reads";
import { HISTORY_HEADING_ID, type HistoryStatus, historyStatusOf } from "./attempt-history-view";
import { useHistoryStatusText } from "./use-history-status-text";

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
  /** `CHECK_STATUS_TEXT_GAP_MS`: the status container's text waits this long after the check bar's. */
  statusTextGapMs: number;
}

export interface AttemptHistoryState {
  status: HistoryStatus;
  /** By attempt id, so an open panel stays open when a re-read replaces the list. */
  openAttemptIds: ReadonlySet<string>;
  toggle(attemptId: string): void;
  retry(event: MouseEvent<HTMLButtonElement>): void;
  /** The section, the block of the retry focus guard. */
  sectionRef: RefObject<HTMLElement | null>;
  /** The history status container's text (use-history-status-text.ts). */
  statusText: string;
  /** The history status container's ref callback. */
  attachStatusContainer(node: HTMLDivElement | null): void;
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

/** The two baselines of a check view: its latest finished run and its newest attempt record. */
interface Baselines {
  run: string | null;
  record: string | null;
}

export function useAttemptHistory({
  initial,
  read,
  checkView,
  initialOpenAttemptId,
  statusTextGapMs,
}: AttemptHistoryOptions): AttemptHistoryState {
  const [status, setStatus] = useState<HistoryStatus>(() => historyStatusOf(initial));
  // Mirrors `status` for decisions made outside a render: an updater must stay pure (React may call
  // it twice), so the announce is decided from this ref, and every write goes through applyStatus.
  const statusRef = useRef(status);
  const applyStatus = useCallback((next: HistoryStatus): void => {
    statusRef.current = next;
    setStatus(next);
  }, []);
  const statusText = useHistoryStatusText(statusTextGapMs);
  const { announce, clear } = statusText;
  const [openAttemptIds, setOpenAttemptIds] = useState<ReadonlySet<string>>(
    () => new Set(initialOpenAttemptId === null ? [] : [initialOpenAttemptId]),
  );
  const sectionRef = useRef<HTMLElement | null>(null);
  // Only the newest read's answer applies, so a slow background read cannot overwrite a newer
  // retry.
  const readCountRef = useRef(0);
  const isRetryPendingRef = useRef(false);

  // progress.md F19 "History baseline": a new attempt record is a change of either baseline between two
  // check views, so watching them needs no change to the check bar's machine. A quiz send, also one from
  // another browser tab, moves only the record id; the run baseline still catches a run whose finish
  // committed with an older now() than the newest record's.
  const baselineId = checkView?.state?.latestFinishedAttempt?.attemptId ?? null;
  const recordId = checkView?.state?.latestAttemptRecordId ?? null;
  const isStateReadable = checkView?.state != null;
  const baselineRef = useRef(baselineId);
  const recordBaselineRef = useRef(recordId);
  // The baselines when the retry started its read. The first render's until the first press.
  const retryBaselinesRef = useRef<Baselines>({ run: baselineId, record: recordId });
  // Set when the retry's read answers a history, and taken by the first effect of a loaded render, the
  // one that shows it: the baseline refs above are written by passive effects, so in the answer's
  // callback they may still hold an older view than the one already committed. Status reaches loaded
  // from error only through this answer, so no other loaded effect can take it first.
  const retryAnswerBaselinesRef = useRef<Baselines | null>(null);
  const statusKind = status.kind;

  const startBackgroundRead = useCallback((): void => {
    if (read === null) return;
    readCountRef.current += 1;
    const readNumber = readCountRef.current;
    void readOrFailed(read).then((result) => {
      if (readNumber !== readCountRef.current) return;
      const held = statusRef.current;
      const next = afterBackgroundRead(held, result);
      // A failure that empties a loaded list: from loaded, afterBackgroundRead gives error exactly for a
      // failed read of an empty list. The recovery read holds unread, so its failure spends nothing.
      if (held.kind === "loaded" && next.kind === "error") announce();
      applyStatus(next);
    });
  }, [read, announce, applyStatus]);

  useEffect(() => {
    const hasNewRecord =
      baselineRef.current !== baselineId || recordBaselineRef.current !== recordId;
    baselineRef.current = baselineId;
    recordBaselineRef.current = recordId;
    // Only a loaded render takes the snapshot: an effect of an earlier commit may still be pending when
    // the retry answers and runs before the loaded render, and its closure holds the error state.
    const isLoaded = statusKind === "loaded";
    const pressBaselines = isLoaded ? retryAnswerBaselinesRef.current : null;
    if (isLoaded) retryAnswerBaselinesRef.current = null;
    // AC66: a record that came while the retry was pending gets one more read once the retry loads.
    // Compared here, against the loaded render's ids, not in the retry's callback, where the refs may
    // lag.
    const hasMovedSincePress =
      pressBaselines !== null &&
      (pressBaselines.run !== baselineId || pressBaselines.record !== recordId);
    // AC64: a new record in the error state reads nothing; if the retry is pending then, the press
    // snapshot catches it once the retry loads. An unread history is read once the check state reads
    // (B29), so the section appears with it.
    const isDue =
      (statusKind === "loaded" && (hasNewRecord || hasMovedSincePress)) ||
      (statusKind === "unread" && isStateReadable);
    if (isDue) startBackgroundRead();
  }, [baselineId, recordId, isStateReadable, statusKind, startBackgroundRead]);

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
      retryBaselinesRef.current = { run: baselineRef.current, record: recordBaselineRef.current };
      readCountRef.current += 1;
      const readNumber = readCountRef.current;
      void readOrFailed(read).then((result) => {
        isRetryPendingRef.current = false;
        // The check bar's own session handling owns a 401, so nothing changes and focus stays.
        if (readNumber !== readCountRef.current || result.kind === "unauthenticated") return;
        if (result.kind === "history") {
          retryAnswerBaselinesRef.current = retryBaselinesRef.current;
          applyStatus({ kind: "loaded", history: result.history });
          // AC65: the retry loading empties the status container without a word.
          clear();
        }
        // One target for both outcomes: the loaded and the error heading are one element.
        const section = sectionRef.current;
        if (section === null || !isFocusLeftToRetry(section, document.activeElement)) return;
        document.getElementById(HISTORY_HEADING_ID)?.focus();
      });
    },
    [read, applyStatus, clear],
  );

  return {
    status,
    openAttemptIds,
    toggle,
    retry,
    sectionRef,
    statusText: statusText.text,
    attachStatusContainer: statusText.attachContainer,
  };
}
