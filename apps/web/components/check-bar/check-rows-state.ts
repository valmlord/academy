"use client";

import { useState } from "react";
import type { CheckBarView } from "@/lib/check-bar/machine";
import { isRunShown } from "@/lib/check-bar/status-line";

// What the check rows remember. Radix unmounts an inactive tab's panel, so this lives in the lesson
// tabs, above the panel, and a tab switch loses none of it.

export interface CheckRowsState {
  /** Epoch milliseconds at which the page stopped waiting for the run it followed; null otherwise. */
  runStoppedAt: number | null;
  openCheckIds: ReadonlySet<string>;
  toggleRow(checkId: string): void;
  /**
   * By check id, the attempt whose raw error the learner expanded. The attempt, not a flag, so the
   * error of a newer run is collapsed with nothing to reset.
   */
  expandedAttemptIds: ReadonlyMap<string, string>;
  toggleRawError(checkId: string, attemptId: string): void;
}

export function useCheckRowsState(view: CheckBarView | null): CheckRowsState {
  const [runStoppedAt, setRunStoppedAt] = useState<number | null>(null);
  const [openCheckIds, setOpenCheckIds] = useState<ReadonlySet<string>>(new Set());
  const [expandedAttemptIds, setExpandedAttemptIds] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );

  // Set during render, so no frame shows a stopped run without its instant. Kept from one stopped
  // phase to the next (gave up, then a 401). The wall clock, because it is compared with the
  // server's start time, which performance.now() cannot be.
  const isRunStopped = view !== null && view.attemptId !== null && !isRunShown(view);
  if (isRunStopped !== (runStoppedAt !== null)) setRunStoppedAt(isRunStopped ? Date.now() : null);

  function toggleRow(checkId: string): void {
    setOpenCheckIds((held) => {
      const next = new Set(held);
      if (!next.delete(checkId)) next.add(checkId);
      return next;
    });
  }

  function toggleRawError(checkId: string, attemptId: string): void {
    setExpandedAttemptIds((held) => {
      const next = new Map(held);
      if (held.get(checkId) === attemptId) next.delete(checkId);
      else next.set(checkId, attemptId);
      return next;
    });
  }

  return { runStoppedAt, openCheckIds, toggleRow, expandedAttemptIds, toggleRawError };
}
