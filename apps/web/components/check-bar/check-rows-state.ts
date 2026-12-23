"use client";

import { useState } from "react";
import type { CheckBarView } from "@/lib/check-bar/machine";
import { isRunShown } from "@/lib/check-bar/status-line";
// Types only: check-state.ts is a server module.
import type { ResultView } from "@/lib/progress/check-state";
import { latestKnownResult } from "./check-row-view";

// What the check rows remember. Radix unmounts an inactive tab's panel, so this lives in the lesson
// tabs, above the panel, and a tab switch loses none of it. Which rows are open follows
// design/flows/checks.md "When a row is open": a row opens by itself when its latest result is not
// a pass, and only a press closes it.

export interface CheckRowsState {
  /** Epoch milliseconds at which the page stopped waiting for the run it followed; null otherwise. */
  runStoppedAt: number | null;
  /**
   * Open by default when the latest result is not a pass; a newer result that is not a pass opens a
   * row, nothing but a press closes one.
   */
  openCheckIds: ReadonlySet<string>;
  toggleRow(checkId: string): void;
  /**
   * By check id, the attempt whose raw error the learner expanded. The attempt, not a flag, so the
   * error of a newer run is collapsed with nothing to reset.
   */
  expandedAttemptIds: ReadonlyMap<string, string>;
  toggleRawError(checkId: string, attemptId: string): void;
}

interface SeenResult {
  attemptId: string;
  finishedAtMs: number;
}

/** The open rows and, by check id, the newest result each row has seen. */
export interface RowsMemory {
  /** Null while the rows have never been drawn from a read state. */
  newestSeen: ReadonlyMap<string, SeenResult> | null;
  openCheckIds: ReadonlySet<string>;
}

export const ROWS_NOT_DRAWN: RowsMemory = { newestSeen: null, openCheckIds: new Set() };

/**
 * The memory after the rows show `view`; `held` itself when nothing in it is newer, so a caller can
 * tell by reference whether anything changed. A result is newer than the one seen when it is another
 * attempt's and not older: the attempt id alone is not enough, because a run's start clears the run
 * entries and a row can then fall back to an older read result before the newer one comes back
 * (checks.md "When a row is open", rule 4: a run's start opens nothing).
 */
export function rememberRowResults(held: RowsMemory, view: CheckBarView | null): RowsMemory {
  // An unreadable load or a 401 draws no row, so nothing is recorded until a read succeeds.
  if (view === null || view.state === null) return held;
  // Keyed by check id, so a duplicated id cannot make two entries replace each other on every call.
  const results = new Map<string, ResultView>();
  for (const check of view.state.checks) {
    if (!check.isCounted) continue;
    const attemptCheck = view.attemptChecks.find(({ checkId }) => checkId === check.checkId);
    const result = latestKnownResult(check, attemptCheck);
    if (result !== null) results.set(check.checkId, result);
  }
  const newestSeen = new Map(held.newestSeen ?? []);
  const openCheckIds = new Set(held.openCheckIds);
  let hasNewer = false;
  for (const [checkId, result] of results) {
    const seen = held.newestSeen?.get(checkId);
    const isNewer =
      seen === undefined ||
      (result.attemptId !== seen.attemptId && result.finishedAt.getTime() >= seen.finishedAtMs);
    if (!isNewer) continue;
    hasNewer = true;
    newestSeen.set(checkId, {
      attemptId: result.attemptId,
      finishedAtMs: result.finishedAt.getTime(),
    });
    if (result.status !== "passed") openCheckIds.add(checkId);
  }
  // The first drawing always leaves a map, even an empty one, so the next view is compared with it
  // instead of taking the defaults again.
  if (!hasNewer && held.newestSeen !== null) return held;
  return { newestSeen, openCheckIds };
}

export function useCheckRowsState(view: CheckBarView | null): CheckRowsState {
  const [runStoppedAt, setRunStoppedAt] = useState<number | null>(null);
  // An initializer, not an effect, so the server's HTML already has the default rows open.
  const [rowsMemory, setRowsMemory] = useState<RowsMemory>(() =>
    rememberRowResults(ROWS_NOT_DRAWN, view),
  );
  const [expandedAttemptIds, setExpandedAttemptIds] = useState<ReadonlyMap<string, string>>(
    new Map(),
  );

  // Set during render, so no frame shows a stopped run without its instant. Kept from one stopped
  // phase to the next (gave up, then a 401). The wall clock, because it is compared with the
  // server's start time, which performance.now() cannot be.
  const isRunStopped = view !== null && view.attemptId !== null && !isRunShown(view);
  if (isRunStopped !== (runStoppedAt !== null)) setRunStoppedAt(isRunStopped ? Date.now() : null);

  // Set during render for the same reason. The updater, so a row press queued in the same batch is
  // not overwritten by a memory computed from this render's state.
  if (rememberRowResults(rowsMemory, view) !== rowsMemory) {
    setRowsMemory((held) => rememberRowResults(held, view));
  }

  function toggleRow(checkId: string): void {
    setRowsMemory((held) => {
      const next = new Set(held.openCheckIds);
      if (!next.delete(checkId)) next.add(checkId);
      return { ...held, openCheckIds: next };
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

  return {
    runStoppedAt,
    openCheckIds: rowsMemory.openCheckIds,
    toggleRow,
    expandedAttemptIds,
    toggleRawError,
  };
}
